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
$('#guide').onclick=()=>$('#info').showModal();$('#close').onclick=()=>$('#info').close()
let design,requestBrief,editRows=[]
const brief=$('#brief'),status=$('#status'),submit=$('#design')
import {setupPlanner,beginPlan,closePlan} from './planner.js?v=planner2'
import {setupMini,startMini,closeMini} from './mini-client.js'
const jobKind=$('#jobKind')
setupMini(brief,submit,jobKind)
const tasks=['Classify booking requests as move, keep, cancel or clarify. Return the confirmed weekday or unknown. Questions about availability must never move a booking.','Extract shipment status and whether a refund needs human review from short customer support messages.','Read a policy notice and decide if the change is proposed, adopted or in force. Flag cases with insufficient evidence.','Route support tickets to billing or account access based on the immediate blocker.']
let current=0,dirty=false
setupPlanner()
function select(i){
 const total=editRows.length, count=total-4;current=(i+total)%total
 document.querySelectorAll('#rows article').forEach((a,n)=>a.hidden=n!==current)
 $('#counter').textContent=(current<count?'Training':'Validation')+' · '+(current+1)+' / '+total;$('#counts').textContent=count+' training examples · 4 validation cases'
}
$('#result').oninput=e=>{
 if(e.target.closest('#inference'))return
 dirty=true;$('#saved').textContent='';$('#save').textContent='Save on device';if(e.target.closest('#rows'))invalidate()
}
$('#back').onclick=()=>{
 if(dirty&&!confirm('Discard your edits and return to the task?'))return
 closePlan();closeMini();dirty=false;$('#result').hidden=true;$('#home').hidden=false;draw();window.scrollTo(0,0);brief.focus({preventScroll:true})
}
$('#prev').onclick=()=>select(current-1)
$('#next').onclick=()=>select(current+1)
document.querySelectorAll('[data-use]').forEach(b=>b.onclick=async()=>{
 const i=Number(b.dataset.use)
 try{
  const a=await fetch(['sample.json','refund.json','policy.json','tickets.json'][i])
  if(!a.ok)throw Error()
  const plan=await a.json()
  if(submit.disabled||$('#home').hidden)return
  brief.value=tasks[i];brief.oninput();show(plan,tasks[i],true)
 }catch{status.textContent='Unable to open demo. Please retry.'}
})
function show(plan,task,demo=false){
 closePlan();closeMini();const {result,...project}=plan;design=project;$('#bubble').textContent=task;requestBrief=task;editRows=[];status.textContent='';$('#saved').textContent=''
 dirty=false;$('#home').hidden=true;$('#result').hidden=false;document.querySelectorAll('#result details').forEach(d=>d.open=false);$('#title').textContent=plan.title.replace(/([a-z])([A-Z])/g,'$1 $2')
 $('#source').textContent=demo?'Demo · Synthetic data':'Synthetic data'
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
 select(0);mode('kit');$('#save').textContent='Save on device';window.scrollTo(0,0);fit(result)
}
$('#designer').onsubmit=async e=>{
 e.preventDefault();const task=brief.value.trim()
 if(jobKind.value==='plan'&&task.length>=3){beginPlan(task);return}
 if(task.length<15){status.textContent='Add a little more detail about the expected output.';return}
 if(jobKind.value!=='quick'){
  submit.disabled=jobKind.disabled=brief.disabled=true
  try{await startMini(jobKind.value,task)}
  catch(error){status.textContent=error.message}
  finally{submit.disabled=jobKind.disabled=brief.disabled=false}
  return
 }
 submit.disabled=true;brief.disabled=true;submit.textContent='Building…'
 document.querySelectorAll('[data-use]').forEach(b=>b.disabled=true)
 $('#home').hidden=true;$('#pending').hidden=false;$('#request').textContent=task
 const ctrl=new AbortController()
 $('#cancel').onclick=()=>ctrl.abort()
 const start=Date.now(),tick=()=>$('#working').textContent='Creating examples and training your model · '+Math.floor((Date.now()-start)/1000)+'s'
 tick();const timer=setInterval(tick,1000)
 try{
  const res=await fetch('https://renaissance-train.birger-moell.workers.dev/api/design',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({brief:task}),signal:AbortSignal.any([ctrl.signal,AbortSignal.timeout(150000)])})
  const p=await res.json();if(!res.ok||p.refusal)status.textContent=p.error||p.refusal||'Design unavailable. Try again.'
  else show(p,task)
 }catch{if(!ctrl.signal.aborted)status.textContent='Could not reach the designer. Try again or open Booking changes for a worked example.'}
 finally{$('#pending').hidden=true;$('#home').hidden=!$('#result').hidden;clearInterval(timer);submit.disabled=false;brief.disabled=false;submit.textContent='Train model ↑';document.querySelectorAll('[data-use]').forEach(b=>b.disabled=false)}
}
$('#download').onclick=async()=>{
 const saved=$('#saved'),rows=editRows.map(f=>f()),instruction=$('#instruction').value.trim()
 if(!instruction||rows.some(r=>!r.input||r.input.length>6000||JSON.stringify(r.output).length>560)||new Set(rows.map(r=>r.input.toLowerCase().replace(/\s/g,''))).size!==rows.length){saved.textContent='Check instructions, duplicate or empty inputs and long targets.';return}
 const {examples,...plan}=design, files={},local=destination==='local'
 files['experiment.json']=strToU8(JSON.stringify({...plan,brief:requestBrief,instruction},null,2))
 const lines=a=>strToU8(a.map(x=>JSON.stringify(x)).join('\n')+'\n')
 files['train.jsonl']=lines(rows.slice(0,-4));files['validation.jsonl']=lines(rows.slice(-4))
 try{
  await Promise.all(['run.py','README.md','requirements.txt',...(local?['laptop.py']:[])].map(async name=>{const r=await fetch((local&&name!=='run.py'?'local/':'kit/')+name);if(!r.ok)throw Error();files[name]=new Uint8Array(await r.arrayBuffer())}))
  zip(files,local?'renaissance-laptop':'renaissance-tinker')
  saved.textContent='ZIP ready';$(local?'#localrun':'#run').open=true
 }catch{saved.textContent='Download failed. Please retry.'}
}
brief.onkeydown=e=>{
 if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)&&!submit.disabled){
  e.preventDefault();$('#designer').requestSubmit()
 }
}
import {train,predict,features} from './browser.js'
let destination='browser',model=null,version=0
function zip(files,name){
 const a=el('a','');a.href=URL.createObjectURL(new Blob([zipSync(files)],{type:'application/zip'}));a.download=name+'.zip';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000)
}
function invalidate(){
 version++;model=null;clearAnswer();$('#metrics').hidden=true;$('#fitstatus').textContent='';$('#guess').textContent='';$('#query').value='';$('#fit').disabled=false;$('#fit').textContent='Retrain';$('#exportmodel').disabled=true;$('#activity').textContent='Retrain to apply your changes.'
}
function mode(m){
 destination=m
 for(const b of document.querySelectorAll('[data-mode]'))b.setAttribute('aria-pressed',String(b.dataset.mode===m))
 $('#laptop').hidden=$('#localrun').hidden=m!=='local'
 $('.actions').hidden=false;$('#run').hidden=m!=='kit'
 $('#saved').textContent=''
 $('#download').textContent=m==='kit'?'Download Tinker pack ↓':'Download laptop pack ↓'
 $('#description').textContent={
 local:'Qwen 0.5B · Generate data, fine-tune with LoRA and evaluate on your own machine. No API key.',
 kit:'Inkling-2-Small · Run data generation, supervised fine-tuning and optional RL with your own Tinker credits.'
 }[m]
}
document.querySelectorAll('[data-mode]').forEach(b=>b.onclick=()=>mode(b.dataset.mode))
const rowsNow=()=>editRows.map(f=>f())
$('#fit').onclick=()=>fit()
async function fit(remote){
 invalidate()
 const token=version,rows=rowsNow(),out=$('#fitstatus')
 if(rows.some(r=>!r.input||r.input.length>6000||Object.values(r.output).some(v=>!v))||new Set(rows.map(r=>r.input.toLowerCase().replace(/\s/g,''))).size!==rows.length){out.textContent='Check for duplicate inputs, long inputs or empty values.';return}
 $('#fit').disabled=true;out.textContent='Fitting '+(rows.length-4)+' examples…'
 try{
  $('#activity').textContent='Comparing models…'
  const result=remote||await train(rows)
  if(token!==version)return
  model=result.model
  $('#metrics').hidden=false
  $('#fit').textContent='Train again'
  out.textContent=''
  $('#exportmodel').disabled=false
  $('#activity').replaceChildren(el('p','✓  Trained on '+(rows.length-4)+' examples.'),el('p','✓  Compared two settings and kept the one with lower average loss.'),el('p','Your model matched '+result.report.filter(r=>r.ok).length+' of 4 synthetic examples. Try a new message or correct a prediction to teach it.'))
  $('#trials').textContent=(remote?'Cloud':result.engine)+' · Four-fold training loss by regularization strength '+result.trials.map(t=>t.reg+' → '+t.loss.toFixed(3)).join(' / ')+'. Chart shows mean binary log loss across known labels.'
  chart(result.curve)
  $('#score').textContent=result.report.filter(r=>r.ok).length+' / 4'
  $('#fields').textContent=result.model.map(({field})=>field+' '+result.report.filter(r=>r.output[field]===r.guess[field]).length+'/4').join(' · ')
  $('#comparison').textContent='Most common labels: '+result.baseline+'/4 · Synthetic validation only'
  const detail=$('#breakdown');detail.replaceChildren()
  for(const r of result.report)detail.append(el('p',(r.ok?'✓ ':'✕ ')+r.input+'\nExpected '+JSON.stringify(r.output)+'\nPredicted '+JSON.stringify(r.guess)))

 }catch(error){console.error(error);out.textContent='Could not fit these examples. Check the labels and try again.'}
 finally{$('#fit').disabled=false}
}
$('#inference').onsubmit=e=>{
 e.preventDefault();if(!model)return
 clearAnswer()
 const prediction=predict(model,$('#query').value)
 for(const [key,value] of Object.entries(prediction)){
  const label=el('label',key),input=el('input','');input.value=value;input.dataset.field=key;label.append(input);$('#guess').append(label)
 }
 $('#teach').hidden=false
 $('#lesson').textContent='Edit the predicted fields, then teach the model.'
}
$('#exportmodel').onclick=()=>{
 if(!model)return
 const offline=`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Renaissance Train</title>
<style>body{background:#132822;color:#fff4db;font:18px system-ui;max-width:640px;margin:12vh auto;padding:24px}h1{font:42px Georgia}input,button{padding:14px;font:inherit;border:0;border-radius:12px}input{width:65%}button{background:#ffc07c;cursor:pointer}pre{white-space:pre-wrap;overflow-wrap:anywhere}</style>
Renaissance Labs · Offline classifier<h1>Try your model</h1><form><input required aria-label="Message" placeholder="Write a new example…"> <button>Try it</button></form><pre aria-live="polite"></pre>
<script>${features.toString()}
${predict.toString()}
const model=${JSON.stringify(model).replaceAll('<','\\u003c')}
document.querySelector('form').onsubmit=e=>{e.preventDefault();document.querySelector('pre').textContent=JSON.stringify(predict(model,document.querySelector('input').value),null,2)}
</script>`
 zip({'try.html':strToU8(offline),'model.json': strToU8(JSON.stringify(model)),'predict.mjs':strToU8("import {readFileSync} from 'node:fs'\n"+features.toString()+'\n'+predict.toString()+"\nconsole.log(predict(JSON.parse(readFileSync(new URL('./model.json',import.meta.url))),process.argv.slice(2).join(' ')))"),'README.txt':strToU8('Unzip and open try.html in a browser, or run node predict.mjs "Your text" with Node 20+. This classifier can only return known labels. Keep the weights private. Four synthetic validation cases cannot establish accuracy.')},'renaissance-classifier')
}
$('#help').onclick=$('#guide').onclick
$('#hardware').onclick=()=>$('#specs').showModal()
$('#specs').oninput=()=>{
 const ram=Number($('#ram').value),disk=Number($('#disk').value)
 $('#advice').textContent=!ram||!disk?'Enter both values.':ram>=16&&disk>=12?'Good starting point for the Qwen laptop pack. Run the included hardware check to confirm GPU support.':'Try Browser first. For Qwen we recommend 16 GB RAM and 12 GB free disk.'
}
function sidebar(open){
 $('#side').classList.toggle('open',open);$('#menu').setAttribute('aria-expanded',String(open))
}
$('#menu').onclick=()=>sidebar(!$('#side').classList.contains('open'))
document.addEventListener('click',e=>{if(!e.target.closest('#side,#menu'))sidebar(false)})
document.addEventListener('keydown',e=>{if(e.key==='Escape')sidebar(false)})
$('#new').onclick=()=>{
 if(submit.disabled){$('#cancel').click();return}
 if($('#home').hidden)$('#back').click()
 if(!$('#home').hidden){jobKind.value='plan';brief.value='';brief.oninput();sidebar(false);brief.focus()}
}
const storageKey='train-projects-v1'
function recent(){
 try{return JSON.parse(localStorage.getItem(storageKey)||'[]')}catch{return []}
}
function persist(list){
 try{localStorage.setItem(storageKey,JSON.stringify(list));renderRecent();return true}
 catch{alert('Storage unavailable. Download the project to keep it.');return false}
}
function renderRecent(){
 const area=$('#recent'),list=recent();area.replaceChildren()
 if(!list.length)area.append(el('p','Save a project to reopen it here.'))
 for(const item of list){
  const row=el('div',''),load=el('button',item.name),del=el('button','×')
  load.title=item.name;del.setAttribute('aria-label','Delete '+item.name)
  load.onclick=()=>{
   if(submit.disabled||dirty&&!confirm('Discard unsaved edits?'))return
   brief.value=item.task;brief.oninput();show(item.plan,item.task);$('#source').textContent='Saved on device';sidebar(false)
  }
  del.onclick=()=>{if(confirm('Remove '+item.name+' from this browser?'))persist(recent().filter(x=>x.name!==item.name))}
  row.append(load,del);area.append(row)
 }
}
$('#save').onclick=()=>{
 const name=prompt('Save this brief and examples in this browser as',design.title)?.trim()
 if(!name)return
 const list=recent()
 if(list.some(x=>x.name===name)&&!confirm('Replace the saved project?'))return
 const item={name,task:requestBrief,plan:{...design,instruction:$('#instruction').value,examples:rowsNow()}}
 if(persist([item,...list.filter(x=>x.name!==name)])){dirty=false;$('#save').textContent='Saved ✓'}
}
renderRecent()

function clearAnswer(){
 $('#guess').replaceChildren();$('#teach').hidden=true;$('#lesson').textContent=''
}
$('#query').oninput=clearAnswer
$('#teach').onclick=()=>{
 const rows=rowsNow(),input=$('#query').value.trim(),key=s=>s.toLowerCase().replace(/\s/g,'')
 const output=Object.fromEntries([...document.querySelectorAll('#guess input')].map(f=>[f.dataset.field,f.value.trim()]))
 const warn=s=>$('#lesson').textContent=s
 if(!input||!Object.keys(output).length||Object.values(output).some(v=>!v)||JSON.stringify(output).length>560)return warn('Use a new input and short, nonempty answers.')
 if(rows.some(r=>key(r.input)===key(input)))return warn('Already in the dataset. Choose a new input to keep validation separate.')
 if(rows.length>=36)return warn('This browser demo supports up to 32 training inputs.')
 rows.splice(rows.length-4,0,{input,output})
 const source=$('#source').textContent
 show({...design,instruction:$('#instruction').value,examples:rows},requestBrief)
 $('#source').textContent=source;select(rows.length-5)
 dirty=true
}

function chart(curve){
 const host=$('#plot'),last=curve.at(-1),max=Math.max(.8,...curve.flatMap(p=>[p.training,p.validation]))
 $('#loss').textContent=last.validation.toFixed(3)
 const width=Math.max(260,host.clientWidth),height=Math.min(228,width*.55)
 const x=p=>36+(width-52)*p.step/last.step,y=v=>16+(height-44)*(1-v/max)
 const grid=[0,.5,1].map(f=>`<path d="M36 ${y(max*f)}H${width-16}" stroke="#fff" opacity=".17" stroke-dasharray="3 4"/><text x="0" y="${y(max*f)+4}">${(max*f).toFixed(2)}</text>`).join('')
 const ticks=curve.filter(p=>p.step%20===0).map(p=>`<text text-anchor="middle" x="${x(p)}" y="${height-7}">${p.step}</text>`).join('')
 function line(key,color){
  const d=curve.map(p=>x(p)+','+y(p[key])).join(' ')
  return `<polyline points="${d}" stroke="${color}" stroke-width="2.6" stroke-linejoin="round" fill="none"/><circle cx="${x(last)}" cy="${y(last[key])}" fill="${color}" r="4"/>`
 }
 const hover=curve.map(p=>`<rect x="${x(p)-(width-52)/40}" width="${(width-52)/20}" height="${height}" fill="transparent"><title>Step ${p.step} · Validation ${p.validation.toFixed(3)} · Training ${p.training.toFixed(3)}</title></rect>`).join('')
 host.innerHTML=`<svg role="img" aria-label="Loss over 80 steps. Validation from ${curve[0].validation.toFixed(3)} to ${last.validation.toFixed(3)}, training to ${last.training.toFixed(3)}" viewBox="0 0 ${width} ${height}" font-size="11" font-family="M" fill="#dbdfd6">${grid}${ticks}${line('training','#9fe2cf')}${line('validation','#ffc07c')}${hover}</svg>`
}
