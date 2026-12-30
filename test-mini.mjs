import assert from 'node:assert/strict'
import {queue} from './mini.mjs'
let now=Date.now()
const map=new Map(),storage={get:k=>structuredClone(map.get(k)),put:(k,v)=>map.set(k,structuredClone(v)),delete:k=>map.delete(k)}
const call=(op,data={})=>queue(storage,op,data,now)
const task={owner:'a',id:'1',kind:'rl',ip:'ip',text:'Sort requests'}
assert(call('submit',task).error)
call('ping')
assert.equal(call('submit',task).state,'queued')
assert.equal(call('submit',task).state,'queued')
assert(call('status',{...task,owner:'b'}).error)
const job=call('claim')
assert(!call('claim').id)
assert(!call('status',task).lease)
assert(call('finish',{id:'1',ok:true}).error)
call('finish',{...job,ok:true,result:{selected:'inkling-rl'},stage:'Ready'})
assert.equal(call('status',task).result.selected,'inkling-rl')
const query={...task,id:'2',kind:'predict',parent:'1'}
assert(call('submit',{...query,owner:'b'}).error)
assert.equal(call('submit',query).state,'queued')
const p=call('claim')
now+=125000
assert.equal(call('status',query).state,'failed')
assert(call('finish',{...p,ok:true}).error)
now+=86400000
assert.equal(call('sweep'),0)
assert(call('status',task).error)
console.log('Offline, job ownership, duplicate submissions, lease checks, expiry and cleanup passed.')
call('ping')
for(let i=0;i<4;i++){
 const owner='b'+i
 const request={...task,id:'job'+i,owner}
 assert.equal(call('submit',request).state,'queued')
 assert(call('submit',{...request,id:'extra'}).error)
 const claimed=call('claim')
 call('finish',{...claimed,ok:true,stage:'Ready'})
}
assert(call('submit',{...task,id:'limit'}).error)
assert(call('submit',{...task,owner:'user',id:'other',ip:'other'}).state==='queued')
console.log('Public daily per-IP cap and single-job constraints passed.')
map.clear()
call('ping')
const chat={...task,id:'chat',kind:'generate'}
assert.equal(call('submit',chat).state,'queued')
const trained=call('claim')
call('progress',{...trained,stage:'Drafting'})
call('finish',{...trained,stage:'Ready',ok:true,result:{selected:'Inkling'}})
assert.deepEqual(call('status',chat).events,['Drafting'])
for(let i=0;i<4;i++){
 const turn={...query,id:'q'+i,parent:chat.id,text:'message '+i}
 assert(call('submit',{...turn,owner:'stranger'}).error)
 assert.equal(call('submit',turn).state,'queued')
 const claimed=call('claim')
 assert.equal(claimed.history?.length||0,i)
 if(i)assert.equal(claimed.history.at(-1).assistant,'reply '+(i-1))
 call('finish',{...claimed,ok:true,result:{answer:'reply '+i},stage:'Ready'})
}
assert.equal(call('status',chat).turns.length,4)
assert(call('status',{...chat,owner:'stranger'}).error)
assert.equal(call('submit',{...query,id:'q4',parent:chat.id}).state,'queued')
assert.equal(call('claim').history[0].user,'message 1')
console.log('LoRA progress, chat ownership and bounded context passed.')
map.clear()
call('ping')
for(let i=0;i<3;i++){
 const attempt={...chat,id:'failed'+i}
 assert.equal(call('submit',attempt).state,'queued')
 call('finish',{...call('claim'),ok:false,stage:'Too few distinct examples'})
 if(i===1)assert(call('submit',{...chat,owner:'stranger'}).error)
}
assert(call('submit',chat).error)
assert.equal(call('submit',task).state,'queued')
console.log('Single same-owner retry and independent data quota passed.')
map.clear()
call('ping')
const {mini}=await import('./mini.mjs')
const env={LIMITS:{get:()=>({mini:call}),idFromName:name=>name}}
async function post(kind,text){
 const origin='https://train.example'
 const body=JSON.stringify({id:'c'.repeat(32),kind,text})
 return mini(new Request(origin+'/api/mini/submit',{method:'POST',headers:{Origin:origin,Authorization:'Bearer '+'a'.repeat(64),'Content-Type':'application/json','Content-Length':String(body.length)},body}),env)
}
assert.equal((await post('generate','tiny')).status,400)
assert.equal((await post('generate','Write a poem with <|tokens')).status,400)
const res=await post('generate','Write short postcards about cities. Start each postcard with Greetings and describe one local landmark in two sentences.')
assert.equal(res.status,200)
assert.equal((await res.json()).kind,'generate')
console.log('Public chat request validation passed.')
const {routeJob}=await import('./docs/intent.mjs')
const brief='Make RL data for Swedish Klarspråk'
for(const k of ['train','rl','generate','data'])assert.equal(routeJob(k,brief),'preferences')
assert.equal(routeJob('rl','Make RL data for a classifier with two labels'),'rl')
assert.equal(routeJob('rl','Sort mail into spam or inbox'),'rl')
assert.equal(routeJob('predict',brief),'predict')
map.clear()
call('ping')
assert.equal((await (await post('rl',brief)).json()).kind,'preferences')
assert.equal(call('claim').kind,'preferences')
console.log('Klarspråk request reaches preference generation, classification preserved.')
