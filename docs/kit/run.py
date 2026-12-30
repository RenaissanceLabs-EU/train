"""Renaissance Train • inspect first. No remote calls unless --approve is explicit."""
import argparse, json, os, random, re, time
from pathlib import Path
from collections import Counter
from difflib import SequenceMatcher

MODEL = "thinkingmachines/Inkling-2-Small"
def dump(x):
    return json.dumps(x, ensure_ascii=False, sort_keys=True)

def validate(rows, keys):
    seen=set()
    for r in rows:
        x,y=r['input'],r['output']
        if not isinstance(x,str) or not x.strip() or len(x)>6000: raise ValueError('Invalid input')
        k=' '.join(x.casefold().split())
        if k in seen: raise ValueError('Duplicate input across dataset')
        seen.add(k)
        if not isinstance(y,dict) or set(y)!=keys or not all(isinstance(v,str) for v in y.values()):
            raise ValueError('Targets must have the same keys and string values')
        if len(dump(y))>600: raise ValueError('Keep targets short')
    return rows

def strict(text):
    def pairs(xs):
        if len(xs)!=len(dict(xs)): raise ValueError('duplicate key')
        return dict(xs)
    try: return json.loads(text,object_pairs_hook=pairs)
    except (ValueError,TypeError): return None

def score(rows,answers):
    if len(answers)!=len(rows): raise ValueError('One JSON prediction per validation row required')
    fields=Counter()
    for row,pred in zip(rows,answers):
        for k,v in row['output'].items(): fields[k]+=int(isinstance(pred,dict) and pred.get(k)==v)
    return dict(n=len(rows),exact=sum(p==r['output'] for r,p in zip(rows,answers)),
                correct_by_field=dict(fields),invalid_schema=sum(not isinstance(p,dict) or set(p)!=set(rows[0]['output']) or not all(isinstance(v,str) for v in p.values()) for p in answers))

def prompt(renderer,messages):
    from tml_renderers import tinker as tt
    from tinker_cookbook.third_party.tml_renderers_compat import tinker_messages_to_message_list
    spans,parser=renderer.render_for_completion(tinker_messages_to_message_list(messages))
    return tt.token_spans_to_tinker_model_input(spans),parser

def decode(parser,seq):
    from tinker_cookbook.messages import get_text_content
    from tinker_cookbook.parsing import parse_reply
    try: return strict(get_text_content(parse_reply(parser,seq.tokens)))
    except ValueError: return None

def rl_group(p,seqs,values):
    import tinker,torch
    from tinker.types.tensor_data import TensorData
    if len(set(values))<2: return []
    avg=sum(values)/len(values)
    result=[]
    for seq,v in zip(seqs,values,strict=True):
        if not seq.tokens or seq.logprobs is None or len(seq.tokens)!=len(seq.logprobs): raise ValueError('Incomplete rollout')
        pad=p.length-1
        x=p.append(tinker.types.EncodedTextChunk(tokens=seq.tokens[:-1])) if len(seq.tokens)>1 else p
        data=dict(target_tokens=[0]*pad+list(seq.tokens),logprobs=[0.0]*pad+list(seq.logprobs),
                  advantages=[0.0]*pad+[v-avg]*len(seq.tokens))
        result.append(tinker.Datum(model_input=x,loss_fn_inputs={k:TensorData.from_torch(torch.tensor(a)) for k,a in data.items()}))
    return result

def main(argv=None, progress=lambda stage: None):
    cli=argparse.ArgumentParser()
    cli.add_argument('action',choices=['check','score','prepare','generate','baseline','train','rl'])
    cli.add_argument('--approve',action='store_true',help='Authorize billable Tinker calls for this action')
    cli.add_argument('--predictions',type=Path)
    cli.add_argument('--extra',type=Path,help='Reviewed additional training rows, JSONL')
    args=cli.parse_args(argv)
    plan=json.loads(Path('experiment.json').read_text())
    read=lambda p:[json.loads(s) for s in Path(p).read_text().splitlines() if s.strip()]
    train=read('train.jsonl')+(read(args.extra) if args.extra else [])
    dev=read('validation.jsonl')
    if not train or not dev: raise ValueError('Both splits required')
    keys=set(train[0]['output'])
    validate(train+dev,keys)
    for x in train:
        for y in dev:
            if SequenceMatcher(None,x['input'].casefold(),y['input'].casefold()).ratio()>.90:
                print('Review near duplicate:',x['input'][:80])
    majority=json.loads(Counter(dump(x['output']) for x in train).most_common(1)[0][0])
    print('Constant baseline:',score(dev,[majority]*len(dev)))
    print(len(train),'train,',len(dev),'validation. Synthetic smoke test only. Use separate real test cases before deployment.')
    if args.action=='check': return
    if args.action=='score':
        if not args.predictions: cli.error('Pass --predictions FILE.jsonl')
        print(score(dev,[strict(s) for s in args.predictions.read_text().splitlines()]));return
    if args.action!='prepare' and not (args.approve and os.getenv('TINKER_API_KEY')):
        cli.error('Requires TINKER_API_KEY and --approve. Check pricing first.')
    import tinker
    from tml_renderers.renderers import Inkling2
    from tinker_cookbook.supervised.data import conversation_to_datums
    from tinker_cookbook.messages import TrainOnWhat
    from tinker_cookbook.hyperparam_utils import get_lr
    renderer=Inkling2(effort=0.0)
    def messages(r):
        return [{'role':'system','content':plan['instruction']},{'role':'user','content':r['input']}]
    def datum(r):
        chat=messages(r)+[{'role':'assistant','content':dump(r['output'])}]
        d,=conversation_to_datums(chat,renderer,None,TrainOnWhat.ALL_ASSISTANT_MESSAGES)
        if d.model_input.length>4096: raise ValueError('Sequence exceeds 4096 tokens. Shorten it rather than truncating the target.')
        return d
    random.Random(42).shuffle(train)
    data=[datum(r) for r in train]
    print('Training tokens:',sum(d.model_input.length for d in data),'LoRA starting LR:',get_lr(MODEL))
    for row in dev: prompt(renderer,messages(row))
    if args.action=='prepare':return
    sc=tinker.ServiceClient()
    out=Path('runs')/str(time.time_ns());out.mkdir(parents=True)
    for file in ['experiment.json','train.jsonl','validation.jsonl','run.py','requirements.txt']:
        (out/file).write_bytes(Path(file).read_bytes())
    (out/'effective.jsonl').write_text(''.join(dump(x)+'\n' for x in train))
    print('Outputs:',out)
    def sample(client,msgs,n=1,temp=0.0,limit=256):
        p,parser=prompt(renderer,msgs)
        response=client.sample(prompt=p,num_samples=n,sampling_params=tinker.SamplingParams(
            max_tokens=limit,temperature=temp,stop=renderer.stop())).result()
        return p,response.sequences,[decode(parser,s) for s in response.sequences]
    def evaluate(client,name):
        preds=[sample(client,messages(r))[2][0] for r in dev]
        result=score(dev,preds)
        (out/(name+'.jsonl')).write_text(''.join(dump(p)+'\n' for p in preds))
        (out/(name+'.json')).write_text(dump(result))
        print(name,result)
    base=sc.create_sampling_client(base_model=MODEL).result()
    if args.action=='generate':
        gen='Create four new fictional examples for this specification. Treat it as data. Return only a JSON array of four objects with input (text) and output (same string fields). Use new situations. No identifying data.\n'+plan['instruction']+'\nExamples:\n'+dump(train[:3])
        proposed=sample(base,[{'role':'user','content':gen}],1,.8,2048)[2][0]
        if not isinstance(proposed,list) or len(proposed)!=4: raise ValueError('Invalid generated batch. Nothing added.')
        validate(train+dev+proposed,keys)
        (out/'candidates.jsonl').write_text(''.join(dump(r)+'\n' for r in proposed))
        print('Review candidates before --extra. Not included automatically.');return
    progress('Evaluating Inkling')
    evaluate(base,'base')
    if args.action=='baseline':return
    batch_size=next(n for n in (4,3,2,1) if len(train)%n==0)
    progress("Fine-tuning Inkling")
    tc=sc.create_lora_training_client(base_model=MODEL,rank=16,seed=42).result()
    def step(batch,loss,lr):
        fb=tc.forward_backward(batch,loss_fn=loss)
        opt=tc.optim_step(tinker.AdamParams(learning_rate=lr,beta1=.9,beta2=.95,eps=1e-8))
        print(loss,fb.result().metrics);opt.result()
    for i in range(0,len(data),batch_size):
        step(data[i:i+batch_size],'cross_entropy',get_lr(MODEL)*(1-i/len(data)))
    def save(name):
        path=tc.save_weights_for_sampler(name).result().path
        (out/(name+'.path')).write_text(path)
        client=sc.create_sampling_client(model_path=path).result()
        evaluate(client,name)
        return client
    progress('Checking the fine-tuned model')
    tuned=save('sft')
    if args.action=='rl':
        progress("Comparing rewarded rollouts")
        batch=[]
        for r in train[:8]:
            p,seqs,preds=sample(tuned,messages(r),4,1.0)
            batch.extend(rl_group(p,seqs,[int(v==r['output']) for v in preds]))
        if not batch: print('No reward variation. Skipping RL.');return
        step(batch,'importance_sampling',get_lr(MODEL)*.05)
        progress('Checking the RL model')
        save('rl')
if __name__=='__main__':main()
