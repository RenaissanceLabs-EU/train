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
