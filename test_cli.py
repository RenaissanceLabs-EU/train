"""Use the real Inkling renderer and Tinker datums with a local service double."""
import contextlib
import io
import json
import os
from pathlib import Path
import runpy
import sys
import tempfile
from types import SimpleNamespace
from unittest.mock import patch

import tinker
from tinker_cookbook.messages import TrainOnWhat
from tinker_cookbook.supervised.data import conversation_to_datums
from tml_renderers.renderers import Inkling2

app = str(Path('docs/train.pyz').resolve())
sys.path.insert(0,app)
import run
renderer = Inkling2(effort=0.)
losses=[]

def invoke(*args):
    original=Path.cwd()
    log=io.StringIO()
    try:
        with patch.object(sys,'argv',[app,*map(str,args)]),contextlib.redirect_stdout(log):
            runpy.run_path(app,run_name='__main__')
    finally:
        os.chdir(original)
    return log.getvalue()

def future(value=None):
    return SimpleNamespace(result=lambda:value)

def sequence(label):
    chat=[{'role':'system','content':'Choose a label.'},{'role':'user','content':'Ticket'}]
    prompt,_=run.prompt(renderer,chat)
    d,=conversation_to_datums(chat+[{'role':'assistant','content':json.dumps({'team':label})}],
                               renderer,None,TrainOnWhat.ALL_ASSISTANT_MESSAGES)
    tokens=d.loss_fn_inputs['target_tokens'].to_torch().tolist()[prompt.length-1:]
    return SimpleNamespace(tokens=tokens,logprobs=[-.1]*len(tokens))

a,b=sequence('access'),sequence('billing')

class Service:
    def create_sampling_client(self,**kwargs):
        return future(self)

    def create_lora_training_client(self,**kwargs):
        return future(self)

    def sample(self,prompt,num_samples,sampling_params):
        return future(SimpleNamespace(sequences=[a,b,a,b][:num_samples]))

    def forward_backward(self,batch,loss_fn):
        assert batch
        losses.append(loss_fn)
        return future(SimpleNamespace(metrics={}))

    def optim_step(self,params):
        return future()

    def save_weights_for_sampler(self,name):
        return future(SimpleNamespace(path='tinker://fixture/'+name))

with tempfile.TemporaryDirectory() as tmp,patch.object(tinker,'ServiceClient',Service),patch.dict(os.environ,TINKER_API_KEY='fixture'):
    project=Path(tmp)/'tickets'
    invoke('demo',project)
    invoke('check',project)
    invoke('rl',project,'--approve')
    model,=(project/'runs').glob('*/model.json')
    result=json.loads(model.read_text())
    assert result['selected']=='sft' and set(result['scores'])=={'base','sft','rl'}
    assert losses==['cross_entropy','cross_entropy','importance_sampling']
    with patch.object(sys,'stdin',io.StringIO('test')):
        output=invoke('predict',model,'--approve')
    assert json.loads(json.loads(output))=={'team':'access'}
print('CLI demo, evaluation, LoRA, rewarded rollouts, sampler selection and inference passed with local service double.')
