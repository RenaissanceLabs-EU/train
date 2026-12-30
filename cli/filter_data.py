"""Screen bounded JSONL datasets before review. No raw examples in rejection receipts."""
import argparse
from collections import Counter, defaultdict
import hashlib
import json
from pathlib import Path
import unicodedata
import dataset_quality as quality
from run import strict


def norm(s):
    return ' '.join(unicodedata.normalize('NFKC',s).casefold().split())


def sensitive(text):
    return any(pattern.search(text) for pattern in (
        quality.RE_EMAIL,quality.RE_PHONE,quality.RE_SSN,quality.RE_SECRET,quality.RE_IPV4
    )) or quality.has_valid_credit_card(text)


def fields(row,kind):
    if not isinstance(row,dict):
        raise ValueError()
    if kind=='train':
        x,y=row['input'],row['output']
        if not isinstance(y,dict) or not y or not all(k.strip() and isinstance(v,str) and v.strip() for k,v in y.items()):
            raise ValueError()
        if len(json.dumps(y,ensure_ascii=False))>600:
            raise ValueError()
    elif kind=='preference':
        x=row['prompt']
        y=[row['chosen'],row['rejected']]
        if not all(isinstance(s,str) and norm(s) for s in y) or norm(y[0])==norm(y[1]):
            raise ValueError()
    else:
        x,y=row['text'],None
    if not isinstance(x,str) or not norm(x):
        raise ValueError()
    group=row.get('meta',{})
    if not isinstance(group,dict):
        raise ValueError()
    return norm(x),json.dumps(y,ensure_ascii=False,sort_keys=True),str(group.get('group',''))


def screen(path,holdout=None,kind='train',threshold=.85,minimum=1,maximum=6000):
    held,groups=set(),set()
    schema=None
    if holdout:
        with holdout.open(encoding='utf8') as f:
            for i,line in enumerate(f,1):
                try:
                    row=strict(line)
                    x,_,g=fields(row,kind)
                    if kind=='train':
                        schema=schema or set(row['output'])
                        if set(row['output'])!=schema:
                            raise ValueError()
                except (KeyError,ValueError,TypeError):
                    raise ValueError(f'Invalid held-out row {i}') from None
                held.add(x)
                if g:
                    groups.add(g)
    rejected={}
    rows=[]
    targets=defaultdict(set)
    digest=hashlib.sha256()
    with path.open('rb') as f:
        for i,line in enumerate(f,1):
            digest.update(line)
            try:
                row=strict(line.decode('utf8'))
                x,y,g=fields(row,kind)
                payload=json.dumps(row,ensure_ascii=False,allow_nan=False)
                payload.encode('utf8')
            except (ValueError,KeyError,TypeError,UnicodeError):
                rejected[i]='schema'
                continue
            if sensitive(payload):
                rejected[i]='sensitive'
            elif x in held or (g and g in groups):
                rejected[i]='held_out'
            elif not minimum<=len(x)<=maximum or (kind=='train' and len(row['input'])>6000):
                rejected[i]='length'
            elif kind=='train' and schema is not None and set(row['output'])!=schema:
                rejected[i]='fields'
            else:
                if kind=='train':
                    schema=set(row['output'])
                targets[x].add(y)
                rows.append((i,x,row))
    seen=set()
    candidates=[]
    for i,x,row in rows:
        if len(targets[x])>1:
            rejected[i]='conflicting_targets'
        elif x in seen:
            rejected[i]='duplicate'
        else:
            candidates.append((i,x,row))
            seen.add(x)
    texts=sorted(held)+[x for _,x,_ in candidates]
    near,_=quality.find_near_duplicates(texts,threshold=threshold)
    kept=[]
    for j,(i,x,row) in enumerate(candidates,len(held)):
        if j in near:
            rejected[i]='near_duplicate'
        else:
            kept.append(row)
    receipt=dict(source_sha256=digest.hexdigest(),kept=len(kept),rejected=len(rejected),
                 reasons=dict(Counter(rejected.values())),lines=dict(sorted(rejected.items())),
                 threshold=threshold,kind=kind)
    return kept,receipt


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('source',type=Path)
    p.add_argument('--holdout',type=Path)
    p.add_argument('--out',required=True,type=Path,help='New directory for accepted.jsonl and receipt.json')
    p.add_argument('--kind',choices=['train','preference','text'],default='train')
    p.add_argument('--threshold',type=float,default=.85)
    p.add_argument('--min-chars',type=int,default=1)
    p.add_argument('--max-chars',type=int,default=6000)
    a=p.parse_args()
    if not 0<a.threshold<=1 or not 1<=a.min_chars<=a.max_chars:
        p.error('Invalid similarity or length bounds')
    try:
        kept,receipt=screen(a.source,a.holdout,a.kind,a.threshold,a.min_chars,a.max_chars)
        a.out.mkdir(mode=0o700,parents=True,exist_ok=False)
        with (a.out/'accepted.jsonl').open('x',encoding='utf8') as f:
            for row in kept:
                print(json.dumps(row,ensure_ascii=False),file=f)
        (a.out/'receipt.json').write_text(json.dumps(receipt,indent=2))
    except (OSError,ValueError) as exc:
        p.error(str(exc))
    print(json.dumps({k:v for k,v in receipt.items() if k!='lines'}))
