import {readFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
const {train,predict}=await import('data:text/javascript;base64,'+(await readFile('docs/browser.js')).toString('base64'))
for (const name of ['sample','policy','refund','tickets']){
 const {examples}=JSON.parse(await readFile('docs/'+name+'.json'))
 const held=examples.slice(-4)
 for(const count of [8,9,32]){
  const rows=examples.slice(0,8)
  while(rows.length<count)rows.push({input:'Additional training item '+rows.length,output:rows[0].output})
  const a=await train([...rows,...held])
  const b=await train([...rows,...held.map(r=>({...r,output:{unseen:'private'}}))])
  assert.deepEqual(a.model,b.model)
  assert.equal(a.report.length,4)
  assert.deepEqual(predict(a.model,held[0].input),a.report[0].guess)
  assert(a.model.every(f=>f.classes.every(c=>c.weights.every(Number.isFinite))))
 }
}
console.log('Classifier, variable training sizes and validation isolation passed.')
