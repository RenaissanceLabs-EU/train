"""Native skill commands. No remote code loading or auto-installation."""
import argparse
import importlib
import json
from pathlib import Path
import sys
import tempfile
import urllib.parse
import urllib.request
from zipfile import ZipFile

COMMANDS={
    'datasets':('hfmeta','Search public dataset metadata, pull a full index or query the live Hub'),
    'models':('hfmodels','Search public model metadata, pull a full index or query the live Hub'),
    'quality':('dataset_quality','Audit pretraining, SFT, preference and RL datasets'),
    'multilingual':('multilingual_quality','Inspect language quality and sampling plans'),
    'personas':('personas_cli','Build synthetic persona seeds and user simulations'),
    'open-data':('open_data','Build grounded tasks from public statistics'),
    'skills':('find_renaissance_skill','Search the live Renaissance skills catalog'),
    'plan':('training_strategy','Choose an experiment using data and compute constraints'),
    'synth':('synthetic_training_data','Generate seeded JSONL data fixtures'),
    'filter':('filter_data','Screen JSONL and write a reason-coded report'),
}


def live(kind):
    p=argparse.ArgumentParser(description='Search the public Hub without a local index')
    p.add_argument('query')
    p.add_argument('--limit',type=int,default=10)
    p.add_argument('--author')
    p.add_argument('--filter',action='append',default=[],help='Hub filter tag, repeatable')
    a=p.parse_args()
    if not 1<=a.limit<=100:
        p.error('Choose 1 to 100 results')
    params=dict(search=a.query,limit=a.limit,filter=a.filter,sort='downloads',direction=-1)
    if a.author:
        params['author']=a.author
    url='https://huggingface.co/api/'+kind+'?'+urllib.parse.urlencode(params,doseq=True)
    try:
        req=urllib.request.Request(url,headers={'User-Agent':'RenaissanceTrain/1.1'})
        with urllib.request.urlopen(req,timeout=25) as f:
            rows=json.load(f)
    except (OSError,ValueError) as e:
        p.error('Hub search failed: '+str(e))
    for row in rows:
        print(json.dumps({k:row[k] for k in ('id','downloads','likes','tags','pipeline_tag','gated') if k in row},ensure_ascii=False))


def dispatch(name):
    tool=importlib.import_module(COMMANDS[name][0])
    bundle=sys.argv[0]
    sys.argv=[f'train {name}',*sys.argv[2:]]
    if name in ('models','datasets'):
        if sys.argv[1:2]==['live']:
            sys.argv=[f'train {name} live',*sys.argv[2:]]
            return live(name)
        args=sys.argv[1:]
        path=tool.DEFAULT_DB
        if args[:1]==['--db'] and len(args)>1:
            path,args=args[1],args[2:]
        elif args and args[0].startswith('--db='):
            path,args=args[0][5:],args[1:]
        if args and args[0] in ('search','show','stats') and '--help' not in args and '-h' not in args and not Path(path).is_file():
            sys.exit(f'No index at {path}. Run {name} pull for the full snapshot or {name} live QUERY for instant Hub search.')
        if not args or args[0] in ('-h','--help'):
            print(f'Also available without setup: train {name} live QUERY [--limit N] [--filter TAG]')
    if name=='multilingual':
        with tempfile.TemporaryDirectory() as tmp, ZipFile(bundle) as z:
            tool.RUBRIC_PATH=z.extract('rubric.json',tmp)
            tool.SIBLING_DQ_SCRIPT=z.extract('dataset_quality.py',tmp)
            return tool.main()
    return tool.main()
