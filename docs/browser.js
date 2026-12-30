// One-vs-rest kernel logistic classification. Each output category gets a workgroup.
export function features(text){
 const f=new Float32Array(4096)
 function add(s,n){
  let h=2166136261
  for(let i=0;i<s.length;i++)h=Math.imul(h^s.charCodeAt(i),16777619)
  f[1+((h>>>0)%4095)]+=n
 }
 for(const w of text.toLowerCase().normalize('NFKC').match(/[\p{L}\p{N}]+/gu)||[]){
  add('w'+w,1)
  const s=' '+w+' '
  for(let j=0;j<s.length-2;j++)add('g'+s.slice(j,j+3),.45)
 }
 const norm=Math.sqrt(f.reduce((a,b)=>a+b*b,0))||1
 for(let i=1;i<f.length;i++)f[i]/=norm
 f[0]=.16
 return f
}
export function predict(model,text){
 const x=features(text)
 return Object.fromEntries(model.map(({field,classes})=>{
  const scores=classes.map(c=>x.reduce((s,n,i)=>s+n*c.weights[i],0))
  return [field,classes[scores.indexOf(Math.max(...scores))].value]
 }))
}
function cpu(k,y,n,reg){
 const history=new Float32Array(21*y.length)
 const a=new Float32Array(y.length)
 for(let t=0;t<80;t++){
  const old=a.slice()
  for(let i=0;i<a.length;i++){
   let z=0
   for(let j=0;j<n;j++)z+=k[i%n*n+j]*old[i-i%n+j]
   a[i]+=.45*(y[i]-1/(1+Math.exp(-z))-reg*old[i])
  }
  if((t+1)%4===0)history.set(a,(t+1)/4*y.length)
 }
 return history
}
const code=(n,reg)=>`
@group(0) @binding(0) var<storage,read> gram: array<f32>;
@group(0) @binding(1) var<storage,read> labels: array<f32>;
@group(0) @binding(2) var<storage,read_write> result: array<f32>;
var<workgroup> coeff: array<f32,${n}>;
@compute @workgroup_size(${n})
fn main(@builtin(local_invocation_index) i:u32,@builtin(workgroup_id) g:vec3<u32>){
 let idx=g.x*${n}u+i;
 var a=0.0;
 for(var t=0;t<80;t++){
  var z=0.0;
  for(var j=0u;j<${n}u;j++){z+=gram[i*${n}u+j]*coeff[j];}
  workgroupBarrier();
  a+=0.45*(labels[idx]-1.0/(1.0+exp(-z))-${reg}*a);
  if((t+1)%4==0){result[u32((t+1)/4)*arrayLength(&labels)+idx]=a;}
  coeff[i]=a;
  workgroupBarrier();
 }

}`
async function gpu(k,y,n,reg){
 const adapter=await navigator.gpu?.requestAdapter()
 if(!adapter||adapter.info?.isFallbackAdapter||adapter.isFallbackAdapter)throw Error('Use CPU')
 const d=await adapter.requestDevice()
 try{
  const P=GPUBufferUsage
  function buffer(data){
   const b=d.createBuffer({size:data.byteLength,usage:P.STORAGE|P.COPY_DST})
   d.queue.writeBuffer(b,0,data);return b
  }
  const output=d.createBuffer({size:21*y.byteLength,usage:P.STORAGE|P.COPY_SRC})
  const read=d.createBuffer({size:21*y.byteLength,usage:P.MAP_READ|P.COPY_DST})
  const pipeline=await d.createComputePipelineAsync({layout:'auto',compute:{module:d.createShaderModule({code:code(n,reg)}),entryPoint:'main'}})
  const encoder=d.createCommandEncoder(),pass=encoder.beginComputePass()
  pass.setPipeline(pipeline)
  pass.setBindGroup(0,d.createBindGroup({layout:pipeline.getBindGroupLayout(0),entries:[buffer(k),buffer(y),output].map((buffer,binding)=>({binding,resource:{buffer}}))}))
  pass.dispatchWorkgroups(y.length/n);pass.end()
  encoder.copyBufferToBuffer(output,0,read,0,21*y.byteLength)
  d.queue.submit([encoder.finish()])
  await read.mapAsync(GPUMapMode.READ)
  const a=new Float32Array(read.getMappedRange().slice(0))
  if(!a.every(Number.isFinite)||!a.some(Boolean))throw Error('GPU did not finish')
  return a
 }finally{d.destroy()}
}
export async function train(rows){
 const set=rows.slice(0,-4),test=rows.slice(-4),n=set.length
 const x=set.map(row=>features(row.input))
 const k=new Float32Array(x.flatMap(u=>x.map(v=>u.reduce((s,n,i)=>s+n*v[i],0))))
 const fields=Object.keys(set[0].output)
 const labels=fields.flatMap(field=>[...new Set(set.map(r=>r.output[field]))].map(value=>({field,value})))
 const y=new Float32Array(labels.flatMap(({field,value})=>set.map(r=>+(r.output[field]===value))))
 // Compare regularization strengths on four folds of training data only.
 const loss=(coeff,indices,targets,gram,width)=>{
  let sum=0
  for(const i of indices)for(let l=0;l<labels.length;l++){
   let z=0
   for(let j=0;j<width;j++)z+=gram[i*width+j]*coeff[l*width+j]
   sum+=Math.log1p(Math.exp(targets[l][i]?-z:z))
  }
  return sum/(indices.length*labels.length)
 }
 const ids=set.map((_,i)=>i),targets=labels.map(({field,value})=>rows.map(r=>r.output[field]===value))
 const trials=[.025,.15].map(reg=>{
  let score=0
  for(let fold=0;fold<4;fold++){
   const keep=ids.filter(i=>i%4!==fold),held=ids.filter(i=>i%4===fold)
   const gram=ids.flatMap(i=>keep.map(j=>k[i*n+j]))
   const data=keep.flatMap(i=>keep.map(j=>k[i*n+j]))
   const truth=targets.flatMap(t=>keep.map(i=>+t[i]))
   const coeff=cpu(data,truth,keep.length,reg).slice(-truth.length)
   score+=held.length*loss(coeff,held,targets,gram,keep.length)
  }
  return {reg,loss:score/n}
 }).sort((a,b)=>a.loss-b.loss)
 const reg=trials[0].reg
 let history,engine='CPU'
 try{history=await gpu(k,y,n,reg);engine='WebGPU'}catch{history=cpu(k,y,n,reg)}
 const gram=[...k,...test.flatMap(row=>{
  const u=features(row.input)
  return x.map(v=>u.reduce((s,n,i)=>s+n*v[i],0))
 })]
 const curve=Array.from({length:21},(_,i)=>{
  const coeff=history.subarray(i*y.length,(i+1)*y.length)
  return {step:4*i,training:loss(coeff,ids,targets,k,n),validation:loss(coeff,[n,n+1,n+2,n+3],targets,gram,n)}
 })
 const a=history.slice(-y.length)
 const model=fields.map(field=>({field,classes:labels.flatMap((c,i)=>{
  if(c.field!==field)return []
  const weights=new Float32Array(4096)
  x.forEach((v,j)=>v.forEach((val,t)=>weights[t]+=val*a[n*i+j]))
  return [{value:c.value,weights:Array.from(weights)}]
 })}))
 const constant=Object.fromEntries(model.map(({field,classes})=>[field,classes.map(c=>({v:c.value,n:set.filter(r=>r.output[field]===c.value).length})).sort((a,b)=>b.n-a.n)[0].v]))
 const matches=(a,b)=>fields.every(f=>a[f]===b[f])
 const report=test.map(row=>{const guess=predict(model,row.input);return {...row,guess,ok:matches(guess,row.output)}})
 return {engine,curve,trials,model,report,baseline:test.filter(r=>matches(r.output,constant)).length}
}
