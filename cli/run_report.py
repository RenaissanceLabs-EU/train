"""A portable report containing only measured run data and no outside dependencies."""
import html
from pathlib import Path


def report(r):
    esc=lambda text:html.escape(str(text))
    def score(metric):
        return f'{metric["correct"]} / {metric["n"]}'
    rows=[]
    for key,candidate in r['candidates'].items():
        v=candidate['validation']
        name=esc(key)
        bar=f'<meter aria-label="{name}" max="1" value="{v["accuracy"]}"></meter>'
        rows.append(f'<tr><td>{name} {"✓" if key==r["selected"] else ""}</td><td>{bar}</td><td>{score(v)}</td><td>{v["loss"]:.3f}</td></tr>')
    curves={k:v['training_loss'] for k,v in r['candidates'].items() if 'training_loss' in v}
    plot=''
    if curves:
        peak=max(.01,max(max(seq) for seq in curves.values()))
        steps=max(map(len,curves.values()))-1
        lines=[]
        for (name,curve),color in zip(curves.items(),['#ffb96a','#86eed4']):
            pts=' '.join(f'{32+600*i/steps:.2f},{194-180*y/peak:.2f}' for i,y in enumerate(curve))
            lines.append(f'<polyline points="{pts}" stroke="{color}" stroke-width="2.8" fill="none"><title>{esc(name)} · {curve[0]:.3f} → {curve[-1]:.3f}</title></polyline>')
        plot=f'''<section><h2>Training loss</h2><svg viewBox="0 0 640 224" role="img" aria-label="Training cross-entropy over optimizer steps">
        <path stroke="#ffffff44" d="M32 14H632 M32 104H632 M32 194H632"/>
        <g fill="#e1e6dd" font-size="12"><text y="18">{peak:.1f}</text><text y="198">0</text><text x="32" y="215">0</text><text x="575" y="215">{steps} steps</text></g>
        {''.join(lines)}</svg><div>{' &nbsp; '.join(f'<span style="color:{color}">{esc(name)} · {seq[-1]:.3f}</span>' for (name,seq),color in zip(curves.items(),['#ffb96a','#86eed4']))}</div></section>'''
    source=r['source']
    origin=source.get('id','Synthetic examples' if source.get('synthetic') else 'Local data')
    if source.get('id'):
        origin=f'<a href="https://huggingface.co/datasets/{esc(origin)}/tree/{esc(source["revision"])}">{esc(origin)}</a> · {esc(source.get("license"))}'
    caution='Synthetic labels need independent human review.' if source.get('synthetic') else 'Small pilot sample. Evaluate on new cases before deployment.'
    return f'''<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Train · Run report</title>
<style>body{{margin:44px auto;padding:0 5%;max-width:780px;background:#faf8f1;color:#20382e;font:16px/1.55 system-ui;overflow-wrap:anywhere}}section{{background:#16372c;color:#fff4db;padding:25px;border-radius:20px;margin-top:30px}}h1,h2,strong{{font:normal 40px/1.1 Georgia}}h2{{font-size:26px;margin:12px 0}}small{{font:13px monospace}}table,svg,meter{{width:100%}}td,th{{border-bottom:1px solid #dcd9cf;padding:10px 0;text-align:left}}td:nth-child(2){{width:30%;padding:0 12px}}meter::-webkit-meter-optimum-value{{background:#437864}}a{{color:#9e401f}}footer{{margin-top:24px;font-size:14px}}@media(max-width:540px){{td:nth-child(2),th:nth-child(2){{display:none}}h1{{font-size:32px}}}}</style>
<small>RENAISSANCE LABS &nbsp; / &nbsp; TRAIN &nbsp; / &nbsp; {esc(r['device'])}</small><h1>{esc(r['selected'])}</h1>
<p>{esc(r['task'])}</p><section><small>HELD-OUT TEST</small><p><strong>{r['test']['accuracy']:.1%}</strong> &nbsp; {score(r['test'])} correct</p>
{r['elapsed_seconds']:.1f} seconds &nbsp; · &nbsp; {r['peak_mlx_bytes']/1e9:.1f} GB peak MLX memory</section>
<h2>Model selection</h2><table><tr><th>Candidate</th><th></th><th>Validation</th><th>Log loss</th></tr>{''.join(rows)}</table>
<p>Selected by validation accuracy, then lower log loss. The test score uses the selected candidate only.</p>{plot}
<footer>{origin} · {r['counts']['train']} training · {r['counts']['validation']} validation · {r['counts']['test']} test<br>{esc(caution)}</footer>'''
