import {zipSync,strToU8} from './zip.js'
const $=s=>document.querySelector(s), el=(tag,text)=>{let n=document.createElement(tag);n.textContent=text;return n}
const c=$('canvas'),ctx=c.getContext('2d')
const reduced=matchMedia('(prefers-reduced-motion: reduce)')
let frame=0
function draw(t=0){
 if(t-frame<50 && t!==0)return
 frame=t
 const w=c.clientWidth,h=c.clientHeight
 if(!w)return
 const dpr=Math.min(devicePixelRatio,2)
 if(c.width!==Math.round(w*dpr)||c.height!==Math.round(h*dpr)){
  c.width=w*dpr;c.height=h*dpr
 }
 ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,w,h)
 const phase=reduced.matches?0:t/4100
 ctx.lineWidth=.85
 for(let j=0;j<57;j++){
  const z=j/56
  ctx.beginPath()
  for(let px=0;px<=w+3;px+=3){
   const x=px/w
   const bell=(a,b)=>Math.exp(-(((x-a)/b)**2))
   const left=bell(.045+.12*z+.014*Math.sin(phase),.14+.06*z)
   const right=bell(.925-.155*z+.018*Math.sin(phase+.6),.115+.07*z)
   const y=.70+.47*z-(.53*left+.60*right)*(1-.68*z)+.08*Math.sin(14*x+phase+z*6)+.033*Math.cos(23*x-z*4)
   ctx.lineTo(px,y*h)
  }
  ctx.strokeStyle='rgba(200,73,23,'+(.50+.29*z)+')';ctx.stroke()
 }
}
function animate(t){
 if(!document.hidden&&!$('#home').hidden)draw(t)
 if(!reduced.matches)requestAnimationFrame(animate)
}
draw();requestAnimationFrame(animate)
window.addEventListener('resize',()=>draw())
reduced.onchange=()=>{draw();if(!reduced.matches)requestAnimationFrame(animate)}
$('#guide').onclick=()=>$('dialog').showModal();$('#close').onclick=()=>$('dialog').close()
let design,requestBrief,editRows=[]
const brief=$('#brief'),status=$('#status'),submit=$('#design')
brief.oninput=()=>$('#meter').textContent=brief.value.length>1500?brief.value.length+' / 1,800':'Inkling-2-Small'
const tasks=['Classify booking requests as move, keep, cancel or clarify. Return the confirmed weekday or unknown. Questions about availability must never move a booking.','Extract shipment status and whether a refund needs human review from short customer support messages.','Read a policy notice and decide if the change is proposed, adopted or in force. Flag cases with insufficient evidence.']
let current=0,dirty=false
function select(i){
 current=(i+12)%12
 document.querySelectorAll('#rows article').forEach((a,n)=>a.hidden=n!==current)
 $('#counter').textContent=(current<8?'Training':'Validation')+' · '+(current+1)+' / 12'
}
$('#result').oninput=()=>{dirty=true;$('#saved').textContent=''}
$('#back').onclick=()=>{
 if(dirty&&!confirm('Discard your edits and return to the task?'))return
 $('#result').hidden=true;$('#home').hidden=false;draw();window.scrollTo(0,0);brief.focus({preventScroll:true})
}
$('#prev').onclick=()=>select(current-1)
$('#next').onclick=()=>select(current+1)
document.querySelectorAll('[data-use]').forEach(b=>b.onclick=async()=>{
 const i=Number(b.dataset.use)
 try{
  const a=await fetch(['sample.json','refund.json','policy.json'][i])
  if(!a.ok)throw Error()
  const plan=await a.json()
  if(submit.disabled||$('#home').hidden)return
  brief.value=tasks[i];brief.oninput();show(plan,tasks[i],true)
 }catch{status.textContent='Unable to open demo. Please retry.'}
})
function show(plan,task,demo=false){
 design=plan;requestBrief=task;editRows=[];status.textContent='';$('#saved').textContent=''
 dirty=false;$('#home').hidden=true;$('#result').hidden=false;document.querySelectorAll('#result details').forEach(d=>d.open=false);$('#title').textContent=plan.title.replace(/([a-z])([A-Z])/g,'$1 $2')
 $('#source').textContent=demo?'Demo · Synthetic data':'AI draft · Review labels'
 const notes=$('#notes');notes.replaceChildren()
 for(const [name,key] of [['Costly failure','risk'],['Simpler alternative','baseline'],['Question for the reviewer','review'],['When to consider RL','rl']]){
  const d=el('div','');d.append(el('b',name),el('span',plan[key]));notes.append(d)
 }
 $('#instruction').value=plan.instruction
 const rows=$('#rows');rows.replaceChildren()
 for(const [i,row] of plan.examples.entries()){
  const a=el('article',''),x=el('textarea',''),y=el('div','')
  x.value=row.input;x.setAttribute('aria-label','Input '+(i+1));x.rows=3
  const fields=Object.entries(row.output).map(([k,v])=>{const label=el('label',k),f=el('input','');f.value=v;label.append(f);y.append(label);return [k,f]})
  const label=el('label','Input');label.append(x);a.append(label,y);rows.append(a)
  editRows.push(()=>({input:x.value.trim(),output:Object.fromEntries(fields.map(([k,f])=>[k,f.value.trim()]))}))
 }
 select(0);window.scrollTo(0,0);$('#next').focus({preventScroll:true})
}
$('#designer').onsubmit=async e=>{
 e.preventDefault();const task=brief.value.trim()
 if(task.length<15){status.textContent='Add a little more detail about the expected output.';return}
 submit.disabled=true;brief.disabled=true;submit.textContent='Building…'
 document.querySelectorAll('[data-use]').forEach(b=>b.disabled=true)
 const start=Date.now(),tick=()=>status.textContent='Generating training data · '+Math.floor((Date.now()-start)/1000)+'s'
 tick();const timer=setInterval(tick,1000)
 try{
  const res=await fetch('https://renaissance-train.birger-moell.workers.dev/api/design',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({brief:task}),signal:AbortSignal.timeout(150000)})
  const p=await res.json();if(!res.ok||p.refusal)status.textContent=p.error||p.refusal||'Design unavailable. Try again.'
  else show(p,task)
 }catch{status.textContent='Could not reach the designer. Try again or open Booking changes for a worked example.'}
 finally{clearInterval(timer);submit.disabled=false;brief.disabled=false;submit.textContent='Build experiment ↑';document.querySelectorAll('[data-use]').forEach(b=>b.disabled=false)}
}
$('#download').onclick=async()=>{
 const saved=$('#saved'),rows=editRows.map(f=>f()),instruction=$('#instruction').value.trim()
 if(!instruction||rows.some(r=>!r.input||r.input.length>6000||JSON.stringify(r.output).length>560)||new Set(rows.map(r=>r.input.toLowerCase().replace(/\s/g,''))).size!==12){saved.textContent='Check instructions, duplicate or empty inputs and long targets.';return}
 const {examples,...plan}=design, files={}
 files['experiment.json']=strToU8(JSON.stringify({...plan,brief:requestBrief,instruction},null,2))
 const lines=a=>strToU8(a.map(x=>JSON.stringify(x)).join('\n')+'\n')
 files['train.jsonl']=lines(rows.slice(0,8));files['validation.jsonl']=lines(rows.slice(8))
 try{
  await Promise.all(['run.py','README.md','requirements.txt'].map(async name=>{const r=await fetch('kit/'+name);if(!r.ok)throw Error();files[name]=new Uint8Array(await r.arrayBuffer())}))
  const a=el('a','');a.href=URL.createObjectURL(new Blob([zipSync(files)],{type:'application/zip'}));a.download='renaissance-train.zip';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);dirty=false;saved.textContent='ZIP ready';$('#run').open=true
 }catch{saved.textContent='Download failed. Please retry.'}
}
brief.onkeydown=e=>{
 if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)&&!submit.disabled){
  e.preventDefault();$('#designer').requestSubmit()
 }
}
