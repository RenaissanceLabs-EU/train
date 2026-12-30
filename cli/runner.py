"""Outbound-only adapter. Only fixed CLI actions can run on a worker."""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import threading
import time
from urllib.request import Request, urlopen

AGENT='RenaissanceTrain/1.0 (+https://github.com/RenaissanceLabs-EU/train)'
DEFAULT='https://renaissance-train.birger-moell.workers.dev'


def api(op, **payload):
    url=os.getenv('TRAIN_URL',DEFAULT).rstrip('/')
    if not url.startswith('https://'):
        raise ValueError('Use HTTPS')
    req=Request(url+'/api/pilot/'+op,json.dumps(payload).encode(),
                {'User-Agent':AGENT,'Authorization':'Bearer '+os.environ['RUNNER_KEY'],'Content-Type':'application/json'})
    with urlopen(req, timeout=160) as response:
        return json.load(response)


def process(task, root, progress):
    cli=[sys.executable,'-I',str(Path(sys.argv[0]).resolve())]
    env={k:v for k,v in os.environ.items() if k!='RUNNER_KEY'}
    def invoke(args, data='', timeout=180):
        return subprocess.run(cli+args,input=data,text=True,cwd=root,env=env,check=True,
                              capture_output=True,timeout=timeout).stdout
    if task['type']=='predict':
        (root/'model.json').write_text(json.dumps({k:task[k] for k in ('instruction','path')}))
        answer=json.loads(invoke(['predict','model.json','--approve'],task['input']))
        return dict(answer=answer)
    plan=task['plan']
    invoke(['init','-','project'],json.dumps(plan))
    progress('Screening examples and checking split overlap')
    report=json.loads(invoke(['filter','project/train.jsonl','--holdout','project/validation.jsonl','--out','screen']))
    validation=json.loads(invoke(['filter','project/validation.jsonl','--out','dev-screen']))
    if report['rejected'] or validation['rejected']:
        raise ValueError('Review flagged examples before training')
    action='rl' if task['rl'] else 'train'
    with subprocess.Popen(cli+[action,'project','--approve'],cwd=root,env=env,stdout=subprocess.PIPE,
                          stderr=subprocess.DEVNULL,text=True) as child:
        timer=threading.Timer(3000,child.kill)
        timer.start()
        try:
            for line in child.stdout:
                if line.startswith('STAGE '):
                    progress(line[6:].strip())
            if child.wait()!=0:
                raise RuntimeError('Training failed')
        finally:
            timer.cancel()
            if child.poll() is None:
                child.kill()
    model,=(root/'project/runs').glob('*/model.json')
    result=json.loads(model.read_text())
    return dict(**result,title=plan['title'],skipped=task['rl'] and 'rl' not in result['scores'])


def serve():
    import tinker
    from tml_renderers.renderers import Inkling2
    if len(os.environ.get('RUNNER_KEY',''))<40:
        raise ValueError('Missing RUNNER_KEY')
    def heartbeat():
        while True:
            try:
                api('heartbeat')
            except Exception:
                print('Pilot unreachable',flush=True)
            time.sleep(30)
    threading.Thread(target=heartbeat,daemon=True).start()
    while True:
        try:
            task=api('claim')
            if task.get('id'):
                auth=dict(id=task['id'],lease=task['lease'])
                def progress(stage):
                    api('progress',**auth,stage=stage)
                try:
                    with tempfile.TemporaryDirectory() as tmp:
                        result=process(task,Path(tmp),progress)
                    payload=dict(success=True,**result)
                except Exception as exc:
                    print('Failed',task['id'],type(exc).__name__,flush=True)
                    payload=dict(success=False)
                api('finish',**auth,**payload)
        except Exception as exc:
            print('Pilot connection error',type(exc).__name__,flush=True)
        time.sleep(5)
