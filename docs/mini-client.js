const $=id=>document.getElementById(id)
const random=n=>Array.from(crypto.getRandomValues(new Uint8Array(n)),x=>x.toString(16).padStart(2,'0')).join('')
const names={train:'Classifier',rl:'Classifier + RL',data:'Synthetic dataset'}
const keyName='mini-browser-key'
function runs(){
 try{return JSON.parse(localStorage.getItem('mini-runs')||'[]').filter(x=>x.expires>Date.now())}catch{return []}
}
async function request(op,data={}){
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
  const a=document.createElement('a');a.href='run.html?id='+run.id
  a.textContent=names[run.kind]+' · '+new Date(run.expires-86400000).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})
  list.append(a)
 }
}
export function setupMini(brief,submit,kind){
 recent()
 const update=()=>{
  const quick=kind.value==='quick'
  brief.maxLength=quick?1800:360
  $('meter').textContent=brief.value.length>300?brief.value.length+' / '+brief.maxLength:''
  submit.textContent=kind.value==='data'?'Generate ↑':quick?'Preview ↑':'Train model ↑'
  $('notice').textContent=quick?'Public or fictional text only · Cloudflare AI':'Public or fictional text only · Mac mini · Runs expire in 24h'
 }
 kind.onchange=brief.oninput=update
 update()
 request('health').then(({online})=>{
  if(!online)$('status').textContent='Mac mini offline. Choose Quick preview to keep working.'
 }).catch(()=>{kind.value='quick';update()})
}
export async function startMini(kind,text){
 if(text.length>360)throw Error('Shorten the task to 360 characters.')
 const id=random(16)
 const job=await request('submit',{id,text,kind})
 localStorage.setItem('mini-runs',JSON.stringify([{id,kind,expires:job.expires},...runs()]))
 location.assign('run.html?id='+id)
}

function block(parent,tag,text){
 const node=document.createElement(tag);node.textContent=text;parent.append(node);return node
}
function display(job){
 const r=job.result
 $('stage').textContent=job.kind==='data'?'Dataset ready':'Your model is ready'
 $('subtitle').textContent=r.labels.join('  ·  ')
 $('waiting').hidden=true
 $('metricsMini').hidden=false
 $('downloadData').onclick=()=>{
  const url=URL.createObjectURL(new Blob([r.examples.map(x=>JSON.stringify(x)).join('\n')+'\n'],{type:'application/x-ndjson'}))
  const a=document.createElement('a');a.href=url;a.download='synthetic-'+job.id.slice(0,6)+'.jsonl';a.click()
  setTimeout(()=>URL.revokeObjectURL(url),20000)
 }
 $('totals').textContent=r.counts.train+' training · '+r.counts.validation+' validation · '+r.counts.test+' test'
 $('summary').textContent=r.examples.length+' synthetic examples · '+Math.round(r.elapsed_seconds)+'s'
 for(const row of r.examples){
  const cell=block($('samples'),'div','')
  block(cell,'small',row.split+' · '+row.output.label);block(cell,'p',row.input)
 }
 if(job.kind==='data'){
  $('dataRows').open=true
  $('modelPane').hidden=true
  $('stage').textContent='Your dataset is ready'
  return
 }
 const name=s=>s==='naive-bayes'?'Naive Bayes':s==='inkling-base'?'Inkling base':s==='inkling-rl'?'Inkling + RL':'Inkling · rank '+s.split('-').at(-1)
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
 const tries=()=>{ $('tries').textContent=(10-job.attempts)+' tries left';$('sendMini').disabled=job.attempts>=10 }
 tries()
 async function watch(id){
  $('sendMini').disabled=true
  $('answerMini').textContent='Generating a prediction…'
  try{
   const next=await request('status',{id})
   if(['queued','running'].includes(next.state)){setTimeout(()=>watch(id),2500);return}
   $('answerMini').textContent=next.state==='ready'?next.result.label:next.stage
   sessionStorage.removeItem(job.id)
  }catch(error){$('answerMini').textContent=error.message}
  tries()
 }
 const previous=sessionStorage.getItem(job.id)
 if(previous)watch(previous)
 $('queryMini').onsubmit=async e=>{
  e.preventDefault()
  if($('sendMini').disabled)return
  $('sendMini').disabled=true
  const id=random(16)
  try{
   await request('submit',{id,parent:job.id,kind:'predict',text:$('messageMini').value})
   job.attempts++
   sessionStorage.setItem(job.id,id)
   watch(id)
  }catch(error){$('answerMini').textContent=error.message;tries()}
 }
}
if($('runMini')){
 recent()
 const id=new URLSearchParams(location.search).get('id')
 async function refresh(){
  try{
   const j=await request('status',{id})
   $('kindMini').textContent=names[j.kind]
   $('stage').textContent=j.stage
   $('subtitle').textContent=j.state==='queued'?'Queue position '+j.position:''
   if(j.state==='ready'){display(j);return}
   if(j.state==='failed'){$('waiting').hidden=true;return}
   $('waiting').textContent=j.online?'You can leave this tab and reopen the run here for 24 hours.':'Worker disconnected. Waiting for it to return.'
   setTimeout(refresh,3500)
  }catch(e){$('stage').textContent=e.message;$('waiting').hidden=true}
 }
 refresh()
}
