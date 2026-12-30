import {routeJob} from './intent.mjs'
const $=id=>document.getElementById(id)
const random=n=>Array.from(crypto.getRandomValues(new Uint8Array(n)),x=>x.toString(16).padStart(2,'0')).join('')
const names={preferences:'Preference pairs',generate:'Inkling chat',train:'Classifier',rl:'Classifier + RL',data:'Synthetic dataset'}
const keyName='mini-browser-key'
function runs(){
 try{return JSON.parse(localStorage.getItem('mini-runs')||'[]').filter(x=>x.expires>Date.now())}catch{return []}
}
export async function request(op,data={}){
 const headers={'Content-Type':'application/json'}
 if(op!=='health'){
  if(!localStorage.getItem(keyName))localStorage.setItem(keyName,random(32))
  headers.Authorization='Bearer '+localStorage.getItem(keyName)
 }
 const response=await fetch('/api/mini/'+op,{method:'POST',headers,body:JSON.stringify(data),signal:AbortSignal.timeout(18000)})
 if(!response.headers.get('content-type')?.includes('application/json'))throw Error('Use the hosted Train site to run Mac jobs.')
 const result=await response.json()
 if(!response.ok)throw Error(result.error||'Run unavailable. Please try again.')
 return result
}
function recent(){
 const list=$('miniRecent')
 if(!list||!runs().length)return
 list.replaceChildren()
 const title=document.createElement('small');title.textContent='Mac mini · 24h';list.append(title)
 for(const run of runs()){
  const a=document.createElement('a');a.href='#run='+run.id
  a.onclick=e=>{
   e.preventDefault()
   if($('design').disabled)return
   if(!$('result').hidden){$('back').click();if(!$('result').hidden)return}
   openRun(run)
  }
  a.textContent=names[run.kind]+' · '+new Date(run.expires-86400000).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})
  list.append(a)
 }
}
export function setupMini(brief,submit,kind){
 localStorage.setItem('mini-runs',JSON.stringify(runs()))
 recent()
 const initial=runs().find(r=>location.hash==='#run='+r.id)
 if(initial)openRun(initial)
 const update=()=>{
  const quick=kind.value==='quick'
  if(kind.value==='plan'){
   brief.maxLength=1200
   brief.placeholder='I want a small model that rewrites Swedish government letters in plain language…'
   $('meter').textContent=''
   submit.textContent='Plan ↑'
   $('notice').textContent='Public briefs only · AI planning and public search · Files stay local'
   return
  }
  const pairs=routeJob(kind.value,brief.value)==='preferences'
  brief.placeholder=pairs?'Make RL data for Swedish Klarspråk…':kind.value==='generate'?'Write two-sentence postcards with a vivid detail about each place…':'Sort bookstore messages into shipping or returns…'
  brief.maxLength=quick?1800:360
  $('meter').textContent=brief.value.length>300?brief.value.length+' / '+brief.maxLength:''
  submit.textContent=pairs?'Generate pairs ↑':kind.value==='data'?'Generate ↑':quick?'Preview ↑':'Train model ↑'
  $('notice').textContent=pairs?'Preference pairs · Data only · Public or fictional text only':quick?'Public or fictional text only · Cloudflare AI':'Public or fictional text only · Mac mini · Runs expire in 24h'
 }
 kind.onchange=brief.oninput=update
 update()
 request('health').then(({online})=>{
  if(!online&&kind.value!=='plan')$('status').textContent='Mac mini offline. Choose Quick preview to keep working.'
 }).catch(()=>{$('status').textContent='Could not reach the Mac mini. Quick preview is also available.'})
}
export async function startMini(kind,text){
 $('status').textContent=''
 if(text.length>360)throw Error('Shorten the task to 360 characters.')
 if(/^(?:(?:please|can you|i want to|help me) +)*(?:make|generate|create|build|produce) +(?:me +)?(?:(?:a|some|synthetic|training|sample|labeled) +)*data(?: ?set)?[.!? ]*$/i.test(text)){
  $('jobKind').value='data'
  $('brief').oninput()
  $('brief').value=text.replace(/[.!? ]+$/,'')+' for '
  $('status').textContent='What should the examples be about? Add a topic and labels, like “bookstore messages labeled shipping or returns”.'
  requestAnimationFrame(()=>$('brief').focus())
  return
 }
 const id=random(16)
 kind=routeJob(kind,text)
 const job=await request('submit',{id,text,kind})
 const run={id,kind,text,expires:job.expires}
 localStorage.setItem('mini-runs',JSON.stringify([run,...runs()]))
 recent()
 openRun(run)
}

function block(parent,tag,text){
 const node=document.createElement(tag);node.textContent=text;parent.append(node);return node
}
function display(job){
 const r=job.result
 const pairs=job.kind==='preferences'
 const dataset=pairs||job.kind==='data'
 $('stage').textContent=dataset?'Dataset ready':'Your model is ready'
 const chat=job.kind==='generate'
 $('subtitle').textContent=pairs?'I drafted preference pairs for review. Uncheck any pair that changes the meaning or loses a detail. No model was trained.':chat?'Try a message below. I’ll use your saved adapter for each reply.':r.labels.join('  ·  ')
 $('liveMini').hidden=true
 $('modelPane').hidden=dataset
 $('dataRows').open=dataset
 $('barLabel').hidden=chat
 $('learning').open=chat
 $('learning').hidden=true
 for(const id of ['samples','bars','traces','rlStats'])$(id).replaceChildren()
 $('waiting').hidden=true
 $('metricsMini').hidden=false
 const excluded=new Set()
 const download=$('downloadData')
 download.disabled=false
 download.textContent='Download JSONL ↓'
 download.onclick=()=>{
  const url=URL.createObjectURL(new Blob([r.examples.filter(x=>!excluded.has(x)).map(x=>JSON.stringify(x)).join('\n')+'\n'],{type:'application/x-ndjson'}))
  const a=document.createElement('a');a.href=url;a.download='synthetic-'+job.id.slice(0,6)+'.jsonl';a.click()
  setTimeout(()=>URL.revokeObjectURL(url),20000)
 }
 $('totals').textContent=r.counts.train+' training · '+r.counts.validation+' validation'+(chat||pairs?'':' · '+r.counts.test+' test')
 $('summary').textContent=r.examples.length+' synthetic examples · '+Math.round(r.elapsed_seconds)+'s'
 for(const row of r.examples){
  const cell=block($('samples'),'div','')
  if(pairs){
   const label=block(cell,'label','')
   const check=block(label,'input','')
   check.type='checkbox'
   check.checked=true
   block(label,'span','Include in download · '+row.split)
   check.onchange=()=>{
    if(check.checked)excluded.delete(row)
    else excluded.add(row)
    const n=r.examples.length-excluded.size
    download.disabled=!n
    download.textContent='Download '+n+' pairs ↓'
   }
   block(cell,'small','Prompt')
   block(cell,'p',row.prompt)
   block(cell,'strong','Preferred')
   block(cell,'p',row.chosen)
   block(cell,'strong','Rejected')
   block(cell,'p',row.rejected)
   continue
  }
  block(cell,'small',row.split+(chat?'':' · '+row.output.label));block(cell,'p',row.input);if(chat)block(cell,'p',row.output)
 }
 if(dataset){
  $('dataRows').open=true
  $('modelPane').hidden=true
  $('stage').textContent='Your dataset is ready'
  return
 }
 const name=s=>s==='naive-bayes'?'Naive Bayes':s==='inkling-base'?'Inkling base':s==='inkling-rl'?'Inkling + RL':'Inkling · rank '+s.split('-').at(-1)
 if(chat){
  const stats=r.lora,loss=stats.validation_loss
  $('selected').textContent=r.selected
  $('gradeLabel').textContent='VALIDATION LOSS'
  $('grade').textContent=loss[stats.best_epoch].toFixed(3)
  $('rlStats').textContent='Rank '+stats.rank+' · Epoch '+stats.best_epoch+' of 3 · Base loss '+loss[0].toFixed(3)
  trace('Validation loss',loss,'#ffc07c')
  trace('Training loss',stats.training_loss,'#8de1cb')
  return
 }
 $('gradeLabel').textContent='SYNTHETIC TEST'
 $('selected').textContent=name(r.selected)
 $('grade').textContent=r.test.correct+' / '+r.test.n
 for(const [key,c] of Object.entries(r.candidates)){
  const line=block($('bars'),'div','')
  block(line,'span',name(key)+(key===r.selected?' ✓':''))
  const bar=block(line,'meter','')
  bar.max=c.validation.n;bar.value=c.validation.correct;bar.setAttribute('aria-label',name(key))
  block(line,'span',c.validation.correct+' / '+c.validation.n)
 }
 function trace(label,points,color){
  $('learning').hidden=false
  const chart=block($('traces'),'div','')
  block(chart,'small',label+' · '+points[0].toFixed(3)+' → '+points.at(-1).toFixed(3))
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg')
  const path=document.createElementNS(svg.namespaceURI,'polyline')
  const peak=Math.max(0.001,...points)
  svg.setAttribute('viewBox','0 0 300 84')
  svg.setAttribute('aria-label',label+' over '+points.length+' measurements')
  svg.setAttribute('role','img')
  path.setAttribute('points',points.map((y,i)=>(3+294*i/(points.length-1))+','+(80-76*y/peak)).join(' '))
  path.setAttribute('fill','none')
  path.setAttribute('stroke-width','2')
  path.setAttribute('stroke',color)
  svg.append(path);chart.append(svg)
 }
 for(const [key,c] of Object.entries(r.candidates))if(c.training_loss)trace(name(key)+' loss',c.training_loss,'#8de1cb')
 if(r.rl)trace('Mean reward',r.rl.rewards,'#ffc07c')
 $('rlStats').textContent=r.rl?r.rl.samples+' sampled labels · '+r.rl.updates+' reward updates':''
 if(r.skipped)$('rlStats').textContent+=' '+r.skipped
}
let generation=0
export function closeMini(){
 generation++
 $('runMini').hidden=true
 if(location.hash.startsWith('#run='))history.replaceState(null,'',location.pathname)
}
function openRun(run){
 window.dispatchEvent(new Event("leave-planner"))
 const token=++generation
 const current=()=>token===generation
 const chat=run.kind==='generate'
 history.replaceState(null,'','#run='+run.id)
 $('side').classList.remove('open')
 $('menu').setAttribute('aria-expanded','false')
 $('home').hidden=$('result').hidden=$('metricsMini').hidden=$('queryMini').hidden=true
 $('runMini').hidden=$('liveMini').hidden=false
 $('promptMini').textContent=run.text||names[run.kind]
 $('kindMini').textContent=names[run.kind]
 $('logMini').open=true
 $('retryMini').hidden=true
 $('orbit').hidden=false
 $('stage').textContent=$('liveTitle').textContent='Opening experiment…'
 $('waiting').hidden=false
 for(const id of ['steps','turns','answerMini','subtitle','waiting'])$(id).replaceChildren()
 const message=$('messageMini')
 message.value=''
 $('editMini').onclick=()=>{
  $('jobKind').value=routeJob(run.kind,run.text||'')
  $('brief').value=run.text||''
  $('brief').oninput()
  $('status').textContent=''
  $('back').click()
 }
 window.scrollTo(0,0)
 const scroll=()=>{$('threadScroll').scrollTop=$('threadScroll').scrollHeight}
 function fail(reason,reconnect=false){
  const reroute=routeJob(run.kind,run.text||'')!==run.kind
  $('subtitle').textContent=reroute?'This run tried to classify messages. Generate preferred and rejected replies from the same brief instead.':''
  $('stage').textContent=reroute?'This task needs preference pairs':reason
  $('liveTitle').textContent=reconnect?'Connection interrupted':'Experiment stopped'
  $('orbit').hidden=$('waiting').hidden=true
  $('retryMini').hidden=false
  $('retryMini').textContent=reroute?'Review brief and retry':reconnect?'Reconnect':'Edit and retry'
  $('retryMini').onclick=reconnect?()=>openRun(run):$('editMini').onclick
 }
 function line(text,user=false){
  block($('turns'),'p',text).className=user?'userLine':'replyLine'
  scroll()
 }
 async function refresh(){
  try{
   const j=await request('status',{id:run.id})
   if(!current())return
   $('steps').replaceChildren()
   for(const event of j.events||[])if(event!==j.stage)block($('steps'),'div','✓  '+event)
   if(j.state==='failed'){
    fail(j.stage.startsWith('Could not finish.')?'The previous worker did not record a cause. Edit your task to try again.':j.stage)
    return
   }
   if(j.state==='ready'){
    $('logMini').open=false
    display(j)
    if(!['data','preferences'].includes(j.kind))composer(j)
    return
   }
   $('stage').textContent=$('liveTitle').textContent=j.stage
   $('subtitle').textContent='You can close this tab and reopen the run here for 24 hours.'
   $('waiting').textContent=!j.online?'Waiting for the worker':j.state==='queued'?'Queue position '+j.position:Math.max(0,Math.floor((Date.now()-j.created)/1000))+'s elapsed'
   setTimeout(refresh,3000)
  }catch(e){if(current())fail(e.message,true)}
 }
 function composer(job){
  $('queryMini').hidden=false
  $('chatLabel').textContent=chat?'Chat with your model':'Try your classifier'
  message.placeholder=chat?'Send a message…':'Write a new example…'
  for(const turn of job.turns||[]){line(turn.user,true);line(turn.assistant)}
  const send=$('sendMini')
  function ready(){
   send.disabled=job.attempts>=10
   $('tries').textContent=(10-job.attempts)+' tries left'
  }
  async function watch(id){
   send.disabled=true
   $('answerMini').textContent=chat?'Writing a reply…':'Predicting…'
   scroll()
   try{
    const answer=await request('status',{id})
    if(!current())return
    if(['queued','running'].includes(answer.state)){setTimeout(()=>watch(id),2000);return}
    sessionStorage.removeItem(job.id)
    $('answerMini').textContent=''
    if(answer.state==='ready')line(answer.result.answer||answer.result.label)
    else $('answerMini').textContent=answer.stage
   }catch(e){
    if(!current())return
    $('answerMini').textContent=e.message
    block($('answerMini'),'button','Reconnect').onclick=()=>watch(id)
    return
   }
   ready()
  }
  ready()
  const pending=sessionStorage.getItem(job.id)
  if(job.turns?.some(t=>t.id===pending))sessionStorage.removeItem(job.id)
  else if(pending)watch(pending)
  message.onkeydown=e=>{
   if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();$('queryMini').requestSubmit()}
  }
  $('queryMini').onsubmit=async e=>{
   e.preventDefault()
   const text=message.value.trim()
   if(!text||send.disabled||!current())return
   const id=random(16)
   send.disabled=true
   try{
    await request('submit',{id,parent:job.id,kind:'predict',text})
    sessionStorage.setItem(job.id,id)
    if(!current())return
    job.attempts++
    line(text,true)
    message.value=''
    watch(id)
   }catch(error){if(current()){$('answerMini').textContent=error.message;ready();scroll()}}
  }
 }
 refresh()
}
for(let i=0;i<24;i++)block($('orbit'),'i','').style.setProperty('--n',i)
