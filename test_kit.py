"""Offline SDK smoke checks. Run against an extracted ZIP with its pinned dependencies."""
from types import SimpleNamespace
import json,sys,os
from pathlib import Path
sys.path.insert(0,str(Path.cwd()))
import run
import tinker
from tml_renderers.renderers import Inkling2
from tinker_cookbook.supervised.data import conversation_to_datums
from tinker_cookbook.messages import TrainOnWhat
assert run.strict('{"a":"b","a":"d"}') is None
a=json.loads(Path('train.jsonl').read_text().splitlines()[0])
r=Inkling2(effort=0.)
chat=[dict(role='system',content=json.load(open('experiment.json'))['instruction']),dict(role='user',content=a['input'])]
p,parser=run.prompt(r,chat)
d,=conversation_to_datums(chat+[dict(role='assistant',content=run.dump(a['output']))],r,None,TrainOnWhat.ALL_ASSISTANT_MESSAGES)
t=d.loss_fn_inputs['target_tokens'].to_torch().tolist()[p.length-1:]
seq=SimpleNamespace(tokens=t,logprobs=[-0.1]*len(t))
assert run.decode(parser,seq)==a['output']
assert len(run.rl_group(p,[seq,seq],[1,0]))==2
assert run.rl_group(p,[seq,seq],[0,0])==[]
assert run.score([a],[a['output']])['exact']==1
assert run.score([a],[None])['invalid_schema']==1
print('Inkling encode/decode, scoring and RL datums passed.')
