# /// script
# requires-python = ">=3.11,<3.13"
# dependencies = ["torch==2.8.0","transformers==4.57.3","peft==0.18.0","accelerate==1.12.0","psutil==7.2.2"]
# ///
"""Local Qwen experiment. The model and packages download on first use."""
import os, argparse, json, random, time, shutil
from pathlib import Path
os.environ['HF_HUB_DISABLE_TELEMETRY']='1'
os.environ.setdefault('HF_HUB_DISABLE_XET','1')
import torch, psutil
from run import score, strict, validate, dump

MODEL='Qwen/Qwen2.5-0.5B-Instruct'
REV='7ae557604adf67be50417f59c2c2f167def9a775'
def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('action',choices=['check','generate','train','predict'])
    parser.add_argument('--extra',type=Path,help='Reviewed additional training rows')
    parser.add_argument('--adapter',type=Path)
    parser.add_argument('--cpu',action='store_true')
    args=parser.parse_args()
    device='cpu' if args.cpu else 'cuda' if torch.cuda.is_available() else 'mps' if torch.backends.mps.is_available() else 'cpu'
    gb=1024**3
    memory=psutil.virtual_memory()
    disk=shutil.disk_usage('.').free/gb
    print(f'{device.upper()} | RAM {memory.total/gb:.1f} GiB ({memory.available/gb:.1f} available) | {disk:.1f} GiB free disk')
    if device=='cuda' and torch.cuda.mem_get_info()[0]<4*gb:
        raise SystemExit('Free 4 GiB of GPU memory or add --cpu.')
    if memory.total<7*gb or disk<3:
        raise SystemExit('Try browser training or Tinker. Allow at least 8 GB RAM and 3 GiB free after package setup.')
    if memory.available<4*gb: print('Low free memory. Close other apps before training.')
    read=lambda file:[json.loads(s) for s in Path(file).read_text().splitlines() if s.strip()]
    spec=json.loads(Path('experiment.json').read_text())
    train=read('train.jsonl')+(read(args.extra) if args.extra else [])
    dev=read('validation.jsonl')
    keys=set(train[0]['output'])
    validate(train+dev,keys)
    print(f'{len(train)} training, {len(dev)} validation')
    if args.action=='check':return
    from transformers import AutoTokenizer,AutoModelForCausalLM,set_seed
    from peft import get_peft_model,LoraConfig,PeftModel
    set_seed(42)
    torch.set_num_threads(min(6,os.cpu_count() or 1))
    tok=AutoTokenizer.from_pretrained(MODEL,revision=REV)
    model=AutoModelForCausalLM.from_pretrained(MODEL,revision=REV,use_safetensors=True,
        dtype=torch.float32 if device=='cpu' else torch.float16).to(device)
    def prompt(text,instruction=None):
        msgs=[{'role':'system','content':instruction or spec['instruction']},{'role':'user','content':text}]
        ids=tok.apply_chat_template(msgs,add_generation_prompt=True,tokenize=True)
        if len(ids)>768: raise ValueError('Shorten the instructions or example to 768 tokens.')
        return ids
    @torch.no_grad()
    def complete(text,instruction=None):
        model.eval()
        x=torch.tensor([prompt(text,instruction)],device=device)
        y=model.generate(input_ids=x,attention_mask=torch.ones_like(x),max_new_tokens=128,
            do_sample=False,temperature=None,top_k=None,top_p=None,pad_token_id=tok.eos_token_id)
        return tok.decode(y[0,len(x[0]):],skip_special_tokens=True).strip()
    if args.action=='predict':
        if not args.adapter:parser.error('Pass --adapter runs/NUMBER/adapter')
        model=PeftModel.from_pretrained(model,str(args.adapter))
        print(complete(input('Input: ')));return
    out=Path('runs')/str(time.time_ns());out.mkdir(parents=True)
    print('Run folder:',out)
    if args.action=='generate':
        kept=[]
        for r in train[:8]:
            s=complete(r['input'],'Rewrite the following as a new short fictional example in the same language. Keep every relevant fact, intent, negation, name, number and date. Change phrasing only. Return just the rewritten text.').strip('"')
            new=dict(input=s,output=r['output'])
            try: validate(train+dev+kept+[new],keys)
            except ValueError: continue
            kept.append(new)
        if not kept:raise SystemExit('No distinct candidate. Use hand-written variants.')
        (out/'candidates.jsonl').write_text(''.join(dump(x)+'\n' for x in kept))
        print(len(kept),'drafts. Check inherited labels by hand. No automatic inclusion.');return
    def evaluate(name):
        pred=[strict(complete(r['input'])) for r in dev]
        result=score(dev,pred)
        print(name,result,flush=True)
        (out/(name+'.json')).write_text(dump(dict(metrics=result,predictions=pred)))
    (out/'snapshot.json').write_text(dump(dict(spec=spec,train=train,validation=dev,model=MODEL,revision=REV)))
    evaluate('base')
    model=get_peft_model(model,LoraConfig(task_type='CAUSAL_LM',r=8,lora_alpha=16,target_modules=['q_proj','v_proj']))
    model.print_trainable_parameters()
    optimizer=torch.optim.AdamW((p for p in model.parameters() if p.requires_grad),lr=0.0002)
    model.train()
    random.Random(42).shuffle(train)
    for i,r in enumerate(train):
        x=prompt(r['input'])
        y=tok.encode(dump(r['output']),add_special_tokens=False)+[tok.eos_token_id]
        if len(y)>128:raise ValueError('Target exceeds generation limit. Shorten it.')
        optimizer.zero_grad(set_to_none=True)
        loss=model(input_ids=torch.tensor([x+y],device=device),labels=torch.tensor([[-100]*len(x)+y],device=device),use_cache=False).loss
        if not torch.isfinite(loss):raise ValueError('Non-finite loss. Retry with --cpu.')
        loss.backward()
        torch.nn.utils.clip_grad_norm_(model.parameters(),1.,error_if_nonfinite=True)
        optimizer.step()
        print(f'{i+1}/{len(train)} loss={loss.item():.3f}',flush=True)
    model.save_pretrained(out/'adapter')
    evaluate('adapted')
if __name__=='__main__':main()
