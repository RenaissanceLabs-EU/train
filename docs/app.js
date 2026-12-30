import {zipSync,strToU8} from './zip.js'
const $=s=>document.querySelector(s), el=(tag,text)=>{let n=document.createElement(tag);n.textContent=text;return n}
const c=$('canvas'),ctx=c.getContext('2d')
function draw(){
 c.width=1080;c.height=760;ctx.lineWidth=1.5
 for(let j=0;j<68;j++){
  ctx.beginPath()
  for(let i=0;i<510;i++){
   const x=i/510,y=j/68,peak=(a,b,w)=>Math.exp(-((x-a)**2+(y-b)**2*.5)/w)
   const z=.85*peak(.58,.42,.023)+.43*peak(.34,.52,.014)+.45*peak(.78,.68,.019)
   ctx.lineTo(55+x*885+y*118,404+270*y-397*z+24*Math.sin(x*11+y*4)-x*34)
  }
  ctx.fillStyle='#f8f6ef';ctx.strokeStyle=j<45?'#b8461a':'#854022';ctx.stroke();ctx.lineTo(1080,760);ctx.lineTo(0,760);ctx.fill()
 }
}
draw()
$('#guide').onclick=()=>$('dialog').showModal();$('#close').onclick=()=>$('dialog').close()
let design,requestBrief,editRows=[]
const brief=$('#brief'),status=$('#status'),submit=$('#design')
brief.oninput=()=>$('#meter').textContent=brief.value.length+' / 1,800'
const tasks=['Classify booking requests as move, keep, cancel or clarify. Return the confirmed weekday or unknown. Questions about availability must never move a booking.','Extract shipment status and whether a refund needs human review from short customer support messages.','Read a policy notice and decide if the change is proposed, adopted or in force. Flag cases with insufficient evidence.']
document.querySelectorAll('[data-use]').forEach(b=>b.onclick=async()=>{
 brief.value=tasks[b.dataset.use];brief.oninput();brief.focus()
 if(b.dataset.use==='0'&&!submit.disabled){const a=await fetch('sample.json');if(a.ok&&!submit.disabled&&brief.value===tasks[0])show(await a.json(),tasks[0],true)}
})
function show(plan,task,demo=false){
 design=plan;requestBrief=task;editRows=[];status.textContent='';$('#saved').textContent=''
 $('#result').hidden=false;$('#title').textContent=plan.title.replace(/([a-z])([A-Z])/g,'$1 $2')
 $('#source').textContent=(demo?'Worked example · ':'AI draft · ')+task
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
  a.append(el('small',(i<8?'Train ':'Validation ')+(i<8?i+1:i-7)),x,y);rows.append(a)
  editRows.push(()=>({input:x.value.trim(),output:Object.fromEntries(fields.map(([k,f])=>[k,f.value.trim()]))}))
 }
 $('#summary').textContent='Inkling-2-Small · 8 training rows · 4 validation rows · 2 supervised updates · exact JSON scoring'
 $('#result').scrollIntoView({behavior:'smooth'})
}
$('#designer').onsubmit=async e=>{
 e.preventDefault();const task=brief.value.trim()
 if(task.length<15){status.textContent='Add a little more detail about the expected output.';return}
 submit.disabled=true;brief.disabled=true
 document.querySelectorAll('[data-use]').forEach(b=>b.disabled=true)
 const start=Date.now(),tick=()=>status.textContent='Designing the task and generating examples… '+Math.floor((Date.now()-start)/1000)+'s'
 tick();const timer=setInterval(tick,1000)
 try{
  const res=await fetch('https://renaissance-train.birger-moell.workers.dev/api/design',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({brief:task}),signal:AbortSignal.timeout(150000)})
  const p=await res.json();if(!res.ok||p.refusal)status.textContent=p.error||p.refusal||'Design unavailable. Try again.'
  else show(p,task)
 }catch{status.textContent='Could not reach the designer. Try again or open Booking changes for a worked example.'}
 finally{clearInterval(timer);submit.disabled=false;brief.disabled=false;document.querySelectorAll('[data-use]').forEach(b=>b.disabled=false)}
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
  const a=el('a','');a.href=URL.createObjectURL(new Blob([zipSync(files)],{type:'application/zip'}));a.download='renaissance-train.zip';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);saved.textContent='ZIP ready · see instructions below'
 }catch{saved.textContent='Download failed. Please retry.'}
}
