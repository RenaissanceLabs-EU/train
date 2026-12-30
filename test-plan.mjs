import assert from 'node:assert/strict'
import {inspect} from './docs/sources.mjs'
import {advise} from './advisor.mjs'
import {queue} from './mini.mjs'
const csv=await inspect(new File(['text,label\r\n"one, two",a\r\n"three\nfour",b\n"one, two",a'], 'demo.csv'))
assert.equal(csv.rows,2)
assert.equal(csv.duplicates,1)
assert.equal(csv.count,3)
const json=await inspect(new File(['{"prompt":"a","chosen":"b","rejected":"c"}\n{"prompt":"test","chosen":"a","rejected":"b","split":"test"}'],'x.jsonl'))
assert.equal(json.pairs,1)
await assert.rejects(inspect(new File(['x,x\n1,2'],'test.csv')))
await assert.rejects(inspect(new File(['x,z\n1,"2'],'test.csv')))
const map=new Map(),storage={get:k=>structuredClone(map.get(k)),put:(k,v)=>map.set(k,structuredClone(v)),delete:k=>map.delete(k)}
queue(storage,'ping',{})
const data={kind:'research',owner:'me',id:'1',ip:'ip',text:'{"task":"summarize"}'}
assert.equal(queue(storage,'submit',data).state,'queued')
assert.equal(queue(storage,'claim',{}).kind,'research')
assert.equal(storage.get('usage').jobs,0)
assert.equal(storage.get('usage').research,1)
const origin='https://train.example'
const env={LIMITS:{get:()=>({allow:()=>true}),idFromName:t=>t},AI:{run:async()=>({response:JSON.stringify({reply:'Try this',changes:{method:'baseline',budget:0,cmd:'no'},datasets:['swedish','bad?token','safe'],model:'-flag'})})}}
const request=new Request(origin+'/api/advise',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json','Content-Length':'30'},body:JSON.stringify({messages:['hi']})})
const a=await (await advise(request,env)).json()
assert.deepEqual(a.changes,{method:'baseline',budget:0})
assert.deepEqual(a.datasets,['swedish','safe'])
assert.equal(a.model,'')
console.log('Upload, CLI quota and planner response checks passed.')
const ask=async run=>{
 env.AI.run=run
 const req=new Request(origin+'/api/advise',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json','Content-Length':'130'},body:JSON.stringify({messages:[{role:'user',text:'I want a small models that helps rewrite Swedish government language in Klartext'}]})})
 return advise(req,env)
}
let calls=0
const retry=await ask(async()=>{
 if(!calls++)return {response:'{"reply":'}
 return {output:[{type:'message',content:[{text:'{"reply":"Ready",'}, {text:'"changes":{"method":"baseline"}}'}]}]}
})
assert.equal(calls,2)
assert.equal((await retry.json()).changes.method,'baseline')
assert.equal((await ask(async()=>({response:{reply:'Ready'}}))).status,200)
assert.equal((await ask(async()=>({response:'broken'}))).status,502)
assert.equal((await ask(async()=>{throw Error('offline')})).status,503)
console.log('Recovery, split responses and provider errors passed.')
