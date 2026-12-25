import assert from 'node:assert/strict'
import { test } from 'node:test'
import { randomBytes, createHash } from 'node:crypto'
import { mkdtemp, rm, open, realpath } from 'node:fs/promises'
import { join, resolve, dirname, sep } from 'node:path'
import { tmpdir } from 'node:os'
import { setTimeout as delay } from 'node:timers/promises'
import { createHandler } from '../backend/dist/http/gateway.js'
import { options, services } from '../backend/dist/bootstrap/services.js'
import { modelFile } from '../backend/dist/infrastructure/storage/model-connections.js'
import { ModelConnections } from '../backend/dist/application/model-connections.js'
import { wire } from '../backend/dist/providers/protocols.js'
import { html, run } from './browser-fixture.mjs'
import { load } from './load.mjs'
import { boundedJson } from '../shared/dist/contracts/bytes.js'
import { inventory } from './goals-packet.mjs'
import { startingCompany, savedResult, selectRequests, userInput, key } from './online-requests.mjs'

const {assistantOwner, companyTools} = await load('shared/contracts/company-assistant.ts')
const id = () => randomBytes(24).toString('hex')
const hash = str => createHash('sha256').update(str).digest('hex')
const scope = process.env.CONSORS_LIVE_SCOPE
const report = process.env.CONSORS_LIVE_REPORT && resolve(process.env.CONSORS_LIVE_REPORT)
const connectionFile = process.env.CONSORS_GOALS_CONNECTIONS
const allowed = new Set([...inventory().map(key), ...companyTools.map(t=>t.name)])
const label = name => allowed.has(name) ? name : 'unknown'

async function waitFor(condition, max=12000) {
  const end=Date.now()+max
  while(Date.now()<end) {
    const value=condition()
    if(value) return value
    await delay(45)
  }
  throw Error('页面等待超时')
}

// A new service and browser for each domain. Only the opaque HTTPS model
// connection is shared with the operator. No saved accounts or companies.
async function setup(t, goals) {
  assert.ok(connectionFile && report)
  assert.ok(!process.env.CONSORS_TEST_SELECTIONS)
  const original = process.cwd()
  const calls = Number(process.env.CONSORS_LIVE_BUDGET)
  assert.ok(Number.isSafeInteger(calls) && calls>0 && calls<=1800)
  let connections = modelFile(resolve(connectionFile)).read()
  const parent = await realpath(dirname(report))
  assert.ok(parent !== original && !parent.startsWith(original + sep), '报告必须留在仓库之外。')
  const output = await open(report, 'wx', 0o600)
  t.after(() => output.close())
  const dir = await mkdtemp(join(tmpdir(),'consors-live-'))
  const raw = globalThis.fetch
  let server
  t.after(async()=>{
    try { await server?.close() }
    finally {
      globalThis.fetch=raw
      process.chdir(original)
      await rm(dir,{recursive:true,force:true})
    }
  })
  process.chdir(dir)
  const env = {}
  const opts=options([],env)
  const {settings}=opts
  // Connection editing works on a disposable in-memory registry. Never save
  // new model settings to disk or rebind the model under evaluation.
  const registry=new ModelConnections(settings,{read:()=>connections,save:next=>{connections=next}},true)
  assert.ok(settings.model && !settings.local && new URL(settings.endpoint).protocol==='https:')
  const endpoint=settings.endpoint
  const codec=wire(settings)
  let trace, sent=0
  const live=async(url,init)=>{
    if(String(url)!==endpoint) throw Error('验收环境未授权该外部地址')
    if (++sent > calls) throw Error('本组线上请求已达上限')
    const row=trace
    const res=await raw(url,{...init,redirect:'error'})
    if(row) {
      row.http.push(res.status)
      if(res.ok) {
        try {
          const value=codec.decode(await boundedJson(res.clone(), 1024*1024, init?.signal))
          row.input+=value.usage?.prompt_tokens??0
          row.output+=value.usage?.completion_tokens??0
          const tool=value.choices?.[0]?.message?.tool_calls?.[0]?.function
          if(tool) row.steps.push(label(tool.name==='business_execute'
            ? key(JSON.parse(tool.arguments)) : tool.name))
        } catch { row.incomplete=true }
      }
    }
    return res
  }
  globalThis.fetch=live
  server=await services(opts,env,join(dir,'.consors'))
  const {duty,cloud,harness}=server
  const handle=createHandler(settings,html,live,duty,cloud,harness,undefined,registry.request)
  const c=startingCompany(goals)
  const client=id(), company=c.id
  duty.request({client,company,action:'limit',target:'',calls,usd:null})
  const {origin}=settings
  const host=new URL(origin).host
  const home=await handle(new Request(origin,{headers:{host}}))
  const ui=await run(t,{active:company,companies:[c]},{
    html:await home.text(),client,
    fetch:async(path,init)=>{
      const data=JSON.parse(init.body)
      const ticket=(data.command??data).ticket
      if(trace && ticket?.scope?.owner===assistantOwner) {
        const state=JSON.parse(ticket.source.text)
        const last=state.observations.at(-1)
        if(last?.status==='pending' && !last.tool.startsWith('business_execute/'))
          trace.pending.push(label(last.tool))
        if(last && last.tool.startsWith('business_execute/')) {
          const name=label(last.tool.slice('business_execute/'.length))
          if (last.status==='error') trace.rejected.push(name)
          else if(last.value!==undefined) {
            trace.facts.push(name)
            if(last.status==='pending') trace.pending.push(name)
          }
        }
      }
      return handle(new Request(origin+path,{...init,headers:{...init.headers,host,origin}}))
    },
  })
  ui.w.Date.now=Date.now
  await waitFor(()=>ui.company()?.duty?.ledger?.limits?.['']?.calls===calls)
  const password=id()
  const username='试用'+id().slice(0,7)
  async function ask(request, expected) {
    const {goal,file}=userInput(request,ui.downloads)
    const box='.company-assistant'
    const q=s=>ui.d.querySelector(box+' '+s)
    if(!q('#company-request')) await ui.click('公司助手')
    await waitFor(()=>q('#company-request') && !q('#company-request').disabled)
    const row=trace={...expected,source:'online',goal:hash(goal),started:Date.now(),
      http:[],input:0,output:0,steps:[],facts:[],pending:[],rejected:[],confirmations:0}
    const op=key(row)
    const downloads=ui.downloads.length
    try {
      const auth=[...ui.d.querySelectorAll(box+' details input')]
      for(const field of auth) {
        if(field.parentElement.textContent==='云端账号') field.value=username
        if(field.parentElement.textContent==='云端密码') field.value=password
      }
      const upload=q('input[type=file]')
      Object.defineProperty(upload, 'files', {value:file ? [file] : [], configurable:true})
      await ui.fill('#company-request',goal)
      await ui.click('发送',box+' button')
      const end=Date.now()+250000
      while(Date.now()<end) {
        await delay(55)
        const warn=q('[role=alert]')
        if(warn) {
          row.reason='alert'
          break
        }
        const button=q('section.ca-changes .primary')
        if(button) {
          if(row.confirmations || !row.pending.includes(op) || row.pending.some(k=>k!==op)) {
            q('section.ca-changes .secondary').click()
            row.reason='unapproved'
            break
          }
          row.confirmations++
          button.click()
        }
        const latest=q('.ca-log')?.lastElementChild
        if(!q('#company-request')?.value && latest?.querySelector('.ca-goal')?.textContent===goal) {
          const result=latest.querySelector(':scope > p:last-child')
          row.records=latest.querySelectorAll('.ca-changes p').length
          row.downloads=ui.downloads.slice(downloads).filter(x=>x.blob.size>0).length
          row.response=hash(latest.textContent)
          row.saved=savedResult(op,goal,ui.company())
          if(latest.querySelector('.warn')) row.reason='warning'
          else if(row.incomplete || !row.http.length || !row.http.every(n=>n===200)) row.reason='transport'
          else if(row.steps.at(-1)!=='finish') row.reason='clarification'
          else if(!row.facts.includes(op) || !row.steps.includes(op)) row.reason='not-executed'
          else if(row.pending.some(k=>k!==op)) row.reason='unexpected-write'
          else if(row.saved===false) row.reason='state-mismatch'
          else if(!result?.textContent?.trim() ||
            row.pending.length && !row.records && !latest.querySelector('.link')) row.reason='missing-receipt'
          else row.ok=true
          break
        }
      }
      if(!row.ok && !row.reason) throw Error('等待模型超时')
      return row
    } finally {
      trace=undefined
      row.duration=Date.now()-row.started
      console.info(op,row.ok?'回执已返回':row.reason??'中止',row.steps.join(','),row.duration)
      await output.appendFile(JSON.stringify(row)+'\n')
    }
  }
  return {ask,ui}
}

test('M110 线上公司助手从自然语言到服务回执', {skip: !scope},async t=>{
  const prompts=selectRequests(scope,process.env.CONSORS_LIVE_UNTIL)
  const {ask}=await setup(t,prompts.map(p=>p.goal))
  const results=[]
  for(const {module,action,goal} of prompts) {
    assert.ok(allowed.has(key({module,action})))
    const r=await ask(goal,{module,action})
    results.push(r)
    if(r.http.some(code=>[401,402,403,429].includes(code))) throw Error('请核对线上模型授权与可用额度。')
  }
  assert.deepEqual(results.filter(row=>!row.ok).map(key),[])
})
