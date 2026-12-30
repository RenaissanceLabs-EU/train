import {zipSync,strToU8} from './zip.js'
import {inspect} from './sources.mjs'
import {request,closeMini} from './mini-client.js'
const $=id=>document.getElementById(id)
const node=(parent,tag,text,cls='')=>{
 const n=document.createElement(tag);n.textContent=text;n.className=cls;parent.append(n);return n
}
const labels={method:'Approach',data:'Data strategy',evaluation:'How to measure success',next:'Next step',question:'Open question'}
let project,epoch=0,db,busy=false
const openDB=()=>db??=new Promise((resolve,reject)=>{
 const op=indexedDB.open('renaissance-plans',1)
 op.onupgradeneeded=()=>op.result.createObjectStore('projects',{keyPath:'id'})
 op.onsuccess=()=>resolve(op.result)
 op.onerror=()=>reject(op.error)
})
async function store(method,arg){
 const conn=await openDB()
 return new Promise((resolve,reject)=>{
  const tx=conn.transaction('projects',['get','getAll'].includes(method)?'readonly':'readwrite')
  const op=tx.objectStore('projects')[method](arg)
  tx.oncomplete=()=>resolve(op.result)
  tx.onabort=()=>reject(tx.error)
 })
}
function info(text){$('thinking').textContent=text}
function recovery(p,reason){
 const last=p.messages.at(-1)
 if(last?.role!=='user')return
 const rewrite=/rewrit|simplif|plain language|klarspråk|klartext/i.test(p.plan.objective)
 const starter=rewrite?{
  method:'Compare a small instruction model with a plain-language prompt before fine-tuning.',
  data:'Pair original passages with reviewed rewrites. Keep whole documents apart across training and evaluation.',
  evaluation:'Have readers check clarity. Flag changed names, dates, amounts, obligations and exceptions.',
  next:'Collect ten representative passages and review the baseline rewrites with a subject expert.',
  question:'Which documents should we start with?'
 }:{
  method:'Test a simple baseline on representative examples before choosing a training method.',
  data:'Collect input and expected output pairs. Reserve separate examples for evaluation.',
  evaluation:'Compare the baseline and candidate on the same held-out examples. Review the most costly mistakes.',
  next:'Write five examples and mark what a good response must include.',
  question:'Which mistakes would make the model unusable?'
 }
 if(!p.messages.some(m=>m.role==='assistant')){
  for(const [k,v] of Object.entries(starter))if(!p.plan[k])p.plan[k]=v
  p.starter=true
 }
 info((reason||'The last message has no reply yet.')+(p.starter?' Showing a local starter plan.':' Your existing plan is unchanged.'))
 const retry=node($('thinking'),'button','Retry message','seePlan')
 retry.id='retryAdvice'
 retry.onclick=()=>talk(last.text)
}
async function recent(){
 const all=await store('getAll')
 const box=$('planRecent');box.replaceChildren()
 if(all.length)node(box,'small','Plans · On device')
 for(const item of all.sort((a,b)=>b.modified-a.modified)){
  const btn=node(box,'button',item.plan.objective||'Untitled plan')
  btn.onclick=async()=>{
   if($('design').disabled)return
   if(!$('result').hidden){$('back').click();if(!$('result').hidden)return}
   const saved=await store('get',item.id)
   if(saved)show(saved)
  }
 }
}
async function save(){
 const p=project
 p.modified=Date.now()
 $('savePlan').textContent='Saving…'
 try{
  await store('put',p)
  if(p===project)$('savePlan').textContent='Saved locally'
  await recent()
 }catch{if(p===project)$('savePlan').textContent='Storage unavailable · Export before leaving'}
}
function page(id){
 for(const b of document.querySelectorAll('[data-page]')){
  $(b.dataset.page).hidden=b.dataset.page!==id
  b.setAttribute('aria-pressed',String(b.dataset.page===id))
 }
}
export function closePlan(){
 ++epoch;project=null
 $('planner').hidden=true
 if(location.hash.startsWith('#plan='))history.replaceState(null,'',location.pathname)
}
function lock(value){
 busy=value
 for(const n of document.querySelectorAll('#sendPlan,#lookup button,#planner .attach'))n.disabled=value
}
function show(p){
 epoch++;project=p;closeMini()
 $('home').hidden=$('result').hidden=true
 $('planner').hidden=false
 $('side').classList.remove('open')
 $('menu').setAttribute('aria-expanded','false')
 $('follow').value=$('term').value=''
 $('includeFiles').checked=false
 $('searchOpt').checked=p.allowSearch!==false
 history.replaceState(null,'','#plan='+p.id)
 lock(false);info('');page('outline');render()
 $('savePlan').textContent='On device'
 if(p.messages.at(-1)?.role==='user'){recovery(p);render();save()}
 window.scrollTo(0,0)
}
export function beginPlan(task){
 const p={id:crypto.randomUUID(),allowSearch:true,plan:{objective:task,budget:null},messages:[],uploads:[],selected:[],history:[]}
 show(p)
 if(task){p.plan.objective=task.slice(0,700);talk(task)}
 else {page('sources');save()}
}
function catalog(parent,hit,kind){
 const card=node(parent,'div','','sourceCard')
 const link=node(card,'a',hit.id+' ↗')
 link.href='https://huggingface.co/'+(kind==='datasets'?'datasets/':'')+hit.id
 link.target='_blank';link.rel='noopener noreferrer'
 node(card,'small',[hit.license||'License unknown',hit.downloads.toLocaleString()+' downloads',hit.gated?'Gated':'',...hit.tags].filter(Boolean).join(' · '))
 const found=project.selected.find(x=>x.id===hit.id&&x.kind===kind)
 const button=node(card,'button',found?'Remove':'＋ Add '+(kind==='datasets'?'dataset':'model'))
 button.onclick=()=>{
  if(found)project.selected.splice(project.selected.indexOf(found),1)
  else project.selected.push({...hit,kind})
  render();save()
 }
}
function render(){
 const p=project
 for(const f of document.querySelectorAll('[data-field]')){
  if(f!==document.activeElement)f.value=p.plan[f.dataset.field]??''
 }
 const chat=$('dialogue');chat.replaceChildren()
 if(!p.messages.length)node(chat,'p','Tell me what a good prediction or reply looks like. I can check your data structure and search for public datasets.')
 for(const m of p.messages){
  if(m.role==='assistant')node(chat,'strong','✦ Renaissance','who')
  node(chat,'div',m.text,m.role==='user'?'userLine':'responsePlan')
 }
 chat.scrollTop=chat.scrollHeight
 const count=p.uploads.length+p.selected.length
 $('sourceCount').textContent=count?count+' selected sources':'No sources selected'
 $('packageInfo').textContent=count+' sources · '+p.messages.length+' messages'
 $('includeFiles').disabled=!p.uploads.length
 const box=$('filesPlan');box.replaceChildren()
 for(const f of p.uploads){
  const card=node(box,'div','','sourceCard')
  node(card,'strong',f.name)
  node(card,'small',f.count+' rows · '+f.duplicates+' duplicates · '+f.incomplete+' incomplete · '+f.pairs+' preference pairs · '+f.rows+' demonstrations')
  node(card,'p',f.fields.join(' · '))
  const detail=node(card,'details','')
  node(detail,'summary','Preview on device')
  for(const sample of f.preview)node(detail,'pre',sample)
  node(card,'button','Remove').onclick=()=>{p.uploads.splice(p.uploads.indexOf(f),1);render();save()}
 }
 const chosen=$('chosenPlan');chosen.replaceChildren()
 if(p.selected.length)node(chosen,'h3','Selected for review')
 for(const hit of p.selected)catalog(chosen,hit,hit.kind)
 const matches=$('matches'),actions=$('actions')
 matches.replaceChildren();actions.replaceChildren()
 const seen=new Set()
 for(const h of [...p.history].reverse()){
  const s=h.strategy
  node(actions,'strong','train plan · '+s.recommendation)
  node(actions,'p',[s.next_step,...s.reasons].join(' '))
  for(const r of h.searches){
   const label=r.tool+' · '+r.query
   node(actions,'div',label+' · '+(r.error||r.hits.length+' results'))
   if(seen.has(label))continue
   seen.add(label)
   node(matches,'h3',label)
   if(!r.hits.length)node(matches,'p',r.error||'No matches. Try a broader keyword.')
   for(const hit of r.hits)catalog(matches,hit,r.tool)
  }
 }
 if(!p.history.length)node(actions,'p','No CLI calls yet.')
 const last=p.history.at(-1)
 if(last){
  const n=last.strategy.rows+last.strategy.pairs
  const hint=n>0&&n<32?'Only '+n+' candidate training records. Use these for a pipeline check and collect independent evaluation cases.':last.strategy.next_step
  node(chat,'div','CLI · '+hint,'cliHint')
 }
 const n=last?.searches.reduce((sum,r)=>sum+r.hits.length,0)||0
 if(n)node(chat,'button','View '+n+' catalog results →','seePlan').onclick=()=>page('sources')
 chat.scrollTop=chat.scrollHeight
}
function meta(p){
 return p.uploads.map(({file,preview,...f},i)=>({...f,path:'data/'+(i+1)+'.'+f.name.split('.').at(-1).toLowerCase()}))
}
async function advise(p,tools){
 const input={allowPublicSearch:p.allowSearch!==false,plan:p.plan,messages:(tools?p.messages.slice(0,-1):p.messages).slice(-6).map(m=>({...m,text:m.text.slice(0,1200)})),
  uploads:meta(p).map(f=>({fields:f.fields.slice(0,12).map(k=>k.slice(0,50)),rows:f.rows,pairs:f.pairs,count:f.count,incomplete:f.incomplete,duplicates:f.duplicates})),
  selected:p.selected.slice(-20).map(x=>[x.kind,x.id]),tools:tools||undefined}
 const response=await fetch('/api/advise',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input),signal:AbortSignal.timeout(90000)})
 const result=await response.json().catch(()=>{throw Error('The planner returned an unreadable response.')})
 if(!response.ok)throw Error(result.error||'Shorten this brief or try again.')
 return result
}
async function research(p,datasets,model,version){
 const id=crypto.randomUUID().replaceAll('-','')
 const sum=key=>p.uploads.reduce((n,f)=>n+f[key],0)
 const text=JSON.stringify({task:(p.plan.objective||datasets[0]||'Plan experiment').slice(0,360),datasets,model,rows:sum('rows'),pairs:sum('pairs'),budget:p.plan.budget})
 info('Calling Train CLI…')
 let job=await request('submit',{id,text,kind:'research'})
 while(version===epoch&&['queued','running'].includes(job.state)){
  info(job.state==='queued'?'Waiting for the CLI · '+job.position:job.stage+'…')
  await new Promise(resolve=>setTimeout(resolve,2000))
  if(version!==epoch)return
  job=await request('status',{id})
 }
 if(version!==epoch)return
 if(job.state!=='ready')throw Error(job.stage)
 p.history.push({...job.result,at:new Date().toISOString()})
 render();save()
 return job.result
}
async function talk(text,manual=false){
 if(!text.trim()||busy)return
 const p=project,version=epoch
 lock(true)
 if(!manual){
  const last=p.messages.at(-1)
  if(last?.role!=='user'||last.text!==text){
   p.messages.push({role:'user',text})
   delete p.retryEdits
  }
  $('follow').value=''
  if(!p.plan.objective)p.plan.objective=text.slice(0,700)
  render();save()
 }
 const update=async tools=>{
  const before={...p.plan}
  info(tools?'Reviewing the evidence…':'Planning the experiment…')
  const a=await advise(p,tools)
  if(version!==epoch)return
  for(const [k,v] of Object.entries(a.changes)){
   if(!p.retryEdits?.[k]&&before[k]===p.plan[k]&&document.activeElement?.dataset.field!==k)p.plan[k]=v
  }
  render();save()
  return a
 }
 let draft
 try{
  const a=manual?{datasets:[text],model:''}:await update()
  if(version!==epoch)return
  if(!manual){
   delete p.starter
   draft={role:'assistant',text:a.reply}
   p.messages.push(draft);render();save()
  }
  const skip=!manual&&(p.allowSearch===false||/\b(no (?:further |more |public )?search(?:es)?|do not search|don't search|only my data)\b/i.test(text))
  const tools=await research(p,skip?[]:a.datasets,skip?'':a.model,version)
  if(version!==epoch)return
  if(!manual&&tools.searches.length){
   const b=await update(tools)
   if(version!==epoch)return
   draft.text=b.reply
  }
  info('')
 }catch(e){
  if(version!==epoch)return
  const reason=e.name==='TimeoutError'?'The planner timed out.':e instanceof TypeError?'Connection interrupted.':e.message
  if(!manual&&!draft)recovery(p,reason)
  else info(reason)
 }finally{
  if(version===epoch){
   if(draft)delete p.retryEdits
   lock(false);render();save()
  }
 }
}
async function add(files){
 if(!files.length||busy&&project)return
 const p=project,version=epoch
 try{
  const loaded=[...(p?.uploads||[])]
  if(loaded.length+files.length>5)throw Error('Use up to five files per plan.')
  for(const file of files){
   const f=await inspect(file)
   if(loaded.some(x=>x.sha256===f.sha256))throw Error('That file is already attached.')
   loaded.push(f)
  }
  if(epoch!==version)return
  if(!project)beginPlan('')
  project.uploads=loaded
  if(!p){
   $('follow').value=$('brief').value.trim()
   project.plan.objective=$('follow').value.slice(0,700)
  }
  page('sources');render();save()
  info('Added locally. Send a message to update the plan.')
 }catch(e){if(epoch===version)project?info(e.message):$('status').textContent=e.message}
}
function download(name,data,type){
 const a=document.createElement('a')
 a.href=URL.createObjectURL(new Blob([data],{type}));a.download=name;a.click()
 setTimeout(()=>URL.revokeObjectURL(a.href),30000)
}
async function handoff(pack){
 const p=project,include=pack&&$('includeFiles').checked
 try{
  const uploads=meta(p).map(x=>({...x,path:include?x.path:null}))
  const spec={schema:'renaissance.train/v1',id:p.id,modified:new Date(p.modified).toISOString(),
   plan:p.plan,localStarter:!!p.starter,allowPublicSearch:p.allowSearch!==false,selected:p.selected,uploads,messages:p.messages,tools:p.history,execution:'proposal only'}
  const json=JSON.stringify(spec,null,2)
  if(!pack)return download('experiment.json',json,'application/json')
  const files={'experiment.json':strToU8(json)}
  if(include)for(const [i,f] of p.uploads.entries())files[uploads[i].path]=new Uint8Array(await f.file.arrayBuffer())
  for(const [name,url] of [['SKILL.md','continue.md'],['README.txt','handoff.txt']]){
   const r=await fetch(url)
   if(!r.ok)throw Error('Could not load handoff instructions.')
   files[name]=strToU8(await r.text())
  }
  download('renaissance-'+p.id.slice(0,8)+'.zip',zipSync(files,{level:1}),'application/zip')
 }catch(e){info(e.message)}
}
export function setupPlanner(){
 for(const [key,title] of Object.entries(labels)){
  const label=node($('fieldsPlan'),'label',title)
  const field=node(label,'textarea','')
  field.rows=key==='question'?2:3;field.maxLength=700;field.dataset.field=key
  field.placeholder='Add details or ask the agent…'
 }
 for(const field of document.querySelectorAll('[data-field]')){
  field.oninput=()=>{
   if(!field.validity.valid)return
   if(project.messages.at(-1)?.role==='user')(project.retryEdits??={})[field.dataset.field]=true
   project.plan[field.dataset.field]=field.type==='number'?(field.value===''?null:Number(field.value)):field.value
   save()
  }
 }
 for(const b of document.querySelectorAll('[data-page]'))b.onclick=()=>page(b.dataset.page)
 for(const b of document.querySelectorAll('.attach'))b.onclick=()=>$('localData').click()
 $('localData').onchange=e=>{add([...e.target.files]);e.target.value=''}
 for(const el of [$('dropPlan'),$('designer')]){
  el.ondragover=e=>e.preventDefault()
  el.ondrop=e=>{e.preventDefault();add([...e.dataTransfer.files])}
 }
 $('searchOpt').onchange=()=>{project.allowSearch=$('searchOpt').checked;save()}
 $('lookup').onsubmit=e=>{
  e.preventDefault()
  const t=$('term').value.trim()
  if(!/^[\p{L}\p{N}][\p{L}\p{N} ._+\/-]{0,59}$/u.test(t))return info('Enter a short public dataset name or keyword.')
  talk(t,true)
 }
 $('askPlan').onsubmit=e=>{e.preventDefault();talk($('follow').value.trim())}
 $('follow').onkeydown=e=>{
  if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();$('askPlan').requestSubmit()}
 }
 $('leavePlan').onclick=()=>$('back').click()
 $('deletePlan').onclick=async()=>{
  if(!confirm('Delete this plan and its local files from this browser?'))return
  const id=project.id
  $('new').click();await store('delete',id);recent()
 }
 $('jsonPlan').onclick=()=>handoff(false)
 $('packPlan').onclick=()=>handoff(true)
 window.addEventListener('leave-planner',closePlan)
 recent().then(async()=>{
  if(location.hash.startsWith('#plan=')){
   const saved=await store('get',location.hash.slice(6))
   if(saved&&location.hash==='#plan='+saved.id)show(saved)
  }
 }).catch(()=>{})
}
