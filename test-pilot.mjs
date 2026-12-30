import assert from 'node:assert/strict'
import {ledger,pilot} from './pilot.mjs'
import Stripe from 'stripe'
import {webcrypto} from 'node:crypto'
globalThis.crypto??=webcrypto
const map=new Map(), storage={get:k=>structuredClone(map.get(k)),put:(k,v)=>map.set(k,structuredClone(v))}
let t=Date.now()
const call=(op,data={})=>ledger(storage,op,data,t)
const owner='a'.repeat(64), user={owner}, account=()=>call('account',user)
const env={PILOT_HASHES:owner,RUNNER_KEY:'x'.repeat(64),STRIPE_SECRET_KEY:'sk_test_fixture',STRIPE_WEBHOOK_SECRET:'whsec_fixture',LIMITS:{get:()=>({pilot:call}),idFromName:s=>s}}
const stripe=new Stripe(env.STRIPE_SECRET_KEY)
async function webhook(changes={},bad=false){
 const body=JSON.stringify({type:'checkout.session.completed',livemode:false,data:{object:{mode:'payment',metadata:{product:'train-pilot-v1'},livemode:false,client_reference_id:owner,payment_status:'paid',currency:'eur',amount_total:1000,id:'session',...changes}}})
 const sig=stripe.webhooks.generateTestHeaderString({payload:body,secret:bad?'wrong':env.STRIPE_WEBHOOK_SECRET})
 return pilot(new Request('https://localhost/api/pilot/webhook',{method:'POST',headers:{'stripe-signature':sig,'content-length':String(body.length)},body}),env)
}
assert.equal((await webhook({},true)).status,400)
for(const changes of [{livemode:true},{payment_status:'unpaid'},{amount_total:2},{currency:'usd'}])await webhook(changes)
assert.equal(account().credits,0)
await webhook();await webhook()
assert.equal(account().credits,10)
const train={owner,id:'a',rl:true,limit:3}
assert(call('train',train).error)
call('heartbeat')
call('train',train);call('train',train)
assert.equal(account().credits,5)
assert(call('train',{...train,id:'b'}).error)
let j=call('claim')
assert(call('finish',{...j,lease:'invalid'}).error)
call('plan',{...j,plan:{title:'Ticket routing'}})
call('finish',{...j,success:true,path:'tinker://sample',scores:{sft:{exact:2}},instruction:'internal'})
assert.equal(call('export',{owner,id:'a'}).title,'Ticket routing')
assert(call('export',{owner:'b',id:'a'}).error)
assert(!JSON.stringify(account()).includes('internal'))
assert(!JSON.stringify(account()).includes('tinker://'))
assert(call('predict',{owner:'b',parent:'a',id:'p'}).error)
const predict={owner,parent:'a',id:'p',input:'sample'}
call('predict',predict)
const q=call('claim')
assert.equal(q.path,'tinker://sample')
call('finish',{...q,success:true,answer:'billing'})
assert.equal(account().requests[0].answer,'billing')
assert.equal(account().runs[0].remaining,9)
call('train',{...train,id:'b'})
j=call('claim')
t+=3600001;call('sweep');call('sweep')
assert.equal(account().credits,5)
assert(call('finish',j).error)
call('heartbeat')
call('train',{...train,id:'c'})
call('finish',{...call('claim'),success:false})
assert.equal(account().credits,5)
assert(call('train',{...train,id:'d'}).error)
console.log('Stripe test signatures, idempotency, job leases, quotas, isolation, inference and refunds passed.')
