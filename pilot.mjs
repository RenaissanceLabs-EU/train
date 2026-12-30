import Stripe from 'stripe'

// One serialized SQLite Durable Object for the private pilot. All state changes
// are synchronous inside transactionSync, including debits and queue insertion.
export function ledger(k,op,x,now=Date.now()){
 const {owner,id}=x, wallet='wallet:'+owner
 const w=k.get(wallet)||{credits:0,runs:[],requests:[]}
 const fail=error=>({error})
 const active=k.get('active')||[]
 const job=id=>k.get('job:'+id)
 const save=j=>k.put('job:'+j.id,j)
 const publicJob=({owner,lease,path,instruction,plan,...j})=>j
 if(op==='deposit'){
  const key='receipt:'+x.session
  if(!k.get(key)){
   w.credits+=10;k.put(wallet,w);k.put(key,{owner,time:now})
  }
  return {credits:w.credits}
 }
 if(op==='account'){
  return {credits:w.credits,runs:w.runs.map(i=>publicJob(job(i))),requests:w.requests.slice(-10).map(i=>publicJob(job(i))),online:now-(k.get('heartbeat')||0)<90000}
 }
 if(op==='export'){
  const j=job(id)
  return j?.owner===owner&&j.status==='Ready'&&j.plan?j.plan:fail('No project available.')
 }
 if(op==='train'||op==='predict'){
  const old=job(id)
  if(old)return old.owner===owner?publicJob(old):fail('Unknown request')
  if(active.some(i=>job(i).owner===owner))return fail('Finish your current request first.')
  if(active.length>=12)return fail('The pilot queue is full.')
  if(now-(k.get('heartbeat')||0)>=90000)return fail('Runner offline. No credits spent.')
  const j={id,owner,type:op,status:'Queued',created:now}
  if(op==='train'){
   if(w.runs.length>=x.limit)return fail('Pilot run limit reached.')
   const cost=x.rl?5:3
   if(w.credits<cost)return fail('Add test credits first.')
   w.credits-=cost;w.runs.unshift(id)
   Object.assign(j,{cost,rl:x.rl,brief:x.brief,remaining:10})
  }else{
   if(w.requests.length>=40)return fail('Pilot prediction attempt limit reached.')
   const parent=job(x.parent)
   if(parent?.owner!==owner||parent.type!=='train'||parent.status!=='Ready'||!parent.remaining)return fail('Model unavailable or preview limit reached.')
   parent.remaining--;save(parent);w.requests.push(id)
   Object.assign(j,{parent:x.parent,input:x.input})
  }
  k.put(wallet,w);save(j);k.put('active',[...active,id])
  return publicJob(j)
 }
 function finish(j,success){
  if(!success){
   if(j.type==='train'){
    const key='wallet:'+j.owner,account=k.get(key)
    account.credits+=j.cost;k.put(key,account)
   }else{
    const p=job(j.parent);p.remaining++;save(p)
   }
  }
  j.status=success?'Ready':'Failed'
  delete j.lease;delete j.deadline
  save(j);k.put('active',(k.get('active')||[]).filter(i=>i!==j.id))
 }
 if(op==='sweep'){
  for(const i of active){
   const j=job(i)
   if(now>(j.deadline||j.created+3600000))finish(j,false)
  }
  return {}
 }
 if(op==='heartbeat'||op==='claim'){
  k.put('heartbeat',now)
  if(op==='heartbeat')return {}
  const j=active.map(job).find(j=>j.status==='Queued')
  if(!j)return {}
  j.status=j.type==='train'?'Designing examples':'Generating answer'
  j.lease=crypto.randomUUID();j.deadline=now+(j.type==='train'?3600000:300000);save(j)
  const p=j.parent&&job(j.parent)
  return {id:j.id,lease:j.lease,type:j.type,brief:j.brief,rl:j.rl,input:j.input,path:p?.path,instruction:p?.instruction}
 }
 const j=job(id)
 if(!j||!j.lease||j.lease!==x.lease||now>j.deadline)return fail('Expired lease')
 if(op==='plan'){
  j.plan=x.plan;save(j)
 }else if(op==='progress'){
  j.status=x.stage
  if(x.scores)j.scores=x.scores
  save(j)
 }else if(op==='finish'){
  if(x.success&&j.type==='train'){
   if(!x.path?.startsWith('tinker://')||!x.instruction||!x.scores?.sft)return fail('Missing checkpoint')
   Object.assign(j,{path:x.path,instruction:x.instruction,scores:x.scores,selected:x.selected,title:x.title,skipped:x.skipped})
  }else if(x.success)j.answer=x.answer
  finish(j,x.success)
 }else return fail('Invalid action')
 return {}
}

const json=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}})
async function hash(text){
 return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text))),v=>v.toString(16).padStart(2,'0')).join('')
}
export async function pilot(req,env,design){
 const url=new URL(req.url),op=url.pathname.slice('/api/pilot/'.length)
 const store=env.LIMITS.get(env.LIMITS.idFromName('pilot-v1'))
 const call=(op,data={})=>store.pilot(op,data)
 if(req.method!=='POST'||Number(req.headers.get('content-length')??1e6)>65536)return json({error:'Invalid request'},400)
 const invites=(env.PILOT_HASHES||'').split(',').filter(s=>/^[a-f0-9]{64}$/.test(s))
 const configured=invites.length&&env.RUNNER_KEY?.length>=40&&env.STRIPE_SECRET_KEY?.startsWith('sk_test_')&&env.STRIPE_WEBHOOK_SECRET?.startsWith('whsec_')
 if(!configured)return json({error:'Private pilot is awaiting setup. Free previews are available.'},503)
 const stripe=new Stripe(env.STRIPE_SECRET_KEY,{httpClient:Stripe.createFetchHttpClient()})
 const token=req.headers.get('Authorization')?.replace(/^Bearer /,'')||''
 if(op==='webhook'){
  let event
  try{
   event=await stripe.webhooks.constructEventAsync(await req.text(),req.headers.get('stripe-signature'),env.STRIPE_WEBHOOK_SECRET,undefined,Stripe.createSubtleCryptoProvider())
  }catch{return json({},400)}
  if(event.type==='checkout.session.completed'&&!event.livemode){
   const s=event.data.object,owner=s.client_reference_id
   if(s.livemode===false&&s.mode==='payment'&&s.payment_status==='paid'&&s.amount_total===1000&&s.currency==='eur'&&s.metadata?.product==='train-pilot-v1'&&invites.includes(owner)){
    await call('deposit',{owner,session:s.id})
   }
  }
  return json({received:true})
 }
 const data=await req.json().catch(()=>null)
 if(!data||typeof data!=='object')return json({},400)
 if(['claim','heartbeat','finish','progress'].includes(op)){
  if(!crypto.subtle.timingSafeEqual(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token)),await crypto.subtle.digest('SHA-256',new TextEncoder().encode(env.RUNNER_KEY))))return json({},403)
  const task=await call(op,data)
  if(op==='claim'&&task.type==='train'){
   try{
    const plan=await design(env,task.brief)
    if(!plan.examples)throw Error()
    const saved=await call('plan',{id:task.id,lease:task.lease,plan})
    if(saved.error)return json({})
    task.plan=plan
   }catch{
    await call('finish',{id:task.id,lease:task.lease,success:false})
    return json({})
   }
  }
  return json(task,task.error?409:200)
 }
 const owner=await hash(token)
 if(!invites.includes(owner))return json({error:'Enter your private pilot key.'},403)
 const account=await call('account',{owner})
 if(op==='account')return json(account)
 if(op==='checkout'){
  if(!account.online||account.runs.length>=Number(env.PILOT_MAX_RUNS||3))return json({error:'Pilot unavailable or run limit reached.'},409)
  const session=await stripe.checkout.sessions.create({
   mode:'payment',payment_method_types:['card'],client_reference_id:owner,metadata:{product:'train-pilot-v1'},
   line_items:[{quantity:1,price_data:{currency:'eur',unit_amount:1000,product_data:{name:'Renaissance Train · 10 test credits'}}}],
   success_url:url.origin+'/pilot.html?pilot=success',cancel_url:url.origin+'/pilot.html?pilot=cancel'
  })
  return json({url:session.url})
 }
 if(op==='export'&&typeof data.id==='string')return json(await call('export',{owner,id:data.id}))
 if(!['train','predict'].includes(op)||typeof data.id!=='string'||!/^[-a-f0-9]{36}$/.test(data.id))return json({},400)
 const text=op==='train'?data.brief:data.input
 if(typeof text!=='string'||text.trim().length<(op==='train'?15:1)||text.length>1800)return json({error:'Check the length of your request.'},400)
 const result=await call(op,{id:data.id,owner,rl:data.rl===true,brief:data.brief,input:data.input,parent:data.parent,limit:Number(env.PILOT_MAX_RUNS||3)})
 return json(result,result.error?409:200)
}
