"""Full-vocabulary Inkling LM head LoRA, trained with assistant-only token loss."""
import argparse
import json
import math
import os
from pathlib import Path
import sys
import time

from filter_data import norm, sensitive
from inkling_local import Inkling

BASE='inkling-2-mini-base'
RANK=8


def prompt_ids(bot,task,history,text):
    messages=[dict(role='system',content=task)]
    for turn in history[-3:]:
        messages.extend([dict(role='user',content=turn['user']),dict(role='assistant',content=turn['assistant'])])
    messages.append(dict(role='user',content=text))
    prompt=bot.render(messages,reasoning_effort=0.0)+'<|message_model|><|content_text|>'
    ids=bot.tokenizer.encode(prompt,add_special_tokens=False)
    if len(ids)>1152:
        if history:
            return prompt_ids(bot,task,history[1:],text)
        raise ValueError('Prompt too long')
    return ids


def delta(h,p):
    return (h.astype(p['a'].dtype)@p['a'])@p['b']


def generate(engine,task,history,text,params=None,limit=144):
    bot,mx=engine.bot,engine.mx
    lm=bot.model.language_model
    ids=prompt_ids(bot,task,history,text)
    cache=bot.model.make_cache()
    ends={bot.eos_id,*bot.ids.values()}
    generated=[]
    x=mx.array([ids])
    for _ in range(limit):
        h=lm.model(input_ids=x,cache=cache)[:,-1,:]
        scores=lm.lm_head(h).astype(mx.float32)
        if params is not None:
            scores=scores+delta(h,params)
        scores=cap_logits(lm,scores)
        token=mx.argmax(scores,axis=-1).item()
        if token in ends:
            break
        generated.append(token)
        x=mx.array([[token]])
    output=bot.tokenizer.decode(generated,skip_special_tokens=True).strip()
    if not output or '<|' in output or sensitive(output):
        raise ValueError('Unusable response')
    return output


def cap_logits(lm,z):
    cap=lm.config.final_logit_softcapping
    if cap:
        z=mx_tanh(z/cap)*cap
    return z[...,:lm.config.unpadded_vocab_size]


def mx_tanh(x):
    import mlx.core as mx
    return mx.tanh(x)


def examples(engine,task):
    rows=[]
    seen=set()
    for attempt in range(3):
        prompt=('Write eight distinct, realistic short user messages to test the assistant described below. '
                'Use varied fictional situations. No personal details. Each message should fit one sentence. '
                'Return only JSON {"messages":["first request","second request"]}. '
                f'Batch {attempt+1}. Assistant brief: '+task)
        try:
            queries=engine.ask(prompt,450)['messages']
        except (ValueError,TypeError,KeyError):
            continue
        if not isinstance(queries,list):
            continue
        for query in queries[:8]:
            if not isinstance(query,str) or not 4<=len(query)<=230 or '<|' in query or sensitive(query) or norm(query) in seen:
                continue
            seen.add(norm(query))
            try:
                reply=generate(engine,task+' Keep this example concise, under 35 words.',[],query,limit=90)
            except ValueError:
                continue
            if len(reply)<2 or norm(reply) in seen:
                continue
            seen.add(norm(reply))
            rows.append(dict(input=query,output=reply))
            if len(rows)==8:
                return rows
    if len(rows)<5:
        raise ValueError('Too few distinct examples')
    return rows


def encode_row(engine,task,row):
    bot,mx=engine.bot,engine.mx
    ids=prompt_ids(bot,task,[],row['input'])
    target=bot.tokenizer.encode(row['output'],add_special_tokens=False)
    target.append(bot.ids['<|end_message|>'])
    tokens=mx.array([ids+target[:-1]])
    lm=bot.model.language_model
    # Position immediately before the first answer token predicts that token.
    h=lm.model(input_ids=tokens,cache=bot.model.make_cache())[0,len(ids)-1:,:]
    h=h.astype(mx.float32)
    mx.eval(h)
    return h,mx.array(target)


def train(engine,task,rows,out):
    import mlx.nn as nn
    import mlx.optimizers as optim
    mx=engine.mx
    lm=engine.bot.model.language_model
    print('Encoding assistant tokens',flush=True)
    data=[encode_row(engine,task,row) for row in rows]
    mx.random.seed(42)
    params={'a':mx.random.normal((data[0][0].shape[-1],RANK))/math.sqrt(data[0][0].shape[-1]),
            'b':mx.zeros((RANK,lm.config.vocab_size))}
    def loss(p,h,z,y):
        return nn.losses.cross_entropy(cap_logits(lm,z+delta(h,p)),y,reduction='mean')
    def forward(h):
        return lm.lm_head(h.astype(mx.bfloat16)).astype(mx.float32)
    def validate(p):
        total=count=0
        for h,y in data[-2:]:
            total+=loss(p,h,forward(h),y).item()*len(y)
            count+=len(y)
        return total/count
    baseline=validate(params)
    scores=[baseline]
    curve=[]
    optimizer=optim.AdamW(learning_rate=.00045,weight_decay=.01)
    grad=mx.value_and_grad(loss)
    best=math.inf
    for epoch in range(3):
        print('LoRA epoch',epoch+1,flush=True)
        for h,y in data[:-2]:
            value,g=grad(params,h,forward(h),y)
            params=optimizer.apply_gradients(g,params)
            mx.eval(value,params,optimizer.state)
            if not math.isfinite(value.item()):
                raise ValueError('Nonfinite gradient step')
            curve.append(value.item())
        val=validate(params)
        if not math.isfinite(val):
            raise ValueError('Nonfinite validation loss')
        scores.append(val)
        if val<best:
            best=val
            mx.save_safetensors(str(out/'generative.safetensors'),params)
    return dict(training_loss=curve,validation_loss=scores,best_epoch=scores.index(best,1),
                parameters=sum(v.size for v in params.values()),rank=RANK,
                tokens=sum(len(y) for _,y in data[:-2]))


def main():
    parser=argparse.ArgumentParser(prog='train '+sys.argv[1])
    parser.add_argument('--runtime',type=Path,default=Path.home()/'inkling2-mlx')
    parser.add_argument('folder',type=Path)
    if sys.argv[1]=='finetune':
        parser.add_argument('task')
    args=parser.parse_args(sys.argv[2:])
    out=args.folder
    started=time.monotonic()
    os.environ['HF_HUB_OFFLINE']='1'
    print('Loading selected local model',flush=True)
    engine=Inkling(args.runtime,args.runtime/'models'/BASE)
    if sys.argv[1]=='chat':
        model=json.loads((out/'model.json').read_text())
        data=json.load(sys.stdin)
        params=engine.mx.load(str(out/'generative.safetensors'))
        answer=generate(engine,model['task'],data.get('history',[]),data['text'],params)
        print(json.dumps(dict(answer=answer)))
        return
    if not 15<=len(args.task)<=360 or '<|' in args.task:
        parser.error('Write a brief of 15 to 360 characters')
    out.mkdir(mode=0o700,parents=True,exist_ok=False)
    print('Drafting conversations',flush=True)
    rows=examples(engine,args.task)
    stats=train(engine,args.task,rows,out)
    (out/'model.json').write_text(json.dumps(dict(task=args.task,adapter='generative.safetensors',model=BASE)))
    for i,r in enumerate(rows):
        r['split']='train' if i<len(rows)-2 else 'validation'
    result=dict(stage='Complete',selected='Inkling Mini · LoRA',elapsed_seconds=round(time.monotonic()-started,2),
                counts=dict(train=len(rows)-2,validation=2),examples=rows,lora=stats)
    (out/'report.json').write_text(json.dumps(result))
    print('Complete',stats['validation_loss'],flush=True)
