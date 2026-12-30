const $=id=>document.getElementById(id)
let token=sessionStorage.getItem('pilot')||'',selected,account,timer,busy=false
const notice=text=>$('noticebox').textContent=text
async function api(action,data={}){
 const response=await fetch('/api/pilot/'+action,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(data)})
 if(!response.headers.get('content-type')?.includes('application/json'))throw Error('Open the pilot on the Train service.')
 const value=await response.json()
 if(!response.ok)throw Error(value.error||'Please retry.')
 return value
}
function draw(){
 const {credits,runs,requests,online}=account
 const pending=[...runs,...requests].some(j=>!['Ready','Failed'].includes(j.status))
 $('balance').textContent=credits+' test credits'+(online?'':' · Runner offline')
 $('buy').disabled=busy||!online
 const cost=$('rl').checked?5:3
 $('start').textContent='Train · '+cost+' credits'
 $('start').disabled=busy||pending||!online||credits<cost
 $('list').replaceChildren()
 for(const j of runs){
  const button=document.createElement('button')
  button.textContent=(j.title||j.brief.slice(0,42))+' · '+j.status
  button.setAttribute('aria-pressed',j.id===selected)
  button.onclick=()=>{selected=j.id;$('input').value='';draw()}
  $('list').append(button)
 }
 const j=runs.find(r=>r.id===selected)
 if(!j)return
 $('name').textContent=j.title||j.brief
 $('stage').textContent=j.status==='Failed'?'Training failed. Your credits were returned.':j.status==='Ready'?
  (j.selected==='rl'?'RL checkpoint':'Fine-tuned checkpoint')+' · '+j.remaining+' tries left'+(j.skipped?' · RL skipped because rewards did not vary.':''):
  j.status+'… You can close this tab and return with your pilot key.'
 $('results').replaceChildren()
 if(j.scores){
  for(const [key,label] of [['base','Base model'],['sft','Fine-tuned'],['rl','After RL']]){
   const score=j.scores[key]
   if(!score)continue
   const bar=document.createElement('meter')
   bar.max=score.n;bar.value=score.exact;bar.setAttribute('aria-label',label)
   $('results').append(label+' · '+score.exact+' / '+score.n,bar)
  }
  $('results').append('Exact matches on four synthetic checks. Verify on fresh examples.')
 }
 $('replay').hidden=$('try').hidden=j.status!=='Ready'
 $('send').disabled=busy||pending||!online||!j.remaining
 const q=requests.findLast(x=>x.parent===selected)
 $('answer').textContent=!q?'':q.status==='Ready'?q.input+'\n\n'+q.answer:q.status==='Failed'?'Prediction failed. Try restored.':'Generating…'
}
async function refresh(){
 clearTimeout(timer)
 try{
  account=await api('account')
  sessionStorage.setItem('pilot',token)
  $('key').value='';$('gate').hidden=true;$('desk').hidden=$('leave').hidden=false
  selected??=account.runs[0]?.id
  draw()
  if(account.credits>0&&location.search==='?pilot=success'){notice('Test credits available.');history.replaceState(null,'','pilot.html')}
 }catch(e){notice(e.message)}
 if(account)timer=setTimeout(refresh,5000)
}
$('login').onsubmit=e=>{e.preventDefault();token=$('key').value.trim();notice('');refresh()}
$('leave').onclick=()=>{sessionStorage.removeItem('pilot');location.replace('pilot.html')}
$('rl').onchange=draw
async function submit(op,data){
 if(busy)return
 busy=true;draw();notice('')
 try{
  const result=await api(op,data)
  if(op==='checkout'){location.assign(result.url);return}
  if(op==='train'){selected=result.id;$('input').value=''}
 }catch(e){notice(e.message)}
 busy=false;await refresh()
}
$('replay').onclick=async()=>{
 try{
  const plan=await api('export',{id:selected})
  if(!plan.examples)throw Error('Project unavailable.')
  const link=document.createElement('a')
  link.href=URL.createObjectURL(new Blob([JSON.stringify(plan,null,2)],{type:'application/json'}))
  link.download='experiment.json';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),30000)
 }catch(e){notice(e.message)}
}
$('buy').onclick=()=>submit('checkout')
$('launch').onsubmit=e=>{e.preventDefault();submit('train',{brief:$('task').value,rl:$('rl').checked,id:crypto.randomUUID()})}
$('try').onsubmit=e=>{e.preventDefault();submit('predict',{parent:selected,input:$('input').value,id:crypto.randomUUID()})}
if(location.search==='?pilot=success')notice('Waiting for Stripe to confirm your test payment…')
if(token)refresh()
