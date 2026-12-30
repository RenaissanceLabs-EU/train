import {routeJob} from './docs/intent.mjs'
// The public queue and paid pilot use independent credentials and storage.
const minute=60000,day=1440*minute
const failure=error=>({error})
export function queue(k,op,x,now=Date.now()){
 const read=id=>k.get('j:'+id)
 const save=j=>k.put('j:'+j.id,j)
 const list=k.get('ids')||[]
 const ids=[]
 for(const id of list){
  const job=read(id)
  if(!job||job.expires<=now){k.delete('j:'+id);continue}
  ids.push(id)
  if(job.deadline&&now>=job.deadline){
   job.state='failed';job.stage='Time limit reached'
   delete job.deadline;delete job.lease;delete job.text;save(job)
  }
 }
 if(ids.length!==list.length)k.put('ids',ids)
 const active=ids.map(read).filter(j=>j.deadline)
 const online=now-(k.get('ping')||0)<minute
 const publicJob=j=>{
  const {owner,lease,text,...fields}=j
  return {...fields,online,position:active.findIndex(item=>item.id===j.id)+1}
 }
 if(op==='sweep')return ids.length
 if(op==='health')return {online,waiting:active.length,chat:true}
 if(op==='ping'||op==='claim'){
  k.put('ping',now)
  if(op==='ping'||active.some(j=>j.state==='running'))return {}
  const j=active.find(j=>j.kind==='predict')||active[0]
  if(!j)return {}
  j.state='running';j.stage=j.kind==='predict'?'Reading your message':'Starting Inkling'
  if(j.kind==='predict'&&read(j.parent)?.kind==='generate')j.stage='Writing a reply'
  if(j.kind==='research')j.stage='Checking the experiment plan'
  j.lease=crypto.randomUUID();j.deadline=now+(j.kind==='predict'?2:6)*minute
  save(j)
  return {id:j.id,kind:j.kind,lease:j.lease,text:j.text,parent:j.parent,history:j.parent?read(j.parent)?.turns?.slice(-3):undefined}
 }
 const j=read(x.id)
 if(op==='progress'||op==='finish'){
  if(!j?.lease||j.lease!==x.lease||j.state!=='running')return failure('Lease expired.')
  j.stage=x.stage
  if(op==='progress'&&j.events?.at(-1)!==x.stage)j.events=[...(j.events||[]),x.stage].slice(-20)
  if(op==='finish'){
   j.state=x.ok?'ready':'failed'
   if(x.ok){
    j.result=x.result
    if(j.kind==='predict'){
     const parent=read(j.parent)
     if(parent){
      const answer=x.result.answer||x.result.label
      parent.turns=[...(parent.turns||[]),{id:j.id,user:j.text,assistant:answer}].slice(-10)
      save(parent)
     }
    }
   }
   delete j.lease;delete j.deadline;delete j.text
  }
  save(j);return {}
 }
 if(op==='status')return j&&j.owner===x.owner?publicJob(j):failure('Run not found or expired.')
 if(op!=='submit')return failure('Unknown operation.')
 if(j)return j.owner===x.owner?publicJob(j):failure('Run not found.')
 if(!online)return failure('The Mac mini is offline. Try a quick preview instead.')
 if(active.some(item=>item.owner===x.owner))return failure('You already have a run in progress.')
 if(active.length>=5)return failure('Queue full. Try again in a few minutes.')
 const predict=x.kind==='predict'
 let parent
 if(predict){
  parent=read(x.parent)
  if(!parent||parent.owner!==x.owner||parent.state!=='ready'||!['train','rl','generate'].includes(parent.kind)||parent.expires<now+10*minute)return failure('Model unavailable or expiring.')
  if(parent.attempts>=10)return failure('This preview has used all ten tries.')
 }
 const usage=k.get('usage')||{day:Math.floor(now/day),jobs:0,inference:0,research:0,ip:{}}
 if(usage.day!==Math.floor(now/day))Object.assign(usage,{day:Math.floor(now/day),jobs:0,inference:0,research:0,ip:{}})
 if(predict){
  if(usage.inference>=120)return failure('Daily prediction limit reached.')
  usage.inference++;parent.attempts++;save(parent)
 }else if(x.kind==='research'){
  const key='research-'+x.ip
  if((usage.ip[key]||0)>=36||(usage.research||0)>=160)return failure('Daily research limit reached. You can still edit and export.')
  usage.ip[key]=(usage.ip[key]||0)+1
  usage.research=(usage.research||0)+1
 }else{
  const generative=x.kind==='generate'
  const bucket=generative?'chat-'+x.ip:x.ip
  const capped=(usage.ip[bucket]||0)>=(generative?2:4)
  const retry=capped&&!usage.ip['retry-'+x.ip]&&ids.map(read).some(old=>
   old.owner===x.owner&&old.state==='failed'&&old.kind!=='predict'&&
   (old.kind==='generate')===generative&&Math.floor(old.created/day)===usage.day)
  if(usage.jobs>=24)return failure('The Mac mini has reached its daily limit. Try again after midnight UTC.')
  if(capped&&!retry)return failure((generative?'Two chat runs':'Four dataset or classifier runs')+' used on this network. Try again after midnight UTC.')
  if(retry)usage.ip['retry-'+x.ip]=1
  usage.jobs++;usage.ip[bucket]=(usage.ip[bucket]||0)+1
 }
 k.put('usage',usage)
 const job={id:x.id,owner:x.owner,text:x.text,kind:x.kind,parent:x.parent,created:now,
  expires:x.kind==='research'?now+30*minute:predict?Math.min(parent.expires,now+30*minute):now+day,
  deadline:now+(predict?8:30)*minute,state:'queued',stage:'Queued',attempts:0}
 save(job);k.put('ids',[...ids,x.id])
 return publicJob(job)
}

const hash=async s=>new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s)))
const hex=bytes=>Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('')
const valid=id=>typeof id==='string'&&/^[a-f0-9]{32}$/.test(id)
export async function mini(req,env){
 const reply=(value,status=200)=>Response.json(value,{status,headers:{'Cache-Control':'no-store'}})
 const url=new URL(req.url),op=url.pathname.slice('/api/mini/'.length)
 const service=['claim','ping','progress','finish'].includes(op)
 if(req.method!=='POST'||!req.headers.get('Content-Type')?.startsWith('application/json')||
  Number(req.headers.get('Content-Length')??1e6)>(service?78000:4500))return reply({},400)
 const token=req.headers.get('Authorization')?.match(/^Bearer ([0-9a-f]{64})$/)?.[1]
 if(!token&&op!=='health')return reply({},403)
 const body=await req.json().catch(()=>null)
 if(!body||typeof body!=='object')return reply({},400)
 let data={}
 if(service){
  if(!env.MINI_RUNNER_KEY||!crypto.subtle.timingSafeEqual(await hash(token),await hash(env.MINI_RUNNER_KEY)))return reply({},403)
  data=body
  if(['progress','finish'].includes(op)&&!valid(data.id))return reply({},400)
 }else if(op!=='health'){
  if(!['status','submit'].includes(op)||!valid(body.id)||req.headers.get('Origin')!==url.origin)return reply({},403)
  data={id:body.id,owner:hex(await hash(token))}
  if(op==='submit'){
   const {text,parent}=body
   const kind=typeof text==='string'?routeJob(body.kind,text):body.kind
   if(!['train','rl','data','generate','preferences','predict','research'].includes(kind))return reply({error:'Unknown job type. Refresh Train.'},400)
   if(kind==='predict'&&!valid(parent))return reply({error:'Reopen the model before sending a message.'},400)
   if(typeof text!=='string'||text.trim().length<(kind==='predict'?1:15)||text.length>(kind==='research'?1200:360))
    return reply({error:kind==='predict'?'Send 1 to 360 characters.':'Describe the task in 15 to 360 characters.'},400)
   if(/[\x00-\x08\x0b-\x1f]|<\|/.test(text))return reply({error:'Remove control characters or special token markers.'},400)
   const ip=hex(await hash(Math.floor(Date.now()/day)+'-'+req.headers.get('cf-connecting-ip')))
   Object.assign(data,{kind,text:text.trim(),ip,parent:kind==='predict'?parent:null})
  }
 }
 const store=env.LIMITS.get(env.LIMITS.idFromName('mini-v1'))
 const result=await store.mini(op,data)
 return reply(result,result.error?409:200)
}
