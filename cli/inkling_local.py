"""Inkling Mini on MLX, with a trainable low-rank residual on selected LM head rows."""
import json
import math
from pathlib import Path
import sys


class Inkling:
    def __init__(self,runtime,model):
        sys.path.insert(0,str(runtime.resolve()))
        from inkling2_mini.generate import Inkling2Mini
        import mlx.core as mx
        self.mx=mx
        self.bot=Inkling2Mini(model,speculative=False,verbose=False)
        self.model=str(model.resolve())
        self.runtime=str(runtime.resolve())
        mx.set_cache_limit(512*1024**2)
        print('Loaded',model.name,mx.device_info()['device_name'],flush=True)

    def ask(self,prompt,limit=220):
        # Prefill the answer channel and opening brace to constrain tool routing.
        rendered=self.bot.render([dict(role='user',content=prompt)],reasoning_effort=0.0)
        prefix=rendered+'<|message_model|><|content_text|>{'
        ids=self.bot.tokenizer.encode(prefix,add_special_tokens=False)
        answer=[]
        for token,_ in self.bot.generate_tokens(self.mx.array([ids]),temperature=0.,max_tokens=limit,speculative=False):
            answer.append(token)
            if '}' in self.bot.tokenizer.decode([token]):
                try:
                    return json.JSONDecoder().raw_decode('{'+self.bot.tokenizer.decode(answer))[0]
                except json.JSONDecodeError:
                    pass
        raise ValueError('Inkling did not produce a complete JSON tool response')

    def features(self,task,labels,text):
        mx=self.mx
        tokens=[chr(65+i) for i in range(len(labels))]
        choices='\n'.join(f'{k} = {v}' for k,v in zip(tokens,labels))
        prompt=f'{task}\nChoose exactly one letter.\n{choices}\nMessage: {text}\nReply with the letter only.'
        rendered=self.bot.render([dict(role='user',content=prompt)],reasoning_effort=0.0)
        rendered+='<|message_model|><|content_text|>'
        encode=lambda s:self.bot.tokenizer.encode(s,add_special_tokens=False)
        options=[encode(t) for t in tokens]
        ids=encode(rendered)
        if len(ids)>512 or any(len(o)!=1 for o in options):
            raise ValueError('Need a <=512-token input and single-token letter labels')
        lm=self.bot.model.language_model
        h=lm.model(input_ids=mx.array([ids]),cache=self.bot.model.make_cache())[:,-1,:]
        scores=lm.logits(h)[:,mx.array([o[0] for o in options])]
        h=h.astype(mx.float32)
        mx.eval(h,scores)
        return h,scores

    def train(self,h,scores,y,rank,steps):
        import mlx.nn as nn
        import mlx.optimizers as optim
        mx=self.mx
        mx.random.seed(42)
        params={'a':mx.random.normal((h.shape[1],rank))/math.sqrt(h.shape[1]),
                'b':mx.zeros((rank,scores.shape[1]))}
        def loss(p):
            return nn.losses.cross_entropy(scores+(h@p['a'])@p['b'],y,reduction='mean')
        optimizer=optim.AdamW(learning_rate=.005,weight_decay=.01)
        grad=mx.value_and_grad(loss)
        curve=[]
        for i in range(steps):
            value,g=grad(params)
            params=optimizer.apply_gradients(g,params)
            mx.eval(params,optimizer.state,value)
            curve.append(value.item())
            if not math.isfinite(curve[-1]):
                raise ValueError('Non-finite training loss')
        curve.append(loss(params).item())
        return params,curve

    def reinforce(self,h,scores,y,initial,steps=12):
        """One-step contextual bandit. Sample eight actions per prompt on-policy."""
        import mlx.optimizers as optim
        mx=self.mx
        mx.random.seed(123)
        params=dict(initial)
        opt=optim.AdamW(learning_rate=.0005,weight_decay=.01)
        rewards=[]
        updates=0
        def logits(p):
            return (scores+(h@p['a'])@p['b'])/4.0
        def objective(p,actions,advantage):
            z=logits(p)
            logp=z-mx.logsumexp(z,axis=-1,keepdims=True)
            return -mx.mean(mx.take_along_axis(logp,actions,axis=1)*advantage)
        grad=mx.value_and_grad(objective)
        for _ in range(steps):
            z=logits(params)
            actions=mx.random.categorical(mx.broadcast_to(z[:,None,:],(len(y),8,z.shape[-1])))
            reward=(actions==y[:,None]).astype(mx.float32)
            advantage=reward-reward.mean(axis=1,keepdims=True)
            rewards.append(reward.mean().item())
            if not mx.any(advantage!=0).item():
                continue
            loss,g=grad(params,actions,advantage)
            params=opt.apply_gradients(g,params)
            mx.eval(params,opt.state,loss)
            if not math.isfinite(loss.item()):
                raise ValueError('Non-finite reward update')
            updates+=1
        return params,dict(rewards=rewards,updates=updates,samples=len(y)*8*steps)

    def predict(self,manifest,folder,text):
        mx=self.mx
        h,s=self.features(manifest['task'],manifest['labels'],text)
        if manifest.get('adapter'):
            p=mx.load(str(folder/manifest['adapter']))
            s=s+(h@p['a'])@p['b']
        return manifest['labels'][mx.argmax(s).item()]
