"""Outbound-only Mac worker. No shell, uploaded code or client-defined paths."""
import json
import os
from pathlib import Path
import re
import shutil
import signal
import subprocess
import sys
import threading
import time
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parent
JOBS = ROOT/'jobs'
API = 'https://renaissance-train.birger-moell.workers.dev/api/mini/'
CLI = [sys.executable, '-I', '-u', str(ROOT/'train.pyz')]
ID = re.compile('[a-f0-9]{32}')
STAGES = {
    'Loading selected local model':'Loading Inkling',
    'Generating synthetic examples locally':'Designing labels',
    'Generating train examples':'Writing training examples',
    'Generating test examples':'Writing new evaluation examples',
    'Screening examples':'Checking for duplicates and sensitive data',
    'Evaluated naive-bayes':'Checking the baseline',
    'Evaluated inkling-base':'Training adapters',
    'Sampling actions and optimizing label rewards':'Training with label rewards',
    'Evaluated inkling-rl':'Comparing checkpoints',
    'Complete':'Saving results',
}


def api(op, **payload):
    key = (ROOT/'key').read_text().strip()
    req = Request(API+op, json.dumps(payload,ensure_ascii=False).encode(),
                  {'User-Agent':'RenaissanceTrain/1.3','Content-Type':'application/json','Authorization':'Bearer '+key})
    with urlopen(req, timeout=12) as response:
        return json.load(response)


def cleanup():
    for path in JOBS.iterdir():
        if ID.fullmatch(path.name) and not path.is_symlink() and path.is_dir() and time.time()-path.stat().st_mtime>86400:
            shutil.rmtree(path)


def process(task, progress):
    ident,kind,text = task['id'],task['kind'],task['text']
    if not ID.fullmatch(ident) or kind not in ('predict','train','rl','data') or not 1<=len(text)<=360:
        raise ValueError('Invalid request')
    folder = JOBS/ident
    if kind=='predict':
        if not ID.fullmatch(task['parent']):
            raise ValueError('Invalid model')
        folder = JOBS/task['parent']
        args = ['classify','--',str(folder),text]
    else:
        flags = {'rl':['--rl'],'train':[],'data':['--data-only']}[kind]
        args = ['auto','--out',str(folder),'--minutes','4','--per-label','8',*flags,'--',text]
    env = {k:os.environ[k] for k in ('HOME','PATH','TMPDIR','LANG') if k in os.environ}
    env.update(HF_HUB_OFFLINE='1',HF_HUB_DISABLE_TELEMETRY='1',TOKENIZERS_PARALLELISM='false')
    with subprocess.Popen(CLI+args, env=env, cwd=JOBS, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                          stdin=subprocess.DEVNULL, text=True, start_new_session=True) as child:
        def stop():
            if child.poll() is None:
                try:
                    os.killpg(child.pid,signal.SIGKILL)
                except ProcessLookupError:
                    pass
        timer = threading.Timer(85 if kind=='predict' else 265,stop)
        timer.start()
        previous=last=''
        try:
            for line in child.stdout:
                last=line.strip()
                for prefix,stage in STAGES.items():
                    if last.startswith(prefix) and previous!=stage:
                        progress(stage)
                        previous=stage
            if child.wait():
                raise RuntimeError('Model process failed')
        finally:
            timer.cancel()
            stop()
    if kind=='predict':
        label=json.loads(last)['label']
        if label not in json.loads((folder/'model.json').read_text())['labels']:
            raise ValueError('Unknown prediction')
        return dict(label=label)
    report=json.loads((folder/'report.json').read_text())
    if report['stage']!='Complete':
        raise ValueError('Incomplete run')
    result={k:report[k] for k in ('labels','counts','elapsed_seconds','candidates','selected','test','rl','skipped','synthetic_disagreements') if k in report}
    examples=[]
    for split in ('train','validation','test'):
        for line in (folder/(split+'.jsonl')).read_text().splitlines():
            examples.append(dict(split=split,**json.loads(line)))
    result['examples']=examples
    if len(json.dumps(result,ensure_ascii=False).encode())>72000:
        raise ValueError('Oversized results')
    # The inference path only needs a trusted manifest and the winning weights.
    if kind=='data':
        shutil.rmtree(folder)
    else:
        manifest=json.loads((folder/'model.json').read_text())
        for path in folder.iterdir():
            if path.name not in ('model.json',manifest.get('adapter')):
                path.unlink()
    return result


def serve():
    os.umask(0o077)
    JOBS.mkdir(exist_ok=True)
    def heartbeat():
        while True:
            try:
                api('ping')
            except Exception:
                pass
            time.sleep(20)
    threading.Thread(target=heartbeat,daemon=True).start()
    while True:
        task={}
        try:
            cleanup()
            task=api('claim')
            if task.get('id'):
                auth=dict(id=task['id'],lease=task['lease'])
                def progress(stage):
                    try:
                        api('progress',**auth,stage=stage)
                    except OSError:
                        pass
                try:
                    result=process(task,progress)
                    payload=dict(ok=True,stage='Ready',result=result)
                except Exception as exc:
                    print('Failed',task['id'],type(exc).__name__,flush=True)
                    if ID.fullmatch(task['id']):
                        shutil.rmtree(JOBS/task['id'],ignore_errors=True)
                    payload=dict(ok=False,stage='Could not finish. Try shorter text or two clear categories.')
                for delay in (1,2,4):
                    try:
                        api('finish',**auth,**payload)
                        break
                    except OSError:
                        time.sleep(delay)
        except Exception as exc:
            print('Queue',type(exc).__name__,flush=True)
            time.sleep(10)
        time.sleep(1 if task else 5)


if __name__=='__main__':
    serve()
