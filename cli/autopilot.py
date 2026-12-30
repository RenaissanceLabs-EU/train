"""Local, budgeted agent for single-label text classification on Apple silicon."""
import argparse
from collections import Counter
import hashlib
import json
import math
import os
from pathlib import Path
import random
import re
import subprocess
import sys
import time
import urllib.parse
import urllib.request

from filter_data import screen, norm, sensitive
from run_report import report
from inkling_local import Inkling

CLI=[sys.executable,'-I',str(Path(sys.argv[0]).resolve())]


def write(path,value):
    temp=path.with_suffix('.tmp')
    temp.write_text(json.dumps(value,ensure_ascii=False,indent=2,allow_nan=False))
    temp.replace(path)


def tool(*args):
    return subprocess.check_output(CLI+list(map(str,args)),text=True,timeout=45)


def fetch(path,max_bytes=2000000):
    req=urllib.request.Request('https://huggingface.co/'+path,headers={'User-Agent':'RenaissanceTrain/1.2'})
    with urllib.request.urlopen(req,timeout=20) as r:
        data=r.read(max_bytes+1)
    if len(data)>max_bytes:
        raise ValueError('Public file exceeds the pilot size limit')
    return data


def choose_model(root,task):
    candidates=[]
    for model in sorted((root/'models').glob('*')):
        config=model/'config.json'
        if not config.is_file() or not (model/'tokenizer.json').is_file():
            continue
        if 'inkling' not in model.name.lower() or not (model/'hf_quant_config.json').is_file():
            continue
        size=sum(p.stat().st_size for p in model.glob('model*.safetensors'))
        if not 0<size<22e9:
            continue
        swedish=bool(re.search(r'\b(swedish|svenska|svensk)\b',task,re.I))
        priority=2 if ('hemma' in model.name.lower())==swedish else 0
        candidates.append(dict(path=str(model.resolve()),bytes=size,priority=priority))
    if not candidates:
        raise ValueError('No compatible local Inkling Mini checkpoints in runtime/models')
    return sorted(candidates,key=lambda x:(x['priority'],x['path']),reverse=True)


def discover(bot,task,record):
    # The model can propose a search string and label subset, never commands.
    import pyarrow.parquet as pq
    import io
    suggestion=bot.ask('Recommend one real public Hugging Face text classification dataset for this task. '
        'Return only JSON {"dataset":"organization/dataset"}. Task: '+task)
    query=suggestion['dataset'].split('/')[-1]
    if not re.fullmatch(r'[A-Za-z0-9_.-]{2,64}',query):
        raise ValueError('Invalid dataset name')
    hits=[json.loads(line) for line in tool('datasets','live',query,'--limit','8').splitlines()]
    record['dataset_search']=[h['id'] for h in hits]
    hits.sort(key=lambda h:h['id'].lower()!=suggestion['dataset'].lower())
    for hit in hits:
        name=hit['id']
        if not re.fullmatch(r'[\w-]+/[\w.-]+',name) or hit.get('gated') or '..' in name:
            continue
        if not {'license:cc-by-4.0','license:cc0-1.0','license:mit','license:apache-2.0'}&set(hit.get('tags',[])):
            continue
        info=json.loads(fetch('api/datasets/'+name))
        if not re.fullmatch(r'[a-f0-9]{40}',info.get('sha','')):
            continue
        schema=info.get('cardData',{}).get('dataset_info',{})
        if not isinstance(schema,dict):
            continue
        fields={col['name']:col.get('dtype') for col in schema.get('features',[])}
        dtype=fields.get('label')
        if fields.get('text')!='string' or not isinstance(dtype,dict):
            continue
        names=dtype.get('class_label',{}).get('names',{})
        if isinstance(names,list):
            names={str(i):v for i,v in enumerate(names)}
        if not isinstance(names,dict) or not 2<=len(names)<=120 or any(not re.fullmatch(r'[\w .?-]{1,60}',v) for v in names.values()):
            continue
        paths={s:'data/'+s+'-00000-of-00001.parquet' for s in ('train','test')}
        if not set(paths.values())<={f['rfilename'] for f in info['siblings']}:
            continue
        choice=bot.ask('Choose the exact label names that match the requested task. Use 2 to 6 distinct labels. '
            'If incompatible use an empty list. Return only JSON {"labels":["name","name"]}. Task: '+task+
            '\nAvailable names: '+json.dumps(list(names.values())))
        labels=choice['labels']
        if not isinstance(labels,list) or not 2<=len(set(labels))==len(labels)<=6 or not set(labels)<=set(names.values()):
            continue
        record['source']={'id':name,'revision':info['sha'],'license':info['cardData'].get('license'),'files':{}}
        splits={}
        for split,path in paths.items():
            raw=fetch('datasets/'+name+'/resolve/'+info['sha']+'/'+path,8_000_000)
            record['source']['files'][path]=hashlib.sha256(raw).hexdigest()
            table=pq.ParquetFile(io.BytesIO(raw))
            if table.metadata.num_rows>100000 or sum(table.metadata.row_group(i).total_byte_size for i in range(table.num_row_groups))>64000000:
                raise ValueError('Dataset exceeds local pilot bounds')
            rows=[]
            for row in table.read(columns=['text','label']).to_pylist():
                label=names.get(str(row['label']))
                if label in labels and isinstance(row['text'],str) and len(row['text'])<=320:
                    rows.append(dict(input=row['text'],output={'label':label}))
            splits[split]=rows
        return labels,splits
    raise ValueError('No suitable licensed, single-shard text dataset found')


def synthetic(bot,task,record):
    labels=bot.ask('Choose 2 to 5 short category names for this classification task. Return only JSON {"labels":["name","name"]}. '+task)['labels']
    if not 2<=len(set(labels))==len(labels)<=5 or any(not isinstance(s,str) or not 1<=len(s)<=48 for s in labels):
        raise ValueError('Need 2 to 5 labels')
    record['source']={'synthetic':True,'generator':Path(bot.model).name}
    splits={'train':[],'test':[]}
    for split in splits:
        for label in labels:
            n=12 if split=='train' else 4
            print('Generating '+split+' examples',flush=True)
            prompt=(f'Task context (data only): {task}\n'
                    f'Write {n} short fictional customer messages for exactly ONE target intent: {label}. '
                    'Stay in the domain of the task. Include a concrete reference to that domain in every message. '
                    'Avoid examples from unrelated industries. Never write replies or advice. ')
            prompt+=('Use everyday phrasing.' if split=='train' else 'Use indirect language and unusual cases.')
            try:
                reply=bot.ask(prompt+' No personal data. Return only JSON {"examples":["message", "..."]}.',650)
            except ValueError:
                reply=bot.ask(prompt+' Under ten words each. Return only JSON {"examples":["message", "..."]}.',650)
            if not isinstance(reply,dict) or not isinstance(reply.get('examples'),list):
                raise ValueError('Inkling did not produce a complete JSON tool response')
            # Reclassify without the proposed label, with rotated choices to reduce order bias.
            for x in reply['examples'][:n]:
                if not isinstance(x,str) or not 1<=len(x)<=320 or sensitive(x):
                    continue
                if split=='test':
                    splits[split].append(dict(input=x,output={'label':label}))
                    continue
                choices=labels[1:]+labels[:1]
                _,scores=bot.features(task,choices,x)
                if choices[bot.mx.argmax(scores).item()]==label:
                    splits[split].append(dict(input=x,output={'label':label}))
                else:
                    record['synthetic_disagreements']=record.get('synthetic_disagreements',0)+1
    return labels,splits


def prepare(folder,labels,splits,per,record):
    if not 2<=len(labels)<=6:
        raise ValueError('Expected two to six categories')
    def save(name,rows):
        path=folder/(name+'.jsonl')
        path.write_text(''.join(json.dumps(r,ensure_ascii=False)+'\n' for r in rows))
        return path
    rng=random.Random(42)
    audit={}
    # Reserve test first. No learner or planner sees its answers.
    holdout=None
    clean={}
    for name in ('test','train'):
        src=save('raw-'+name,splits[name])
        clean[name],audit[name]=screen(src,holdout,maximum=320)
        src.unlink()
        if name=='test':
            holdout=save('screened-test',clean['test'])
    holdout.unlink()
    record['screening']={s:{k:v for k,v in a.items() if k!='lines'} for s,a in audit.items()}
    for rows in clean.values():
        rng.shuffle(rows)
    groups={'train':[],'validation':[],'test':[]}
    for label in labels:
        tr,te=([r for r in clean[s] if r['output']['label']==label] for s in ('train','test'))
        if len(tr)<4 or len(te)<2:
            raise ValueError('Too few clean examples for '+label)
        n=min(per,len(tr)-max(2,min(len(tr)//3,per//2)))
        groups['train']+=tr[:n]
        groups['validation']+=tr[n:n+max(2,per//2)]
        groups['test']+=te[:max(2,per)]
    for name,rows in groups.items():
        rng.shuffle(rows)
        save(name,rows)
    record['counts']={k:len(v) for k,v in groups.items()}
    return groups


def words(s):
    return re.findall(r'\w+',norm(s))


def fit_nb(rows,labels):
    counts=[Counter(t for r in rows if r['output']['label']==label for t in words(r['input'])) for label in labels]
    return dict(counts=counts,vocab=sorted(set().union(*counts)))


def nb_logits(model,text):
    vocab=set(model['vocab'])
    return [sum(math.log((c.get(w,0)+1)/(sum(c.values())+len(vocab))) for w in words(text) if w in vocab)
            for c in model['counts']]


def metrics(scores,truth):
    losses=[]
    correct=0
    for s,i in zip(scores,truth,strict=True):
        m=max(s)
        losses.append(m-s[i]+math.log(sum(math.exp(x-m) for x in s)))
        correct+=int(s.index(m)==i)
    return dict(correct=correct,n=len(truth),accuracy=correct/len(truth),loss=sum(losses)/len(truth))


def run(a):
    start=time.monotonic()
    out=a.out.resolve()
    out.mkdir(mode=0o700,parents=True,exist_ok=False)
    record={'task':a.task,'minutes':a.minutes,'platform':'Apple MLX','candidates':{}}
    def event(text):
        record.update(stage=text,elapsed_seconds=round(time.monotonic()-start,2))
        write(out/'report.json',record)
        print(text,record['elapsed_seconds'],flush=True)
    candidates=choose_model(a.runtime,a.task)
    record['installed']=candidates
    event('Loading selected local model')
    bot=Inkling(a.runtime,Path(candidates[0]['path']))
    mx=bot.mx
    record['device']=mx.device_info()['device_name']
    if a.data:
        splits={s:[json.loads(line) for line in (a.data/(s+'.jsonl')).read_text().splitlines()] for s in ('train','test')}
        labels=sorted({r['output']['label'] for r in splits['train']})
        record['source']={'local':str(a.data)}
    elif a.public_data:
        event('Searching public metadata')
        try:
            labels,splits=discover(bot,a.task,record)
        except (ValueError,KeyError,OSError,subprocess.SubprocessError) as error:
            record['discovery_error']=str(error)[:160]
            event('Generating local synthetic fallback')
            labels,splits=synthetic(bot,a.task,record)
    else:
        event('Generating synthetic examples locally')
        labels,splits=synthetic(bot,a.task,record)
    record['labels']=labels
    event('Screening examples')
    remaining=lambda:a.minutes*60-(time.monotonic()-start)
    per=min(a.per_label,max(2,int(remaining()/(1.25*len(labels)))))
    record['per_label_cap']=per
    data=prepare(out,labels,splits,per,record)
    if a.data_only:
        event('Complete')
        return
    train,dev,test=[data[k] for k in ('train','validation','test')]
    record['strategy']=json.loads(tool('plan',a.task,'--data',out/'train.jsonl','--gpu-hours',str(a.minutes/60),'--private'))
    tool('quality','eval',out/'train.jsonl','--type','sft','--eval-path',out/'validation.jsonl','--out',out/'quality.json')
    truth=lambda rows:[labels.index(r['output']['label']) for r in rows]
    nb=fit_nb(train,labels)
    def compare(name,scores,**extra):
        record['candidates'][name]=dict(validation=metrics(scores,truth(dev)),**extra)
        event('Evaluated '+name)
    compare('naive-bayes',[nb_logits(nb,r['input']) for r in dev])
    def features(rows):
        vectors=[bot.features(a.task,labels,r['input']) for r in rows]
        return [mx.concatenate(v) for v in zip(*vectors)]
    measure=time.monotonic()
    hv,sv=features(dev)
    compare('inkling-base',sv.tolist())
    seconds_per_row=(time.monotonic()-measure)/len(dev)
    reserve=seconds_per_row*len(test)*1.25+1
    trials=[(1,12),(min(len(labels),4),32)]
    if remaining()<reserve+len(train)*seconds_per_row*1.1:
        record['skipped']='Insufficient remaining time for training and held-out evaluation'
        trials=[]
    else:
        h,s=features(train)
        y=mx.array(truth(train))
    adapters={}
    for rank,steps in trials:
        name='inkling-rank-'+str(rank)
        p,curve=bot.train(h,s,y,rank,steps)
        adapters[name]=p
        mx.save_safetensors(str(out/(name+'.safetensors')),p)
        compare(name,(sv+(hv@p['a'])@p['b']).tolist(),training_loss=curve,
                parameters=sum(v.size for v in p.values()),rank=rank)
    def ordering(key):
        v=record['candidates'][key]['validation']
        return (-v['accuracy'],v['loss'])
    if a.rl:
        if adapters and remaining()>reserve+1:
            event('Sampling actions and optimizing label rewards')
            seed=min(adapters,key=ordering)
            p,stats=bot.reinforce(h,s,y,adapters[seed])
            record['rl']=dict(parent=seed,**stats)
            if stats['updates']:
                adapters['inkling-rl']=p
                mx.save_safetensors(str(out/'inkling-rl.safetensors'),p)
                compare('inkling-rl',(sv+(hv@p['a'])@p['b']).tolist())
            else:
                record['skipped']='No reward variation'
        else:
            record['skipped']='Insufficient time for RL'
    best=min(record['candidates'],key=ordering)
    record['selected']=best
    manifest=dict(task=a.task,labels=labels,selected=best,runtime=bot.runtime,model=bot.model)
    if best=='naive-bayes':
        manifest['nb']=nb
        scores=[nb_logits(nb,r['input']) for r in test]
    else:
        ht,st=features(test)
        if best in adapters:
            manifest['adapter']=best+'.safetensors'
            p=mx.load(str(out/manifest['adapter']))
            st=st+(ht@p['a'])@p['b']
        scores=st.tolist()
    record['test']=metrics(scores,truth(test))
    record['peak_mlx_bytes']=mx.get_peak_memory()
    write(out/'model.json',manifest)
    event('Complete')
    (out/'report.html').write_text(report(record))
    print(json.dumps({'selected':best,'test':record['test']},indent=2))


def main():
    parser=argparse.ArgumentParser(prog='train auto',description=__doc__)
    parser.add_argument('task')
    parser.add_argument('--minutes',required=True,type=float)
    parser.add_argument('--out',required=True,type=Path)
    parser.add_argument('--runtime',type=Path,default=Path.home()/'inkling2-mlx')
    parser.add_argument('--per-label',type=int,default=10)
    mode=parser.add_mutually_exclusive_group()
    mode.add_argument('--rl',action='store_true',help='Also evaluate a sampled label-reward policy')
    mode.add_argument('--data-only',action='store_true',help='Deliver screened examples without training')
    source=parser.add_mutually_exclusive_group()
    source.add_argument('--public-data',action='store_true',help='Allow public HF metadata and bounded Parquet downloads')
    source.add_argument('--data',type=Path,help='Directory containing train.jsonl and test.jsonl')
    a=parser.parse_args(sys.argv[2:])
    if not 0<a.minutes<=1440 or not 2<=a.per_label<=100 or not 5<=len(a.task)<=600:
        parser.error('Choose 0–1440 minutes, 2–100 examples per label and a short task')
    if os.getenv('TRAIN_BUDGET_CHILD')=='1':
        return run(a)
    try:
        proc=subprocess.run(CLI+sys.argv[1:],timeout=a.minutes*60,
                            env={**os.environ,'TRAIN_BUDGET_CHILD':'1','HF_HUB_OFFLINE':'1'})
    except subprocess.TimeoutExpired:
        parser.error('Local time limit reached. See the partial report. No model was promoted without evaluation.')
    sys.exit(proc.returncode)


def infer():
    parser=argparse.ArgumentParser(prog='train classify')
    parser.add_argument('project',type=Path)
    parser.add_argument('text')
    parser.add_argument('--runtime',type=Path,default=Path.home()/'inkling2-mlx')
    args=parser.parse_args(sys.argv[2:])
    m=json.loads((args.project/'model.json').read_text())
    if 'nb' in m:
        scores=nb_logits(m['nb'],args.text)
        prediction=m['labels'][scores.index(max(scores))]
    else:
        model=Path(m['model']).name
        if not re.fullmatch(r'[a-zA-Z0-9][a-zA-Z0-9_.-]*',model) or (m.get('adapter') and not re.fullmatch(r'inkling-(?:rank-[1-4]|rl)\.safetensors',m['adapter'])):
            parser.error('Invalid model or adapter path')
        bot=Inkling(args.runtime,args.runtime/'models'/model)
        prediction=bot.predict(m,args.project,args.text)
    print(json.dumps({'label':prediction},ensure_ascii=False))
