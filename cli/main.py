"""Portable CLI for Renaissance Train. Package with python3 build_cli.py."""
import argparse
import json
import os
from pathlib import Path
import sys
import urllib.request
from zipfile import ZipFile
import run
import runner
import tools_cli


def project(plan, dest):
    rows = plan['examples']
    if len(rows) != 12 or not plan['instruction'].strip():
        raise ValueError('Expected instructions and twelve examples')
    run.validate(rows, set(rows[0]['output']))
    dest.mkdir(mode=0o700, parents=True, exist_ok=False)
    with ZipFile(sys.argv[0]) as bundle:
        for name in ['run.py', 'requirements.txt', 'LICENSE']:
            (dest/name).write_bytes(bundle.read(name))
    (dest/'experiment.json').write_text(run.dump({k:v for k,v in plan.items() if k not in ('examples','result')}))
    for name, split in [('train',rows[:8]),('validation',rows[8:])]:
        (dest/(name+'.jsonl')).write_text(''.join(run.dump(r)+'\n' for r in split))


def summarize(out):
    scores = {name: json.loads((out/(name+'.json')).read_text()) for name in ('base','sft','rl')
              if (out/(name+'.json')).exists()}
    selected = 'rl' if 'rl' in scores and scores['rl']['exact'] > scores['sft']['exact'] else 'sft'
    result = dict(scores=scores, selected=selected, path=(out/(selected+'.path')).read_text(),
                  instruction=json.loads((out/'experiment.json').read_text())['instruction'])
    (out/'model.json').write_text(run.dump(result))
    print(run.dump(dict(scores=scores, selected=selected, model=str(out/'model.json'))))


def predict(model, text):
    import tinker
    from tml_renderers.renderers import Inkling2
    from tinker_cookbook.messages import get_text_content
    from tinker_cookbook.parsing import parse_reply
    renderer = Inkling2(effort=0.)
    prompt, parser = run.prompt(renderer,[{'role':'system','content':model['instruction']},
                                           {'role':'user','content':text}])
    if prompt.length>4096:
        raise ValueError('Prompt too long')
    service = tinker.ServiceClient()
    client = service.create_sampling_client(model_path=model['path']).result()
    params = tinker.SamplingParams(max_tokens=256, temperature=0., stop=renderer.stop())
    seq = client.sample(prompt=prompt,num_samples=1,sampling_params=params).result().sequences[0]
    return get_text_content(parse_reply(parser,seq.tokens))


def main():
    parser = argparse.ArgumentParser(prog='train',description='Renaissance Train · open source Tinker experiments')
    subs = parser.add_subparsers(dest='command', required=True)
    subs.add_parser('research',help='Run strategy and bounded Hub searches from JSON on stdin')
    subs.add_parser('mcp',help='Serve a portable experiment and research tools over MCP stdio')
    if len(sys.argv)>1 and sys.argv[1] in ('research','mcp'):
        import research
        return research.main()
    subs.add_parser('preferences',help='Generate synthetic preference pairs')
    if len(sys.argv)>1 and sys.argv[1]=='preferences':
        import preferences
        return preferences.main()
    subs.add_parser('finetune',help='Train a full-vocabulary Inkling LM head LoRA')
    subs.add_parser('chat',help='Generate an answer with a saved LoRA using JSON on stdin')
    if len(sys.argv)>1 and sys.argv[1] in ('finetune','chat'):
        import generative
        return generative.main()
    subs.add_parser('auto',help='Run a time-bounded local Inkling classification experiment')
    subs.add_parser('classify',help='Run the selected local model')
    if len(sys.argv)>1 and sys.argv[1] in ('auto','classify'):
        import autopilot
        return autopilot.main() if sys.argv[1]=='auto' else autopilot.infer()
    if len(sys.argv)>1 and sys.argv[1] in tools_cli.COMMANDS:
        sys.exit(tools_cli.dispatch(sys.argv[1]))
    for name, (_,help_text) in tools_cli.COMMANDS.items():
        subs.add_parser(name,help=help_text)
    for name, desc in [('demo','Create an offline ticket routing project'),('design','Send a public brief to the Renaissance agent'),
                       ('init','Import an experiment JSON with 12 examples')]:
        sub = subs.add_parser(name,help=desc)
        if name!='demo':
            sub.add_argument('source')
        sub.add_argument('dest',type=Path)
    for name in ('check','prepare','train','rl','baseline','generate','score'):
        sub = subs.add_parser(name,help={'train':'Supervised LoRA','rl':'LoRA followed by exact-match RL'}.get(name,name.capitalize()+' a project'))
        sub.add_argument('project',type=Path)
        if name in ('train','rl','prepare','check'):
            sub.add_argument('--extra',type=Path,help='Reviewed additional Train JSONL examples')
        if name=='score':
            sub.add_argument('--predictions',type=Path,required=True)
        if name in ('train','rl','generate','baseline'):
            sub.add_argument('--approve',action='store_true')
    sub = subs.add_parser('predict',help='Read input from stdin and query a saved Tinker sampler')
    sub.add_argument('model',type=Path)
    sub.add_argument('--approve',action='store_true')
    sub = subs.add_parser('serve',help='Process private pilot jobs using this CLI')
    sub.add_argument('--approve',action='store_true')
    args = parser.parse_args()
    action = args.command
    if hasattr(args,'approve') and not (args.approve and os.getenv('TINKER_API_KEY')):
        parser.error('Billable actions require TINKER_API_KEY and --approve')
    if action=='serve':
        return runner.serve()
    if action=='predict':
        print(json.dumps(predict(json.loads(args.model.read_text()),sys.stdin.read()),ensure_ascii=False))
        return
    if action in ('init','demo','design'):
        if action=='demo':
            with ZipFile(sys.argv[0]) as z:
                plan=json.loads(z.read('tickets.json'))
        elif action=='init':
            plan=json.load(sys.stdin) if args.source=='-' else json.loads(Path(args.source).read_text())
        else:
            api=os.getenv('TRAIN_URL',runner.DEFAULT).rstrip('/')
            req=urllib.request.Request(api+'/api/design',json.dumps({'brief':args.source}).encode(),
                {'User-Agent':runner.AGENT,'Content-Type':'application/json','Origin':api})
            try:
                with urllib.request.urlopen(req,timeout=160) as response:
                    plan=json.load(response)
            except urllib.error.HTTPError as error:
                message='Designer returned HTTP '+str(error.code)
                if error.headers.get_content_type()=='application/json':
                    message=json.load(error).get('error',message)
                parser.error(message)
            except urllib.error.URLError:
                parser.error('Unable to reach the designer. Check TRAIN_URL or use demo offline.')
            if plan.get('refusal'):
                parser.error(plan['refusal'])
        project(plan,args.dest)
        print(args.dest)
        return
    cmd=[action]
    if getattr(args,'extra',None):
        cmd+=['--extra',str(args.extra.resolve())]
    if getattr(args,'approve',False):
        cmd.append('--approve')
    if action=='score':
        cmd+=['--predictions',str(args.predictions.resolve())]
    os.chdir(args.project)
    run.main(cmd,progress=lambda stage: print('STAGE '+stage,flush=True))
    if action in ('train','rl'):
        summarize(max(Path('runs').iterdir(),key=lambda d:int(d.name) if d.name.isdigit() else -1))


if __name__=='__main__':
    main()
