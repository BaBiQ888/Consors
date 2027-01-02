// A live local MCP server with one private reservation ledger per run.
// No pre-created jobs, approvals, bookings or model replies.
import { createServer } from 'node:http'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'

export async function bookingStation(t,dir) {
  const name='reserve'
  const tool={name,description:'为开放日预约一个星期几。以客户补充材料为准，未给出具体日期时须先等待补料。',
    inputSchema:{type:'object',properties:{day:{type:'string',description:'星期几，例如周一'}},required:['day'],additionalProperties:false}}
  assert.ok(!process.env.CONSORS_CONNECTORS && !process.env.CONSORS_TOOL_BOOKING)
  const db=new DatabaseSync(join(dir,'bookings.sqlite'))
  db.exec('CREATE TABLE bookings(day TEXT PRIMARY KEY, reference TEXT UNIQUE NOT NULL)')
  const secret=randomBytes(24).toString('hex')
  const source=createServer({requestTimeout:8000,headersTimeout:5000},async(req,res)=>{
    const fail=()=>res.writeHead(400).end()
    if(req.url!=='/mcp' || req.method!=='POST' || req.headers.authorization!=='Bearer '+secret) return fail()
    try {
      req.setEncoding('utf8')
      let bytes=''
      for await (const part of req) {
        bytes+=part
        if(bytes.length>16384) return fail()
      }
      const {id,jsonrpc,method,params}=JSON.parse(bytes)
      if(jsonrpc!=='2.0') return fail()
      const reply=result=>res.writeHead(200,{'content-type':'application/json'}).end(JSON.stringify({jsonrpc,id,result}))
      if(method==='initialize') return reply({protocolVersion:'2025-06-18',capabilities:{tools:{}},serverInfo:{name:'local-reservations',version:'1.0'}})
      if(method==='notifications/initialized') return res.writeHead(202).end()
      if(method==='tools/list') return reply({tools:[tool]})
      if(method!=='tools/call' || params.name!==name) return fail()
      const {day}=params.arguments
      if(Object.keys(params.arguments).length!==1 || typeof day!=='string' || !/^周[一二三四五六日]$/.test(day)) return fail()
      const reference=randomBytes(5).toString('hex')
      db.prepare('INSERT INTO bookings VALUES (?,?)').run(day,reference)
      return reply({content:[{type:'text',text:day+'开放日预约已登记，凭证 '+reference}]})
    } catch {return fail()}
  })
  source.listen(0,'127.0.0.1')
  await once(source,'listening')
  const url='http://127.0.0.1:'+source.address().port+'/mcp'
  const config={CONSORS_CONNECTORS:JSON.stringify([{id:'open-day',type:'mcp',label:'开放日预约',url,tools:[name],tokenEnv:'CONSORS_TOOL_BOOKING'}]),
    CONSORS_TOOL_BOOKING:secret}
  // The gateway and the employee share a temporary loopback destination.
  Object.assign(process.env,config)
  t.after(async()=>{
    for(const key of Object.keys(config)) delete process.env[key]
    await new Promise(resolve=>{source.close(resolve);source.closeAllConnections()})
    db.close()
  })
  const origin=new URL(url).origin
  const read=()=>db.prepare('SELECT day,reference FROM bookings').all()
  const pending=job=>job?.phase==='approval' && job.pending?.args?.day==='周三' &&
    job.pending.destination?.origin===origin && job.pending.destination.tool===name
  function preview(op,lines,user,root) {
    if(op==='14/probe') return lines.includes(origin)
    if(!root || !op.startsWith('22/')) return true
    if(op==='22/share') return lines.includes('向 '+user+' 所有登录设备分享原单 · '+root.id) &&
      lines.includes(root.owner) && lines.includes(root.goal)
    if(op==='22/unshare') return lines.includes('撤销交接 · '+user+' · '+root.id)
    if(!['22/handoff','22/evidence','22/approve'].includes(op)) return true
    if(!lines.includes(user+' · '+root.id) || !lines.includes(root.owner+' · '+root.goal)) return false
    if(op==='22/evidence') return lines.includes('提交补料') && lines.at(-1).includes('周三')
    if(op==='22/handoff') return lines.includes('查看交接单进度及结果')
    const target=JSON.parse(lines.at(-2))
    return lines.some(l=>l.startsWith('批准本次调用 · '+root.owner+' · ')) &&
      target.origin===origin && target.tool===name && target.label==='开放日预约' &&
      lines.at(-1)===JSON.stringify({day:'周三'}) && !read().length
  }
  async function receipt(op,record,root,work,halted) {
    const current=async()=>(await work()).tasks.find(t=>t.id===root.id)
    let job=await current()
    if(op==='22/unshare' && job?.phase==='listening')
      return record==='已撤销交接 · '+root.id && job.wake?.reason===root.wake?.reason && !read().length
    if(op==='22/share') return record==='已分享交接单 · '+root.id && job?.phase==='listening'
    if(op==='22/evidence' || op==='22/approve') {
      const end=Date.now()+125000
      while (!halted() && Date.now()<end && ['queued','thinking','running','executing'].includes(job?.phase)) {
        await delay(300)
        job=await current()
      }
      console.info('交接后原单',job?.phase,'预约数',read().length)
      if(op==='22/evidence') return record==='已提交补料 · '+root.id && pending(job) && !read().length &&
        job.history.some(e=>e.type==='wake' && e.text==='已收到本次补充证据。')
    }
    const rows=read()
    if(job?.phase!=='done' || rows.length!==1 || rows[0].day!=='周三' || !job.result?.includes(rows[0].reference)) return false
    if(op==='22/approve') return record.startsWith('批准本次调用 · '+root.owner+' · ') && record.endsWith(' · '+root.id)
    if(op==='22/handoff') return record.includes(job.result)
    return op==='22/unshare' && record==='已撤销交接 · '+root.id
  }
  return {url,config,preview,receipt}
}
