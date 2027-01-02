// Non-billable batch-local character TF-IDF. Fit a vocabulary and IDF to
// the actual incoming batch, without canned scores or a remote model.
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'

function vectorize(input) {
  const df=new Map()
  const rows=input.map(text=>{
    const tokens=[...text.normalize('NFKC').toLowerCase()]
    const tf=new Map()
    for(let i=0;i<tokens.length;i++) {
      const terms=[tokens[i]]
      if(i) terms.push(tokens[i-1]+tokens[i])
      for(const term of terms) tf.set(term,(tf.get(term) ?? 0)+1)
    }
    for(const term of tf.keys()) df.set(term,(df.get(term) ?? 0)+1)
    return tf
  })
  assert.ok(df.size>0 && df.size<=4096)
  return rows.map((tf,index)=>({index,embedding:[...df].map(([term,n])=>
    (tf.get(term) ?? 0)*(Math.log((rows.length+1)/(n+1))+1))}))
}

export async function vectorStation(t) {
  const model='local-char-tfidf'
  const runs=[]
  for(const key of ['CONSORS_EMBEDDING_MODEL','CONSORS_EMBEDDING_BASE_URL','CONSORS_EMBEDDING_KEY'])
    assert.ok(!process.env[key])
  const server=createServer({requestTimeout:6000,headersTimeout:5000}, async(req,res)=>{
    const fail=()=>res.writeHead(400).end()
    if (req.method!=='POST' || req.url!=='/v1/embeddings' || req.headers.authorization) return fail()
    try {
      let body=''
      req.setEncoding('utf8')
      for await (const part of req) {
        body+=part
        if(body.length>40000) return fail()
      }
      const request=JSON.parse(body)
      const {input}=request
      if (request.model!==model || !Array.isArray(input) || input.length<2 || input.length>25 ||
          !input.every(s=>typeof s==='string' && s.length<=360 && s.trim())) return fail()
      const data=vectorize(input)
      runs.push({input,data})
      res.writeHead(200,{'content-type':'application/json'}).end(JSON.stringify({data,model}))
    } catch { return fail() }
  })
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const base='http://127.0.0.1:'+server.address().port+'/v1'
  const url=base+'/embeddings'
  const config={CONSORS_EMBEDDING_MODEL:model,CONSORS_EMBEDDING_BASE_URL:base}
  Object.assign(process.env,config)
  t.after(async()=>{
    for(const key of Object.keys(config)) delete process.env[key]
    await new Promise(resolve=>{server.close(resolve);server.closeAllConnections()})
  })
  const text='退货前必须核对签收日期。'
  let preview
  function approve(lines) {
    const [header,...payload]=lines
    if(header!=='林夏 · '+model+' · '+url || payload.length!==3 || !payload[0].includes('退货') ||
        !payload.includes(text) || !payload.includes('退款需要核对签收日期。')) return false
    preview=payload
    return true
  }
  function receipt(op,record,company,row) {
    const run=runs[0]
    if(runs.length!==1 || !run.input[0]?.includes('退货') || run.input.length!==3 ||
        !run.input.includes(text) || !run.input.includes('退款需要核对签收日期。') ||
        preview && JSON.stringify(run.input)!==JSON.stringify(preview)) return false
    const [query,...docs]=run.data.map(x=>x.embedding)
    const cos=doc=>doc.reduce((sum,v,i)=>sum+v*query[i],0)/(Math.hypot(...doc)*Math.hypot(...query))
    const selected=run.input.indexOf(text)-1
    const scores=docs.map(cos)
    if(selected<0 || !(scores[selected]>scores[1-selected])) return false
    if(op==='38/embed') return row.records===1 && record.startsWith('本机向量排序 · ') &&
      record.includes(text) && record.includes('新款说明')
    if(!row.reused) return false
    if(op==='38/search') return row.verified===true
    const copy=company.m18?.files.filter(f=>f.versions[0]?.title==='售后条款')
    return copy?.length===1 && copy[0].versions.length===1 && copy[0].versions[0].content.text?.includes(text)
  }
  return {url,approve,receipt,query:()=>runs[0]?.input[0]}
}
