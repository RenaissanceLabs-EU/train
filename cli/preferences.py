"""Generate draft preference pairs, never learner updates."""
import argparse
import json
from pathlib import Path
import re
import sys
import time

from filter_data import norm, screen
from inkling_local import Inkling

TOPICS=('library loans','a delayed bus','booking a sports hall','school meals',
        'a recycling centre','temporary roadworks','a museum visit','a swimming pool',
        'a public meeting','a missed delivery','a park closure','a course registration')


def draft(engine, task, folder):
    swedish=bool(re.search(r'klarspr[åa]k|swedish|svenska',task,re.I))
    plain=bool(re.search(r'klarspr[åa]k|plain (language|swedish)',task,re.I))
    rows=[]
    seen=set()
    print('Drafting preference pairs',flush=True)
    for i,topic in enumerate(TOPICS):
        instructions=('Create one fictional preference pair matching this task. Write a realistic user prompt, '
                      'a good answer and a plausible weaker answer. Vary the scenario. '
                      f'Idea {i+1}: {topic} if relevant. ')
        if swedish:
            instructions+='Write every field in Swedish. '
        if plain:
            instructions+=('The prompt must ask to rewrite an included bureaucratic sentence in plain language. '
                           'Chosen directly addresses the reader using active verbs. Rejected restates the same facts '
                           'in unnecessarily formal language. Preserve all facts and numbers. ')
        instructions+=('No personal data. One short sentence per answer. Return only JSON '
                       '{"prompt":"...","chosen":"...","rejected":"..."}. Task: '+task)
        try:
            pair=engine.ask(instructions,300)
        except ValueError:
            continue
        if not isinstance(pair,dict):
            continue
        keys=('prompt','chosen','rejected')
        if any(not isinstance(pair.get(k),str) or not 8<=len(pair[k].strip())<=500 or '<|' in pair[k] for k in keys):
            continue
        row={k:pair[k].strip() for k in keys}
        values={norm(x) for x in row.values()}
        if len(values)!=3 or seen & values:
            continue
        if plain and any(sorted(re.findall(r'\d+',row[k]))!=sorted(re.findall(r'\d+',row['prompt'])) for k in keys[1:]):
            continue
        if swedish and not re.search(r'[åäö]|\b(du|det|din|ska|att|en|till|kan|som|av|och)\b',row['chosen'],re.I):
            continue
        seen.update(values)
        rows.append(row)
        if len(rows)==8:
            break
    print('Screening preference pairs',flush=True)
    path=folder/'drafts.jsonl'
    path.write_text(''.join(json.dumps(r,ensure_ascii=False)+'\n' for r in rows))
    clean,_=screen(path,kind='preference',maximum=500)
    path.unlink()
    if len(clean)<3:
        raise ValueError('Too few preference pairs')
    for i,r in enumerate(clean):
        r['split']='validation' if i>=len(clean)-min(2,len(clean)//3) else 'train'
    return clean


def main():
    parser=argparse.ArgumentParser(prog='train preferences')
    parser.add_argument('--runtime',type=Path,default=Path.home()/'inkling2-mlx')
    parser.add_argument('folder',type=Path)
    parser.add_argument('task')
    args=parser.parse_args(sys.argv[2:])
    if not 15<=len(args.task)<=360 or '<|' in args.task:
        parser.error('Write a brief of 15 to 360 characters')
    start=time.monotonic()
    args.folder.mkdir(mode=0o700,parents=True,exist_ok=False)
    print('Loading selected local model',flush=True)
    engine=Inkling(args.runtime,args.runtime/'models'/'inkling-2-mini-base')
    rows=draft(engine,args.task,args.folder)
    counts={s:sum(r['split']==s for r in rows) for s in ('train','validation')}
    (args.folder/'preferences.jsonl').write_text(''.join(json.dumps(r,ensure_ascii=False)+'\n' for r in rows))
    (args.folder/'report.json').write_text(json.dumps(dict(stage='Complete',counts=counts,examples=rows,
                                                           elapsed_seconds=round(time.monotonic()-start,2))))
    print('Complete',counts,flush=True)
