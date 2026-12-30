function csv(text){
 const rows=[]
 let row=[],cell='',quoted=false,closed=false
 for(let i=0;i<=text.length;i++){
  const c=text[i]??'\n'
  if(quoted){
   if(c==='"'&&text[i+1]==='"'){cell+='"';i++}
   else if(c==='"'){quoted=false;closed=true}
   else cell+=c
  }else if(c===','||c==='\n'||c==='\r'){
   row.push(cell);cell='';closed=false
   if(c!==','){
    if(row.some(x=>x.trim()))rows.push(row)
    row=[]
    if(c==='\r'&&text[i+1]==='\n')i++
   }
  }else if(c==='"'&&!cell&&!closed)quoted=true
  else if(closed||c==='"')throw Error('Check CSV quoting.')
  else cell+=c
  if(row.length>100||rows.length>20001)throw Error('Use up to 100 columns and 20,000 rows.')
 }
 if(quoted)throw Error('Unclosed quote in CSV.')
 const keys=rows.shift()?.map(s=>s.trim())
 if(!keys?.length||keys.some(k=>!k)||new Set(keys).size!==keys.length)throw Error('CSV needs unique column headers.')
 return rows.map((r,i)=>{
  if(r.length!==keys.length)throw Error('Check the number of fields in CSV record '+(i+2)+'.')
  return Object.fromEntries(keys.map((k,j)=>[k,r[j]]))
 })
}
export async function inspect(file){
 if(!/\.(csv|jsonl|json)$/i.test(file.name)||file.size>2*1024*1024)throw Error('Use CSV, JSONL or a JSON array up to 2 MB.')
 const bytes=await file.arrayBuffer()
 const text=new TextDecoder('utf-8',{fatal:true}).decode(bytes)
 let rows
 try{
  rows=/\.csv$/i.test(file.name)?csv(text):/\.jsonl$/i.test(file.name)?text.split(/\r?\n/).filter(s=>s.trim()).map(s=>JSON.parse(s)):JSON.parse(text)
 }catch(e){if(e instanceof SyntaxError)throw Error('Check JSON format. JSONL needs one object per line.');throw e}
 if(!Array.isArray(rows)||!rows.length||rows.length>20000||rows.some(r=>!r||typeof r!=='object'||Array.isArray(r)))throw Error('Use 1–20,000 records, each with named fields.')
 const fields=[...new Set(rows.flatMap(r=>Object.keys(r)))]
 if(!fields.length||fields.length>100||fields.some(k=>!k.trim()||k.length>100))throw Error('Use up to 100 short, named fields.')
 const unique=new Set(),counts={pairs:0,rows:0,incomplete:0,duplicates:0}
 for(const row of rows){
  const key=JSON.stringify(Object.entries(row).sort(([a],[b])=>a.localeCompare(b)))
  if(unique.has(key)){counts.duplicates++;continue}
  unique.add(key)
  const has=k=>Object.hasOwn(row,k)&&row[k]!=null&&String(row[k]).trim()
  if(!fields.every(has))counts.incomplete++
  if(['validation','test','eval','dev'].includes(String(row.split).toLowerCase()))continue
  if(['prompt','chosen','rejected'].every(has)&&row.chosen!==row.rejected)counts.pairs++
  else if(has('input')&&has('output')||has('text')&&has('label')||has('prompt')&&has('completion'))counts.rows++
 }
 const sha256=[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(x=>x.toString(16).padStart(2,'0')).join('')
 return {name:file.name,sha256,fields,count:rows.length,...counts,preview:rows.slice(0,3).map(r=>JSON.stringify(r).slice(0,360)),file}
}
