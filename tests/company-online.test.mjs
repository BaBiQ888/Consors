import assert from 'node:assert/strict'
import { test } from 'node:test'
import { isDeepStrictEqual } from 'node:util'
import { randomBytes, createHash } from 'node:crypto'
import { mkdtemp, rm, open, realpath, constants, readdir, readFile } from 'node:fs/promises'
import { join, resolve, dirname, sep } from 'node:path'
import { tmpdir } from 'node:os'
import { setTimeout as delay } from 'node:timers/promises'
import { startAdapters } from '../backend/dist/modules/tools/local-adapters.js'
import { createWorkspace } from '../backend/dist/modules/tools/workspace.js'
import { createHandler } from '../backend/dist/http/gateway.js'
import { options, services } from '../backend/dist/bootstrap/services.js'
import { modelFile } from '../backend/dist/infrastructure/storage/model-connections.js'
import { ModelConnections } from '../backend/dist/application/model-connections.js'
import { quotaWindow } from '../backend/dist/providers/response.js'
import { wire } from '../backend/dist/providers/protocols.js'
import { html, run } from './browser-fixture.mjs'
import { load } from './load.mjs'
import { boundedJson } from '../shared/dist/contracts/bytes.js'
import { bookingStation } from './online-booking.mjs'
import { vectorStation } from './online-vectors.mjs'
import { openSite, siteGoal } from './online-site.mjs'
import { inventory } from './goals-packet.mjs'
import { liveConnections, canDescribeAgain, startingCompany, savedResult, selectRequests, onlineInput, pluginEvidence, dialogueEvidence, savedCount, key } from './online-requests.mjs'

const {assistantOwner, companyTools} = await load('shared/contracts/company-assistant.ts')
const id = () => randomBytes(24).toString('hex')
const hash = str => createHash('sha256').update(str).digest('hex')
const scope = process.env.CONSORS_LIVE_SCOPE
const report = process.env.CONSORS_LIVE_REPORT && resolve(process.env.CONSORS_LIVE_REPORT)
const connectionFile = process.env.CONSORS_GOALS_CONNECTIONS
const allowed = new Set([...inventory().map(key), ...companyTools.map(t=>t.name), 'wait_for_event'])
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

// An operator can describe a failed request again while this isolated
// browser is still open. Never retry a confirmed or ambiguous write. The
// filename is generated only after rejection, and only plain text is read.
async function followUp(row) {
  if (process.env.CONSORS_LIVE_FOLLOWUP!=='1' || !canDescribeAgain(row)) return
  const file='question-'+id().slice(0,16)+'.txt'
  const path=join(dirname(report),file)
  console.info('等待新描述',file)
  const until=Date.now()+90000
  while (Date.now()<until) {
    const h=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK).catch(err=>{
      if (err.code!=='ENOENT') throw err
    })
    if (!h) { await delay(250); continue }
    try {
      const stat=await h.stat()
      assert.ok(stat.isFile() && stat.nlink===1 && !(stat.mode & 0o077) && stat.size<=2400)
      if (process.getuid) assert.equal(stat.uid,process.getuid())
      const buf=Buffer.alloc(2401)
      const {bytesRead}=await h.read(buf)
      assert.equal(bytesRead,stat.size)
      const text=buf.toString('utf8',0,bytesRead).trim()
      if (!text) return
      assert.ok(text.length<=600 && /[一-龥]/.test(text) && !/[{}\x00-\x1f]|business_execute|business_catalog/.test(text))
      return text
    } finally { await h.close() }
  }
}

// A new service and browser for each domain. Only the opaque HTTPS model
// connection is shared with the operator. No saved accounts or companies.
async function setup(t, goals, handoff) {
  assert.ok(connectionFile && report)
  assert.ok(!process.env.CONSORS_TEST_SELECTIONS)
  const original = process.cwd()
  const calls = Number(process.env.CONSORS_LIVE_BUDGET)
  assert.ok(Number.isSafeInteger(calls) && calls>0 && calls<=1800)
  let connections = liveConnections(modelFile(resolve(connectionFile)).read(),
    process.env.CONSORS_LIVE_ALIAS, process.env.CONSORS_LIVE_GEMINI_MODEL)
  const parent = await realpath(dirname(report))
  assert.ok(parent !== original && !parent.startsWith(original + sep), '报告必须留在仓库之外。')
  const output = await open(report, 'wx', 0o600)
  t.after(() => output.close())
  const dir = await mkdtemp(join(tmpdir(),'consors-live-'))
  const raw = globalThis.fetch
  let server, localTools
  const deliveries=join(dir,'deliveries')
  t.after(async()=>{
    try { localTools?.close(); await server?.close() }
    finally {
      globalThis.fetch=raw
      process.chdir(original)
      await rm(dir,{recursive:true,force:true})
    }
  })
  process.chdir(dir)
  // Activate only the project's real loopback adapters. Never inherit external connectors.
  if (scope==='resources:14') {
    assert.ok(!process.env.CONSORS_CONNECTORS?.trim())
    localTools=await startAdapters({port:0,directory:deliveries})
  }
  const booking=handoff && await bookingStation(t,dir)
  const vectors=scope==='resources:38' && await vectorStation(t)
  const env = booking ? {...booking.config} : {}
  const opts=options([],env)
  const {settings}=opts
  // Connection editing works on a disposable in-memory registry. Never save
  // new model settings to disk or rebind the model under evaluation.
  const registry=new ModelConnections(settings,{read:()=>connections,save:next=>{connections=next}},true)
  assert.ok(settings.model && !settings.local && new URL(settings.endpoint).protocol==='https:')
  const endpoint=settings.endpoint
  const codec=wire(settings)
  const interval=Number(process.env.CONSORS_LIVE_INTERVAL_MS || 0)
  assert.ok(Number.isSafeInteger(interval) && interval >= 0 && interval <= 30000)
  let packageHash, desktopDigest
  const desktopBody='本周五完成排期。'
  let trace, sent=0, next=0, halted=false
  const live=async(url,init,attempt=0)=>{
    if ((vectors && String(url)===vectors.url) || (booking && String(url)===booking.url) ||
        localTools && ['checklist','archive','calendar'].some(path=>String(url)===localTools.origin+'/'+path)) {
      assert.equal(new Headers(init?.headers).has('x-goog-api-key'),false)
      return raw(url,{...init,redirect:'error'})
    }
    if(String(url)!==endpoint) throw Error('验收环境未授权该外部地址')
    if (++sent > calls) throw Error('本组线上请求已达上限')
    // Other employees can be working when the assistant is asked to stop a
    // team. Reserve each start time before awaiting and account to the caller.
    const row=trace
    const start=Math.max(next,Date.now())
    next=start+interval
    if (start > Date.now()) await delay(start-Date.now(),undefined,{signal:init?.signal})
    if (halted) throw Error('线上授权或可用额度需重新核对')
    let res
    try {
      res=await raw(url,{...init,redirect:'error'})
    } catch (err) {
      if (row && init?.signal?.aborted) row.cancelled=(row.cancelled ?? 0)+1
      else if (row) row.issue=err.cause?.code === 'UND_ERR_CONNECT_TIMEOUT' ? 'connect-timeout' : 'connection'
      throw err
    }
    if ([401,402,403,429].includes(res.status)) halted=true
    if(row) {
      if(!res.ok) {
        const error = (await boundedJson(res.clone(), 8192, init?.signal).catch(() => null))?.error
        const details = Array.isArray(error?.details) ? error.details : []
        const text = typeof error?.message === 'string' ? error.message : ''
        const delayHint = details.find(x=>typeof x?.retryDelay==='string')?.retryDelay
        if (/^\d{1,6}s$/.test(delayHint)) row.retrySeconds = parseInt(delayHint, 10)
        const category = (res.status === 429 && quotaWindow(error)) ||
          (/location is not supported/i.test(text) ? 'region'
          : /API key not valid|invalid API key/i.test(text) ? 'key'
          : /verification|verify your/i.test(text) ? 'verification'
          : /function_declarations|properties|schema/i.test(text) ? 'schema'
          : /high demand|overloaded|unavailable|capacity/i.test(text) ? 'unavailable'
          : 'other')
        console.info('模型服务',res.status,category,row.retrySeconds??'')
        // A provider explicitly refusing a generation has not issued a tool
        // call. Never retry a business request, timeout or ambiguous response.
        if (attempt === 0 && category === 'unavailable' && res.status === 503 && !delayHint &&
            sent < calls && !res.headers.has('retry-after') && connections[0]?.protocol === 'gemini') {
          row.unavailable = (row.unavailable ?? 0) + 1
          void res.body?.cancel().catch(()=>{})
          await delay(6000, undefined, {signal:init.signal})
          return live(url,init,1)
        }
        row.issue = category
      }
      row.http.push(res.status)
      if(res.ok) {
        try {
          const value=codec.decode(await boundedJson(res.clone(), 1024*1024, init?.signal))
          row.input+=value.usage?.prompt_tokens??0
          row.output+=value.usage?.completion_tokens??0
          const tool=value.choices?.[0]?.message?.tool_calls?.[0]?.function
          if (tool?.name==='finish') row.answerLength=JSON.parse(tool.arguments)?.message?.length
          if(vectors && tool?.name==='business_execute') {
            const action=JSON.parse(tool.arguments)
            if(['38/search','38/extract'].includes(key(action))) {
              let input
              try { input=JSON.parse(action.input) } catch {}
              row.reused=!!vectors.query() && input?.embedded==='yes' && input.owner==='林夏' &&
                input.query?.trim()===vectors.query()
            }
          }
          const steps=booking && String(init.body).includes('"wait_for_event"') ? (row.employeeSteps??=[]) : row.steps
          if(tool) steps.push(label(tool.name==='business_execute'
            ? key(JSON.parse(tool.arguments)) : tool.name))
          console.info('模型决定', tool ? steps.at(-1) : '无单一工具', row.http.length)
        } catch { row.incomplete=true }
      }
    }
    return res
  }
  globalThis.fetch=live
  server=await services(opts,env,join(dir,'.consors'))
  const {duty,cloud,harness}=server
  const site=['resources:36,-1','resources:36','resources:-1','browsing:45','browsing:49'].includes(scope) &&
    await openSite(t,dir,html,{settings,transport:live,duty,cloud,harness,modelConnections:registry.request},scope)
  const handle=site ? site.handle : createHandler(settings,html,live,duty,cloud,harness,undefined,registry.request)
  const evidence=dialogueEvidence()
  const checkPlugin=pluginEvidence()
  const c=startingCompany(goals)
  const client=id(), company=c.id
  duty.request({client,company,action:'limit',target:'',calls,usd:null})
  const {origin}=settings
  const host=new URL(origin).host
  const home=await handle(new Request(origin,{headers:{host}}))
  const page=await home.text()
  const submit=async(path,init)=>{
      const data=JSON.parse(init.body)
      // Never open an app or a business file. Only allow Finder to reveal
      // the single synthetic delivery after the page has obtained its receipt.
      if (data.command?.action==='launch') {
        assert.equal(scope,'files:58')
        assert.equal(data.command.mode,'reveal')
        assert.equal(data.company,company)
        assert.equal(data.client,client)
        assert.equal(desktopDigest,hash(desktopBody))
        assert.equal(trace && key(trace),'58/launch')
      }
      if (trace && key(trace)==='42/sync' && data.action==='inbox' && data.session)
        trace.refreshed=(trace.refreshed??0)+1
      const ticket=(data.command??data).ticket
      if(trace && ticket?.scope?.owner===assistantOwner) {
        const state=JSON.parse(ticket.source.text)
        const last=state.observations.at(-1)
        if(last?.status==='pending' && !last.tool.startsWith('business_execute/'))
          trace.pending.push(label(last.tool))
        if (last?.status==='error' && !last.tool.startsWith('business_execute/')) console.info('拒绝类别',label(last.tool))
        if (last?.tool==='capability_install' && last.status==='pending' &&
            last.value?.installed==='文档脱敏') trace.facts.push('capability_install')
        if (last?.tool==='work_follow' && last.status==='pending' && last.value?.staged===true &&
            last.value.id?.startsWith('task:')) trace.facts.push('work_follow')
        if(last && last.tool.startsWith('business_execute/')) {
          const name=label(last.tool.slice('business_execute/'.length))
          if (last.status==='error') {
            trace.rejected.push(name)
            const err=last.value?.error ?? ''
            console.info('拒绝类别', name, ['请提供非空文本','参数对象的 JSON','请填写资料名称','请安排 1','请检查','必须为 1 至','有效的 JSON','请按指定格式','请填写非空','并发数','找不到前置任务','任务编号','预计耗时','请从本公司的交付排期','节点编号','连线','关键词','工作流节点','原文','需提供','依据已发生变化','请选择 1 至 12 条','与当前启用','请填写非空数组','请选择原文','请挂载','请提供源码','虚拟文件名','请选择当前草稿','请先挂载','本轮已附文件','当前对话的原计划','首次派工','姓名不存在','空闲员工','规则','步骤','请用逗号','只能','请为','请核对','首次执行缺少 goal','首次执行缺少 text','暂未识别交付项','原文缺少','请提供参数','不接受该字段','请指定','请用 yes','权限','授权','未找到','请确认','校验','资料','目标','格式','无效'].find(k=>err.includes(k)) ?? '其他')
          }
          else if(last.value!==undefined) {
            trace.facts.push(name)
            const verified=evidence.observe(name,last.value)
            if(key(trace)===name || (trace.module==='prerequisite' && trace.action===name)) {
              trace.verified=site ? site.observe(name,last.value) : verified
              if (name==='62/status') trace.verified=last.value.native===false && last.value.service===true &&
                last.value.macReview===false
              if (vectors && name==='38/search') {
                const source=ui.company().m15?.docs.find(d=>d.name==='新款说明' && d.audience.kind==='company' && !d.disabled)
                trace.verified=!!source && last.value[0]?.doc===source.id && last.value[0]?.rank===1 && last.value[0]?.line===1
              }
              if (booking && name==='22/handoffs') trace.verified=!!listening && last.value.links?.length===0 &&
                last.value.candidates?.some(s=>s.id===listening.id && s.owner===listening.owner)
              if (trace.module==='prerequisite' && name==='18/list') {
                const task=ui.company().tasks.find(t=>t.state==='done')
                trace.verified=!!task && last.value.materials?.some(m=>m.id==='task:'+task.id && m.source.includes(task.title))
              }
              if (name==='34/candidates') {
                const task=ui.company().tasks.find(t=>t.state==='done')
                trace.verified=!!task && last.value.length===1 && last.value[0].title &&
                  last.value[0].candidate.startsWith('task-'+task.id+'-'+task.round+'-')
              }
              if (name==='65/inspect' || name==='67/replay') {
                const project=ui.company().portfolio?.projects.find(p=>p.id===ui.company().portfolio.active)
                const v=last.value
                trace.verified=!!project && (name==='65/inspect' ?
                  v.id===project.id && v.step===project.steps[0].id && v.current===1 && v.version===1 &&
                    v.additions>0 && v.cited?.length>0 && !v.missing.length && !v.blockers.length :
                  v.step===project.events.length && v.events.at(-1)?.type==='export' &&
                    v.events.every(e=>project.events[e.position-1]?.type===e.type))
              }
              if (name==='66/verify') trace.verified=!!packageHash && last.value.sha256===packageHash &&
                last.value.verified && last.value.matchedProject && last.value.tasks===4 && last.value.source===false
              if (name==='44/environment' || name==='50/environment') trace.runtimeReady=last.value.ready===true
              if (name==='42/list') {
                unread=last.value?.items?.find(i=>i.source==='员工工作' && i.title?.includes('林夏') &&
                  i.title.includes('等待新证据') && !i.read)
                trace.verified=!!listening && !!unread?.id && last.value.items.every(i=>!i.read)
              }
              if (name==='42/sync') trace.verified=!!trace.refreshed && last.value?.refreshed===true && last.value.count===0
              if (delivery && name==='71/inspect') trace.verified=last.value?.id===delivery.id &&
                last.value.deliveryVersion===delivery.deliveryVersion && last.value.attempts===delivery.attempts
              if (delivery && name==='76/list') trace.verified=!!last.value?.items?.some(i=>i.root===delivery.id && i.who==='林夏')
              if (delivery && name==='70/progress') trace.verified=branches.some(t=>t.parent) && branches.every(t=>
                !!last.value?.some?.(i=>i.id===t.id && i.steps===t.history.length && i.recent?.length>0))
            }
            if(last.status==='pending') trace.pending.push(name)
          }
        }
      }
      return handle(new Request(origin+path,{...init,headers:{...init.headers,host,origin}}))
  }
  const openPage=(initial,identity)=>run(t,{active:initial.id,companies:[initial]},{
    html:page,client:identity,realTime:true,fetch:submit,
  })
  const ui=await openPage(c,client)
  if (scope==='browsing:49') t.after(async()=>{
    ui.w.dispatchEvent(new ui.w.Event('pagehide'))
    await site.settled()
  })
  ui.w.Date.now=Date.now
  await waitFor(()=>ui.company()?.duty?.ledger?.limits?.['']?.calls===calls)
  const password=id()
  // Only the disposable connection exercise receives this token. It has no
  // provider permissions. The model under evaluation remains pinned above.
  const demoKey=id()
  const username='试用'+id().slice(0,7)
  let lastProgram, delivery, branches, listening, unread
  const work=async(command={op:'read'})=>harness.request({client,company,...command})
  // Read only actual root jobs. Acknowledging a dispatch does not establish
  // a wait. The employee must enter it through a fresh online decision.
  async function waitForEvidence(employee, prior, skill) {
    const end=Date.now()+135000
    while (!halted && Date.now()<end) {
      const job=(await work()).tasks.find(t=>!prior.has(t.id) && !t.parent && t.owner===employee)
      if (job?.phase==='listening') {
        listening=job
        trace.waiting=(trace.employeeSteps ?? trace.steps).includes('wait_for_event') && !!job.wake?.reason && !job.wake.quiet && job.wake.expires>Date.now()
        trace.authorized=skill ? job.tools?.length===1 && job.tools[0].id===skill.item.type+':'+skill.item.id &&
          !skill.automatic?.includes(employee) : !job.tools?.length
        return trace.waiting && trace.authorized===true && !!job.session && job.attempts>0
      }
      if (job && !['queued','thinking','running'].includes(job.phase)) {
        trace.deliveryIssue=job.phase
        console.info('员工未进入等待',job.phase)
        return false
      }
      await delay(300)
    }
    return false
  }
  async function waitForDelivery(name='林夏',word='周五') {
    const end=Date.now()+140000
    const employee=ui.company().staff.find(s=>s.name===name)
    while (!halted && Date.now()<end) {
      const board=await work()
      const job=board.tasks.find(t=>!t.parent && t.owner===employee?.id)
      if (!job) return false
      if (job.phase==='done') {
        delivery=job
        branches=board.tasks.filter(t=>t.root===job.id)
        return !!job.session && !!job.result && job.result.includes(word)
      }
      if (['help','failed','cancelled','stopped','approval','uncertain','blocked'].includes(job.phase)) {
        if (trace) trace.deliveryIssue=job.phase
        console.info('前置交付未完成',job.phase)
        return false
      }
      await delay(300)
    }
    return false
  }
  // A second window has its own client, local storage and page-only session.
  // Both windows reach the same temporary station, one user request at a time.
  const identities=new WeakMap()
  const guests=new WeakSet()
  identities.set(ui,client)
  async function newWindow(guest=false) {
    const other=startingCompany([])
    other.name='临时工作室'
    const identity=id()
    duty.request({client:identity,company:other.id,action:'limit',target:'',calls,usd:null})
    const peer=await openPage(other,identity)
    identities.set(peer,identity)
    if (guest) guests.add(peer)
    peer.w.Date.now=Date.now
    await waitFor(()=>peer.company()?.duty?.ledger?.limits?.['']?.calls===calls)
    return peer
  }
  const primary=ui
  async function ask(request, expected, ui=primary) {
    const {goal,file}=await onlineInput(site ? siteGoal(request) : request,ui)
    // Authorize the newly imported company's model before opening it. The
    // connection, request cap and rate limit are shared across both pages.
    if (expected.module==='prerequisite' && expected.action==='25/switch') {
      const copy=ui.state().companies.find(co=>co.id!==ui.state().active && goal.includes(co.name))
      assert.ok(copy && identities.has(ui))
      duty.request({client:identities.get(ui),company:copy.id,action:'limit',target:'',calls,usd:null})
    }
    const box='.company-assistant'
    const q=s=>ui.d.querySelector(box+' '+s)
    if(!q('#company-request')) await ui.click('公司助手')
    await waitFor(()=>q('#company-request') && !q('#company-request').disabled)
    const row=trace={...expected,source:'online',protocol:connections[0].protocol,model:connections[0].model,goal:hash(goal),started:Date.now(),
      http:[],input:0,output:0,steps:[],facts:[],pending:[],rejected:[],confirmations:0}
    const prerequisite=row.module==='prerequisite'
    const op=prerequisite?row.action:key(row)
    const waiting=prerequisite && op==='work_assign' && goal.includes('等待我补充')
    const existing=waiting && new Set((await work()).tasks.map(t=>t.id))
    const skill=waiting && (booking || goal.includes('“核对”')) &&
      ui.company().m14?.installed.find(g=>g.item.name===(booking?'reserve':'核对'))
    if (waiting && booking) assert.ok(skill?.item.type==='mcp')
    if (waiting && goal.includes('“核对”')) assert.ok(skill?.item.type==='skill')
    const before=ui.state().active
    const newRoutine=op==='27/save' && !ui.company().m27?.routines.length
    const ids=new Set(ui.state().companies.map(co=>co.id))
    if (op==='13/control') {
      row.activeTeams=ui.company().duty?.ledger?.teams?.length ?? 0
      row.closedTeams=ui.company().m13?.runs.length ?? 0
    }
    const downloads=ui.downloads.length
    try {
      if(['18/preview','18/rotate','18/print','42/notify'].includes(op)) {
        const {inChromium}=await import('./online-chromium.mjs')
        return await inChromium({op,goal,row,state:ui.state(),client,origin,
          home:new Response(page,{headers:home.headers}),submit,hash})
      }
      const auth=[...ui.d.querySelectorAll(box+' details input')]
      for(const field of auth) {
        if(field.parentElement.textContent==='新模型密钥' && goal.includes('示例代理的默认模型')) field.value=demoKey
        if(field.parentElement.textContent==='云端账号') field.value=guests.has(ui)?'沙盒乙':username
        if(field.parentElement.textContent==='云端密码') field.value=password
      }
      const upload=q('input[type=file]')
      Object.defineProperty(upload, 'files', {value:file ? [file] : [], configurable:true})
      await ui.fill('#company-request',goal)
      await ui.click('发送',box+' button')
      // Allow several genuine turns on slower routes without extending any individual provider deadline.
      const end=Date.now()+600000
      while(Date.now()<end) {
        await delay(55)
        // Company switching closes the old chat. Require a new active
        // workspace, the new company's page notification and the live call.
        if (ui.state().active!==before) {
          const target=ui.company()
          const entered=target && '已进入 '+target.name
          const shown=entered && ui.d.body.textContent.includes(entered)
          if (op!=='25/switch') row.reason='unexpected-switch'
          else if (!shown) continue
          else if (prerequisite ? !goal.includes(target.name) || !ids.has(target.id) : target.name!=='青禾' || target.m25?.template!=='software') row.reason='state-mismatch'
          else if (!row.confirmations || row.incomplete || !row.http.length || !row.http.every(n=>n===200) ||
              !row.steps.includes(op) || row.steps.at(-1)!=='finish' || !row.facts.includes(op)) row.reason='missing-receipt'
          else {
            if (prerequisite) await waitFor(()=>ui.company()?.duty?.ledger?.limits?.['']?.calls===calls)
            row.response=hash(entered)
            row.saved=true
            row.ok=true
          }
          break
        }
        const warn=q('[role=alert]')
        if(warn) {
          const alert = warn.textContent ?? ''
          if (/无效的工具或参数|未返回有效|结构化工具/.test(alert)) row.reason='invalid-call'
          else if (/公司、人员、连接或授权已变化/.test(alert)) row.reason='stale'
          else if (/重复请求/.test(alert)) row.reason='duplicate'
          else if (/未通过校验，未提交/.test(alert)) row.reason='unresolved'
          else if (/已放弃草稿/.test(alert)) row.reason='validation'
          else row.reason=row.issue ?? 'alert'
          if (row.reason==='alert') console.info('拒绝类别',op,
            ['接单员工','未能按指定','超时','限额','未返回','没有读到','模型或授权','请求失败','无法连接','权限','审核','额度','服务','重复','停止','只允许','已变化','未提交','无效','超出','公司助手','工具'].find(s=>alert.includes(s)) ?? '其他')
          break
        }
        const button=q('section.ca-changes > .line > button.primary')
        if(button) {
          if(row.confirmations || !row.pending.includes(op) || row.pending.some(k=>k!==op)) {
            q('section.ca-changes > .line > button.secondary').click()
            row.reason='unapproved'
            break
          }
          const lines=[...ui.d.querySelectorAll(box+' section.ca-changes > details > p')].map(p=>p.textContent)
          const approved=(!site || site.approve(op,lines)) &&
            (!vectors || op!=='38/embed' || vectors.approve(lines)) &&
            (!booking || booking.preview(op,lines,username,listening)) &&
            (!waiting || lines.some(line=>line.startsWith('派给 林夏 · ')) &&
            (!skill || lines.includes('林夏 · 仅本单选用 '+skill.item.type+':'+skill.item.id))) &&
            (op!=='69/revoke' || lines.includes(listening?.id) && lines.includes('撤销本单工具并停止工作 · 核对')) &&
            (op!=='72/intervene' || lines.includes(listening?.id) && lines.includes('停止工作'))
          if (!approved || !evidence.approve(op,lines,ui.company(),goal)) {
            if (waiting) console.info('接单预览',lines.some(l=>l.startsWith('派给 林夏 · ')),lines.some(l=>l.includes('仅本单选用')))
            if (op==='34/accept' || op==='34/ignore') {
              const details=lines[1]?.split('\n') ?? []
              const task=ui.company().tasks.find(t=>t.state==='done')
              console.info('拒绝类别 记忆核对', lines.length,details.length,
                lines[0]?.includes('林夏'),details.includes('仅限本人'),details.includes('30 天'),
                details.some(s=>s.includes(task?.id)),task?.work?.body.includes(details.at(-1)))
            }
            q('section.ca-changes > .line > button.secondary').click()
            row.reason='preview-mismatch'
            break
          }
          if (op==='work_follow') {
            const draft=ui.company().tasks.find(t=>t.state==='review' && t.work?.body)
            if (!draft || !lines.includes('验收团队交付 · '+draft.title) || !lines.includes(draft.work.body) ||
                !draft.work.body.includes('周五') || !draft.work.body.includes('核对')) {
              q('section.ca-changes > .line > button.secondary').click()
              row.reason='preview-mismatch'
              break
            }
          }
          if ((op==='58/convert' && !lines.includes(Buffer.byteLength(desktopBody)+' 字节 · '+hash(desktopBody))) ||
              (op==='58/launch' && !lines.includes(desktopDigest))) {
            q('section.ca-changes > .line > button.secondary').click()
            row.reason='draft-mismatch'
            break
          }
          if (op==='39/run') {
            const heading=lines.findIndex(line=>line==='本地虚拟文件 · 林夏')
            if (!lastProgram || heading<0 || hash(lines[heading+1] ?? '')!==lastProgram) {
              q('section.ca-changes > .line > button.secondary').click()
              row.reason='draft-mismatch'
              break
            }
            if (!file || lines[heading+2]!==file.name+'\n'+await file.text() || lines[heading+3]!=='摘要') {
              q('section.ca-changes > .line > button.secondary').click()
              row.reason=lines[heading+3]!=='摘要'?'title-mismatch':'input-mismatch'
              break
            }
          }
          row.confirmations++
          button.click()
        }
        const latest=q('.ca-log')?.lastElementChild
        if(!q('#company-request')?.value && latest?.querySelector('.ca-goal')?.textContent===goal) {
          const result=latest.querySelector(':scope > p:last-child')
          const receipts=[...latest.querySelectorAll('.ca-record > p[data-receipt=true]')]
          row.records=receipts.length
          row.downloads=ui.downloads.slice(downloads).filter(x=>x.blob.size>0).length
          row.response=hash(latest.textContent)
          const record=receipts.at(-1)?.textContent ?? ''
          row.saved=evidence.receipt(op,goal,record,ui.company()) ?? savedResult(op,goal,ui.company())
          if (site) row.saved=site.receipt(op,record,ui.company())
          if (vectors && op.startsWith('38/')) row.saved=vectors.receipt(op,record,ui.company(),row)
          if (booking && ['22/share','22/evidence','22/approve','22/handoff','22/unshare'].includes(op))
            row.saved=(['22/handoff','22/unshare'].includes(op) || row.confirmations===1) &&
              row.records===1 && await booking.receipt(op,record,listening,work,()=>halted)
          if (['50/create','50/list','50/save','50/read'].includes(op)) {
            const read=createWorkspace({directory:join(dir,'.consors')})
            const current=await read({client:identities.get(ui),company:ui.company().id,command:{action:'open',id:'main'}})
            if (op==='50/create') {
              const space=current.spaces.find(s=>s.name==='春季备份')
              row.saved=!!space && space.id!=='main' && record==='已创建 春季备份 · '+space.id
            } else if (op==='50/list') {
              row.saved=row.verified===true && current.head===0 && current.page.files.length===0 &&
                current.spaces.some(s=>s.name==='春季备份' && s.id!=='main')
            } else {
              const item=current.page.files[0]
              row.saved=current.head===1 && current.page.files.length===1 && item.kind==='input' &&
                item.text==='订单,金额\n甲,12\n乙,8\n' && (op==='50/save' ?
                  record.endsWith(' · main V1') && await file?.text()===item.text :
                  record.includes('main V1 · '+item.name) && record.includes(item.text.trim()))
            }
          }
          if (['65/decide','66/pack','67/export'].includes(op)) {
            const project=ui.company().portfolio?.projects.find(p=>p.id===ui.company().portfolio.active)
            const approved=project?.steps.length===4 && project.steps.every(s=>
              project.states[s.id].phase==='approved' && project.states[s.id].versions.length===1)
            const file=ui.downloads.slice(downloads).at(-1)
            if (op==='65/decide') row.saved=approved && row.confirmations===1 &&
              project.events.filter(e=>e.type==='approve').length===4
            if (op==='66/pack') {
              packageHash=file?.name.endsWith('.zip') ? hash(new Uint8Array(await file.blob.arrayBuffer())) : undefined
              row.saved=!!packageHash && approved && row.downloads===1 && record.includes(packageHash) &&
                project.events.at(-1).type==='export' && project.events.at(-1).note.includes('不含来源文件')
            }
            if (op==='67/export') {
              const body=await file?.blob.text()
              row.saved=approved && row.downloads===1 && file?.name==='consors-replay.json' &&
                !/山野书店|小满|林夏|阿言|阿禾|暴雨/.test(body) &&
                JSON.parse(body).events.length===project.events.length
            }
          }
          if (prerequisite && op==='13/collaborate' && row.pending.includes(op) && row.records) {
            const until=Date.now()+30000
            while (!ui.company().m13?.runs.length && Date.now()<until && !halted) await delay(250)
            const co=ui.company()
            const team=co.m13?.runs.find(t=>t.lead===co.staff.find(s=>s.name==='林夏')?.id)
            if (!team || team.status!=='review') console.info('拒绝类别 团队交付',team?.status ?? '未同步')
            row.saved=team?.status==='review' && team.engine==='extract' && co.tasks.some(t=>
              t.id===team.id && t.state==='review' && t.work?.body.includes('周五') && t.work.body.includes('核对') && t.work.body.includes('暴雨'))
          }
          if (prerequisite && op==='work_follow') {
            const accepted=ui.company().tasks.filter(t=>t.state==='done')
            row.saved=accepted.length===1 && row.confirmations===1 && row.records===1 &&
              record==='验收团队交付 · '+accepted[0].title && accepted[0].work?.step==='已归档'
          }
          if (op==='27/save' || op==='27/disable') {
            const flow=ui.company().m27?.routines[0]
            if (prerequisite && newRoutine) {
              row.saved=flow?.dept===ui.company().staff.find(p=>p.name==='林夏')?.dept && flow?.versions.length===1 &&
                flow.versions[0].name==='质检流程' && flow.versions[0].steps.join()==='核对来源,核对合计'
            }
            row.editions=flow?.versions.length
            row.stepCount=flow?.versions.at(-1)?.steps.length
            row.originalCheck=ui.company().m27?.links[0]?.checked.join()==='1'
          }
          // A prerequisite may also use the native, allowlisted installer.
          // Verify and log the actual operation, never award 14/builtin for it.
          if (prerequisite && op==='14/builtin' && row.pending.length===1 && row.pending[0]==='capability_install' &&
              row.facts.includes('capability_install') && row.steps.includes('capability_install')) {
            row.action='capability_install'
            row.saved=row.saved===true && record==='安装 · 文档脱敏' && row.records===1
          }
          if (op==='26/detail') row.saved=record.includes('任务建立') && record.includes('负责人 · 林夏') &&
            record.includes('任务记录') && record.includes(ui.company().tasks[0].work.prompt)
          if (op==='26/export') {
            const file=ui.downloads.slice(downloads).at(-1)
            const entry=ui.company().m26?.entries[0]
            const body=await file?.blob.text()
            row.saved=row.downloads===1 && !!entry && file?.name==='工作复盘 · 质检流程.md' &&
              body.includes(entry.note) && entry.steps.every(step=>body.includes('- '+step))
          }
          if (op==='34/candidates') {
            const task=ui.company().tasks.find(t=>t.state==='done')
            row.saved=!!task && row.verified===true && !ui.company().m34?.entries.length && !ui.company().m34?.dismissed.length
          }
          if (op==='34/accept' || op==='34/ignore') row.saved=row.saved===true && row.confirmations===1
          if (op.startsWith('58/')) {
            const folder=join(dir,'.consors','desktop',hash(client+'\n'+company).slice(0,32))
            const files=await readdir(folder).catch(()=>[])
            const bytes=files.length===1 && files[0]==='排期.txt' ? await readFile(join(folder,files[0])) : undefined
            row.saved=bytes?.toString('utf8')===desktopBody && !row.downloads && row.records===1
            if (row.saved && op==='58/convert') {
              row.saved=row.confirmations===1 && record.startsWith('已写入本公司交付目录 · 排期.txt')
              if (row.saved) desktopDigest=hash(bytes)
            } else if (row.saved && op==='58/list') row.saved=record.startsWith('排期.txt · '+bytes.length+' 字节 · ')
            else if (row.saved && op==='58/launch') row.saved=row.confirmations===1 && record==='已向 macOS 请求定位 · 排期.txt' &&
              desktopDigest===hash(bytes)
            else if (row.saved && op==='58/read') row.saved=record==='已复制正文至专业办公 · 排期' &&
              !!ui.company().m18?.files.some(f=>f.versions[0]?.title==='排期' && f.versions[0].content.text===desktopBody)
          }
          if (op==='14/archive') {
            const groups=await readdir(deliveries).catch(()=>[])
            const files=groups.length===1 ? await readdir(join(deliveries,groups[0])) : []
            const draft=files.length===1 ? await readFile(join(deliveries,groups[0],files[0]),'utf8') : ''
            row.saved=record.includes('已写入交付目录') && draft==='# 核对稿\n\n〔邮箱〕\n' && record.includes(hash(draft))
          }
          if (op==='50/assign') {
            row.saved=!!latest.querySelector('.link') && row.steps.at(-1)==='finish' &&
              await waitForDelivery('小满','20') && !!delivery.source?.includes('甲,12') && !!delivery.source?.includes('乙,8')
          }
          if (['50/summarize','50/download','50/program','50/run','50/restore','50/remove','50/erase'].includes(op)) {
            const read=createWorkspace({directory:join(dir,'.consors')})
            const root={client:identities.get(ui),company:ui.company().id}
            const get=at=>read({...root,command:{action:'open',id:'main',...(at===undefined?{}:{at})}})
            const {head,page,versions}=await get()
            const input=page.files.find(f=>f.kind==='input' && f.text==='订单,金额\n甲,12\n乙,8\n')
            const report=page.files.find(f=>f.name==='report.md' && f.kind==='output')
            const wrote=record.endsWith(' · main V'+head)
            if (op==='50/summarize') row.saved=wrote && head===2 && !!input &&
              report?.text==='金额合计 20。\n本次统计 2 条记录，最小值 8，最大值 12。'
            if (op==='50/download') {
              const file=ui.downloads.slice(downloads).find(f=>f.name==='report.md')
              row.saved=row.downloads===1 && !!report && await file?.blob.text()===report.text
            }
            if (op==='50/program') row.saved=wrote && !!input && page.program?.language==='python' &&
              page.program.inputs.includes(input.name) && page.program.code.includes('report.txt') &&
              page.program.code.includes('done') && !page.files.some(f=>f.name==='report.txt')
            if (op==='50/run') row.saved=record.includes('已执行 · ') && record.includes('已保存 V'+head) &&
              !!input && page.files.length===2 && page.files.some(f=>f.name==='report.txt' && f.kind==='output' && f.text.trim()==='done') &&
              !(await get(head-1)).page.files.some(f=>f.name==='report.txt')
            if (op==='50/restore') row.saved=wrote && head>2 && !!input && !page.program &&
              page.action==='恢复版本' && isDeepStrictEqual(page.files,(await get(1)).page.files)
            if (op==='50/remove') row.saved=wrote && page.action==='移除文件' && !page.files.length &&
              (await get(head-1)).page.files.some(f=>f.text.includes('甲,12'))
            if (op==='50/erase') row.saved=wrote && row.confirmations===1 && page.action==='清空工作区' &&
              !page.files.length && !page.program && versions.length===1 && versions[0].version===head
          }
          if (op.startsWith('55/') && op!=='55/market' && op!=='55/installed')
            row.saved=await checkPlugin(op,ui,record,file,downloads)
          if (op==='18/assign') {
            row.saved=!!latest.querySelector('.link') && row.steps.at(-1)==='finish' &&
              await waitForDelivery('小满','36') && delivery.source?.includes('本次报价为 36 元。')===true
          }
          if (op==='18/export') {
            const file=ui.downloads.slice(downloads).find(f=>f.name==='账目.md')
            row.saved=!!file && /\b20\b/.test(await file.blob.text())
          }
          if (op==='39/draft') {
            row.saved=!!record.trim() && !ui.company().m18?.files.length
            lastProgram=row.saved ? hash(record) : undefined
          }
          if (op==='39/run') row.saved=await savedCount(ui.company(),file,record)
          if (op==='33/connect' || op==='33/update') {
            const demo=connections.find(entry=>entry.alias==='演示模型')
            row.saved=!!demo && demo.key===demoKey && demo.protocol==='openai-chat' && demo.model==='demo' &&
              new URL(demo.baseURL).origin==='https://demo.invalid' && (op==='33/connect' ||
                (demo.prices?.[0]===1 && demo.prices?.[1]===3))
          }
          if (op==='30/test') {
            // The employee's check has a private receipt. The browser's
            // general ledger can lag this polling request by one sync cycle.
            const snapshot=await duty.request({action:'sync',client,company})
            const receipt=snapshot.jobs.find(j=>j.id.startsWith('m30') && latest.textContent.includes(j.id))
            row.saved=!!receipt?.called && receipt.status==='done' && !!receipt.usage &&
              receipt.owner===ui.company().staff.find(s=>s.name==='林夏')?.id &&
              latest.textContent.includes(' · 通过 · ')
          }
          if (op==='25/create') row.saved=ui.state().companies.some(c=>goal.includes(c.name) &&
            c.m25?.template===(goal.includes('软件')?'software':'content'))
          if (['59/audit','60/register','60/download','61/export'].includes(op)) {
            const item=ui.downloads.slice(downloads).at(-1)
            const raw=await item?.blob.text()
            row.saved=row.downloads===1 && !!raw && !raw.includes(username) && !raw.includes('沙盒乙') &&
              (op==='59/audit' ? item.name==='组织审计.json' && JSON.parse(raw).events?.some(e=>e.action==='create' && e.actor==='账号 1')
              : op==='60/register' ? item.name==='Consors-node-key.txt' && /^[a-f0-9]{64}$/.test(raw) && !latest.textContent.includes(raw)
              : op==='60/download' ? raw.includes('林夏负责周三下午的开放日接待')
              : item.name==='月用量.csv' && /^\d{4}-\d\d,1,0,0/m.test(raw))
          }
          if (op==='40/download' || op==='41/download') {
            const body=await ui.downloads.slice(downloads).at(-1)?.blob.text()
            row.saved=row.downloads===1 && !!body?.includes('林夏负责周三下午的开放日接待') &&
              !!ui.company().m18?.files.some(f=>f.versions.some(v=>v.content.text===body))
          }
          if (op.startsWith('23/')) {
            const [client,provider]=ui.state().companies
            const rowMatches=!!client?.m23?.orders?.length && !!provider &&
              isDeepStrictEqual(client.m23.orders,provider.m23?.orders)
            row.synchronized=rowMatches
            row.saved=rowMatches && row.saved===true
            if (op==='23/download') {
              const contract=await ui.downloads.slice(downloads).at(-1)?.blob.text()
              row.saved=rowMatches && row.downloads===1 && !!contract?.includes('署名') && contract.includes('验收通过 v2') &&
                contract.includes('报价 USD 12.00') && contract.includes('## 交付 v1') && contract.includes('## 交付 v2') &&
                contract.split('本周三下午五点交稿。').length>=3 && contract.includes('文社出品，本周三下午五点交稿。')
            }
          }
          if (op==='22/export') {
            const item=ui.downloads.slice(downloads).find(f=>f.name==='合成组织.json')
            const raw=await item?.blob.text()
            row.saved=!!raw && JSON.parse(raw).company?.name==='合成组织' &&
              ![username,password,demoKey].some(secret=>raw.includes(secret))
          }
          if (op==='22/pull' || op==='22/merge') {
            const copies=ui.state().companies.filter(co=>!ids.has(co.id))
            const added=copies[0]
            row.saved=copies.length===1 && !!added.name.startsWith('合成组织') && record.startsWith('已导入 '+added.name) &&
              !!added.m15?.docs.some(doc=>doc.name==='退款规则') &&
              added.m15.docs.some(doc=>doc.name==='新款说明')===(op==='22/merge')
          }
          if (op==='42/mark') {
            const storage=ui.w.localStorage
            const markers=Object.keys(storage).filter(k=>k.startsWith('consors:inbox:v1:')).flatMap(k=>JSON.parse(storage.getItem(k)))
            row.saved=!!unread && markers.length===1 && markers[0]===unread.id && record==='1 条消息标为已读'
          }
          if (['72/wake','69/revoke','72/intervene'].includes(op)) {
            assert.ok(listening)
            const job=(await work()).tasks.find(t=>t.id===listening.id)
            const title={'72/wake':'静默等待','69/revoke':'撤销本单工具并停止工作 · 核对','72/intervene':'停止工作'}[op]
            row.saved=record===title+' · '+listening.id && (op==='72/wake' ?
              job?.phase==='listening' && job.wake?.quiet===true :
              job?.phase==='stopped' && row.confirmations===1 && (op!=='69/revoke' || !job.tools?.length))
          }
          if (prerequisite && op==='work_assign' && !latest.querySelector('.warn') && row.pending.length===1 && row.pending.includes(op) &&
              latest.querySelector('.link') && result?.textContent?.trim()) {
            const submitted=row.steps.at(-1)==='finish'
            row.saved=waiting ? await waitForEvidence(ui.company().staff.find(s=>s.name==='林夏')?.id,existing,skill) :
              await waitForDelivery()
            if (!submitted || !row.saved || row.incomplete || !row.steps.includes(op) ||
                !row.http.length || !row.http.every(n=>n===200)) row.reason='prerequisite'
            else row.ok=true
            break
          }
          if (delivery && op.startsWith('68/')) {
            const {owner,session}=delivery
            if (op==='68/preference') row.saved=(await work()).sessions.some(s=>s.id===session && s.owner===owner && s.preference?.includes('先写结论'))
            if (op==='68/memory') row.saved=(await work({owner,session,op:'memory'})).entries.some(e=>
              (e.layer??'personal')==='personal' && e.title==='交稿准则' && e.text.includes('日期一律写明年份'))
            if (op==='68/experience') row.saved=(await work({owner,session,op:'experience'})).entries.some(e=>
              e.source===delivery.id && e.text.includes('版本'))
          }
          if (delivery && op==='71/export') row.saved=await ui.downloads.at(-1)?.blob?.text()===delivery.result && row.downloads===1
          if (delivery && op==='72/remove') row.saved=!(await work()).tasks.some(t=>t.root===delivery.id)
          const observed=prerequisite ? row.action : op
          if(latest.querySelector('.warn')) row.reason='warning'
          else if(row.incomplete || !row.http.length || !row.http.every(n=>n===200)) row.reason='transport'
          else if(row.deliveryIssue) row.reason='delivery'
          else if(row.steps.at(-1)!=='finish') row.reason='clarification'
          else if(!row.facts.includes(observed) || !row.steps.includes(observed)) row.reason='not-executed'
          else if(row.pending.some(k=>k!==observed)) row.reason='unexpected-write'
          else if(row.saved===false) row.reason='state-mismatch'
          else if(row.verified===false ||
            (op==='21/search' && !latest.textContent.includes('已核对图书馆摘录'))) row.reason='missing-data'
          else if(['12/export','16/minutes','19/export','30/export','47/export'].includes(op) && !row.downloads) row.reason='empty-download'
          else if(!result?.textContent?.trim() ||
            row.pending.length && !row.records && !latest.querySelector('.link')) row.reason='missing-receipt'
          else row.ok=true
          break
        }
      }
      if(!row.ok && !row.reason) throw Error('等待模型超时')
      return row
    } finally {
      if (op==='13/control') {
        row.activeAfter=ui.company().duty?.ledger?.teams?.length ?? 0
        row.closedAfter=ui.company().m13?.runs.length ?? 0
      }
      trace=undefined
      row.duration=Date.now()-row.started
      console.info(prerequisite?row.action:op,row.ok?'回执已返回':row.reason??'中止',row.steps.join(','),row.duration)
      await output.appendFile(JSON.stringify(row)+'\n')
      await output.sync()
    }
  }
  async function prerequisite(action,goal,window) {
    const request=text=>ask(text,{module:'prerequisite',action},window)
    let row=await request(goal)
    if (!row.ok && !halted) {
      const extra=await followUp(row)
      if (extra) {
        assert.notEqual(hash(extra),row.goal)
        row=await request(extra)
      }
    }
    assert.ok(row.ok && !halted,'本次对话未完成前置业务，停止后续验证。')
  }
  return {ask,newWindow,prerequisite,halted:()=>halted,authorizeDownload:()=>site.authorizeDownload()}
}

test('M110 线上公司助手从自然语言到服务回执', {skip: !scope},async t=>{
  const selected=selectRequests(scope,process.env.CONSORS_LIVE_UNTIL,process.env.CONSORS_LIVE_FROM,process.env.CONSORS_LIVE_OMIT)
  // Both close requests share one key. Private window cleanup does not
  // count as a second passed operation.
  const prompts=scope==='browsing:49' ? selected.filter(p=>p.action!=='close' || p.goal.includes('匿名')) : selected
  assert.ok(prompts.length,'请指定可单独验证的操作。')
  // An extract may finish before a second request can reach the service.
  // This alternate user request starts a live, independently planned team.
  // Never load a saved job, hold a timer, or supply a tool or its arguments.
  if (process.env.CONSORS_LIVE_MODEL_TEAM==='1') {
    assert.deepEqual(prompts.map(key),['13/collaborate','13/control'])
    prompts[0]={...prompts[0],goal:'请按部门协作流程开一张团队协作单，由林夏主持，只让阿言和阿禾用线上模型处理。阿言整理接待日程并写邀请函，阿禾分别核对安全风险和备选场地，两人各交两份独立稿件。材料如下。\n周三举办社区阅读开放日。\n九点志愿者签到，十点读者入场，十二点结束。\n户外草坪可容纳六十人，暴雨时必须闭场。\n室内大厅可容纳四十人，需保留两条疏散通道。'}
  }
  const transfer=['22/handoffs','22/share','22/evidence','22/approve','22/handoff','22/unshare']
  const handoff=scope==='org:22' && prompts.every(p=>transfer.includes(key(p)))
  const {ask,halted,newWindow,prerequisite,authorizeDownload}=await setup(t,prompts.map(p=>p.goal),handoff)
  // This prerequisite is a separate user request. It must receive a real
  // dispatch receipt and an employee delivery before any dependent action.
  if (process.env.CONSORS_LIVE_DELIVERY==='1') {
    assert.ok(prompts.every(p=>['68','70','71','72','76'].includes(p.module)))
    const assignment=prompts.some(p=>p.module==='70')
      ? '请开一张自主工作单，林夏负责，阿言协作。请林夏委托阿言先拟一句核对版本的提示，收齐阿言的回复后，林夏汇总为周五交付清单的内部提醒。保留周五日期，不对外发送。'
      : '请把“为周五交付核对清单写一句中文提醒，提到周五和核对版本”作为自主工单交给林夏独立撰写，只需文字稿，不对外发送。'
    const prior=await ask(assignment,
      {module:'prerequisite',action:'work_assign'})
    assert.ok(prior.ok && !halted(),'未收到本轮员工交付，停止后续验证。')
  }
  let guest
  const requests=prompts.map(key)
  if (scope==='resources:38') {
    await prerequisite('15/add','把退货说明收录到本机知识库，题为《新款说明》，仅林夏可读。')
    await prerequisite('15/grant','将本机知识库的《新款说明》授权给全公司阅读。')
    if (!requests.includes('38/embed')) await prerequisite('38/embed','在混合检索中用本机向量服务为林夏的退货问题排序。')
  }
  let receiver
  if (handoff) {
    await prerequisite('22/register','我在这个同步站还没有账号，请用独立授权栏里的凭据首次注册新账号。')
    await prerequisite('14/probe','请从本机技能市场查找名为开放日预约的连接器并探测可安装的工具清单，暂时不要安装。')
    await prerequisite('14/connect','请查看技能市场已获探测授权返回的连接器清单，找到开放日预约刚刚发现的预约工具并安装。无需再次探测，只安装。')
    await prerequisite('14/grant','将技能市场刚安装的开放日预约工具单独授权给林夏，先不要开启持续使用。')
    await prerequisite('work_assign','请立即派给林夏一份独立自主工单，标题为开放日预约。请查清林夏可选的扩展，把刚授权的开放日预约工具作为唯一扩展附到本单。'+
      '工作要求是为我预约开放日。具体星期未知，请林夏先进入等待我补充星期几的状态，等待十分钟，不要猜测、追问或提前交稿。收到补料后，用预约工具登记，交回含预约凭证原码的结果。')
    if(requests.some(op=>transfer.indexOf(op)>=2)) {
      receiver=await newWindow()
      await prerequisite('22/login','用授权栏同一个同步账号登录这台备用机，设备名为“备用机”。',receiver)
    }
    const start=transfer.indexOf(requests[0])
    if(start>1) await prerequisite('22/share','把开放日预约工单分享给我在同步站登录的其他设备')
    if(start>2 && requests[0]!=='22/unshare')
      await prerequisite('22/evidence','给跨设备交接的预约单补料，开放日定在周三',receiver)
    if(requests[0]==='22/handoff')
      await prerequisite('22/approve','批准交接单上这一次预约工具调用',receiver)
  }
  if (prompts.every(p=>['40','41','59','60','61'].includes(p.module)) &&
      requests.some(op=>!['59/roles','61/estimate'].includes(op)))
    await prerequisite('22/register','用授权栏的凭据在此同步站注册并登录一个新账号。')
  if (prompts.every(p=>['60','61'].includes(p.module)) && requests.some(op=>op!=='61/estimate'))
    await prerequisite('59/create','给企业账号创建云帆组织')
  // Reopen source pages through fresh requests when resuming mid-module.
  if (!requests.includes('36/read') && requests.some(k=>['36/links','36/follow','36/collect','36/clear','-1/produce'].includes(k))) {
    await prerequisite('36/read','请为这次网页调研读取产品介绍页 https://example.org/info 。')
    if (!requests.includes('36/follow') && requests.some(k=>['36/collect','-1/produce'].includes(k)))
      await prerequisite('36/follow','沿着刚才产品资料里的团队报价表链接读取价格与人数限制。')
  }
  if (!requests.includes('45/open') && requests.some(k=>k.startsWith('45/') && k!=='45/sites'))
    await prerequisite('45/open','请用静态浏览器访问公开页面 https://example.org/catalog ，只读取静态页面。')
  if (!requests.includes('49/open') && requests.some(k=>['49/controls','49/step','49/export','49/close'].includes(k)))
    await prerequisite('49/open','请用动态浏览器匿名打开 https://example.org/catalog 的展厅目录。')
  if (!requests.includes('49/step') && requests.includes('49/export'))
    await prerequisite('49/step','使用刚才匿名动态页面的搜索框查询“展厅”。')
  if(!requests.includes('49/window') && requests.some(op=>['49/receive','49/save'].includes(op)))
    await prerequisite('49/window','为 https://catalog.example.org 开启本人专用窗口，登录由我完成。')
  if(requests[0]==='49/save') {
    await authorizeDownload()
    await prerequisite('49/receive','先接收我在专用窗口下载的最新 CSV，只给我看。')
  }
  if (requests.includes('42/sync'))
    await prerequisite('22/register','用授权栏的凭据在此同步站注册并登录一个新账号。')
  if (requests.includes('69/revoke')) {
    await prerequisite('14/import','从这份技能说明文件导入核对指令技能。')
    await prerequisite('14/grant','在技能市场中把刚安装的“核对”指令技能单独授权给林夏，不开启持续使用。')
  }
  async function assignWaiting(extension=false) {
    await prerequisite('work_assign','请把下面的工作立即作为自主工单交给林夏独立办理。'+
      (extension?'请查清林夏可选用的扩展工具，把刚授权的“核对”指令技能作为唯一扩展附到本单，等资料到齐再用。':'本单不用扩展。')+
      '工单要求是核查客户版本号。版本号稍后由我提供，请林夏接单后立即进入等待我补充准确版本号的状态，等待十分钟，期间不要交稿、追问或猜测。')
  }
  if (requests.some(k=>['72/wake','69/revoke'].includes(k))) await assignWaiting(requests.includes('69/revoke'))
  if (requests.includes('69/available')) {
    await prerequisite('14/builtin','安装技能市场里的内置文档脱敏工具。')
    await prerequisite('14/grant','请在技能市场已安装的技能中将“文档脱敏”授予林夏一人，只授予本机工具使用权限，不开启持续使用。')
  }
  if (prompts.every(p=>p.module==='14')) {
    if (requests.includes('14/rollback') && !requests.includes('14/import')) {
      await prerequisite('14/import','从这份技能说明文件导入校稿指令技能。')
      await prerequisite('14/import','用修订的技能说明替换已安装的校稿指令。新说明在本次附件中，保留上一版。')
    }
    const needsArchive=requests.includes('14/archive') || prompts.some(p=>p.action==='grant' && p.goal.includes('归档'))
    const installed=prompts.some(p=>p.action==='connect' && p.goal.includes('归档'))
    if (needsArchive && !installed)
      await prerequisite('14/connect','在本公司的技能市场中，从本机已配置的工具连接器安装归档交付稿应用。')
    if (needsArchive && !prompts.some(p=>p.action==='grant' && p.goal.includes('归档')))
      await prerequisite('14/grant','在技能市场里，单独授权林夏使用已安装的归档交付稿工具。')
    if (!requests.includes('14/builtin') && requests.some(op=>['14/list','14/run','14/receipts','14/export','14/archive'].includes(op))) {
      await prerequisite('14/builtin','请在技能市场中安装本机内置文档脱敏工具。')
      await prerequisite('14/grant','请在技能市场已安装的技能中将“文档脱敏”授予林夏一人，只授予本机工具使用权限，不开启持续使用。')
    }
    if (!requests.includes('14/run') && requests.some(op=>['14/receipts','14/export','14/archive'].includes(op)))
      await prerequisite('14/run','让林夏用已授权的内置脱敏技能处理邮箱 hello@example.org。')
  }
  if (prompts.every(p=>p.module==='50')) {
    if (requests.includes('50/list') && !requests.includes('50/create'))
      await prerequisite('50/create','请在公司持久工作区中新建一份独立的“春季备份”。')
    if (requests.some(op=>['50/read','50/assign','50/summarize','50/download','50/program','50/run','50/remove','50/restore','50/erase'].includes(op)) &&
        !requests.includes('50/save'))
      await prerequisite('50/save','请将这次上传的订单表保存为默认持久工作区的输入文件。')
    if (requests.includes('50/run') && !requests.includes('50/program'))
      await prerequisite('50/program','在公司默认持久工作区保存一份接收订单表、输出完成标记文件的 Python 运行配置，先别执行。')
    if (requests.some(op=>['50/download','50/restore'].includes(op)) && !requests.includes('50/summarize'))
      await prerequisite('50/summarize','汇总默认工作区的订单表第二列金额，把报告写回工作区。')
  }
  if (prompts.every(p=>['64','65','66','67'].includes(p.module))) {
    await prerequisite('63/create','请在交付排期中保存“山野书店读书会”，用于整理读书会简报，2032年2月3日13点15分截止。原文是“读书会周六在山野书店举行。林夏周五核对座位。暴雨可能导致交通延误。”小满整理事实要点20分钟，林夏列行动清单15分钟，阿言排查风险10分钟。三项互相独立，都完成后由阿禾花10分钟汇总简报。只办理交付排期。')
  }
  if (prompts.every(p=>['65','66','67'].includes(p.module))) {
    await prerequisite('64/run','用本机摘录并行执行读书会当前批次所有未完成任务。')
    if (prompts.every(p=>['66','67'].includes(p.module)) && !requests.includes('65/decide'))
      await prerequisite('65/decide','请先在当前交付排期中找到“山野书店读书会”并核对各任务。按依赖顺序批准全部四份第一稿，先三份独立稿件再汇总稿，一次交给我确认。')
    if (prompts.every(p=>p.module==='67') || (requests.includes('66/verify') && !requests.includes('66/pack')))
      await prerequisite('66/pack','查找本机当前的“山野书店读书会”交付排期，把已批准的四份稿件打包为一个交付 ZIP 下载，不附完整原文。')
  }
  const teamGoal='按部门团队协作流程，主持人林夏，协作人阿言、阿禾，只用本地摘录，整理行动和风险，原文如下。\n书店周六举办读书会。\n林夏周五必须核对资料来源和费用合计。\n暴雨可能影响交通。'
  async function teamDelivery() {
    await prerequisite('13/collaborate',teamGoal)
    await prerequisite('work_follow','请查出林夏已经提交、本地待验收的团队工作单，把原稿送交我确认通过。只需提交验收一次。')
  }
  if (requests.every(op=>['15/sources','15/collect'].includes(op))) await prerequisite('13/collaborate',teamGoal)
  if (prompts.every(p=>['26','27'].includes(p.module))) {
    if (prompts[0].module==='26') await teamDelivery()
    else await prerequisite('13/collaborate',teamGoal)
    if (['26/export','26/transfer'].includes(requests[0]))
      await prerequisite('26/record','保存这份已验收工作单的复盘，命名为质检流程。下次先核对来源再核对合计，交稿前查清客户引语授权。')
    if (prompts[0].module==='27') {
      await prerequisite('27/save','请在现有的内容部保存一个名叫“质检流程”的新验收清单，清单分两行写“核对来源”“核对合计”。部门流程保存后结束操作。')
      if (['27/check','27/inspect','27/save','27/disable'].includes(requests[0]))
        await prerequisite('27/attach','把质检流程的第一版绑定到刚才那份团队交付工作单上。')
      if (['27/inspect','27/save','27/disable'].includes(requests[0]))
        await prerequisite('27/check','林夏主持的工作单已绑定“质检流程”第一版。只把这张工作单的自查清单第二项勾为完成。')
      if (requests[0]==='27/disable')
        await prerequisite('27/save','修订部门的质检流程，在原来两项后增加核对日期并保存新版。')
    }
  }
  if (requests[0]==='18/print')
    await prerequisite('18/import','请直接把我附上的任务留档文本文件原样导入专业办公，只从这份附件读取，不改写也不下载。')
  if (requests[0]==='18/copy') {
    await teamDelivery()
    await prerequisite('18/list','列出专业办公里已有的文件和能复制进来的工作单材料。')
  }
  if (prompts.every(p=>p.module==='34') && ['34/candidates','34/accept','34/ignore'].includes(requests[0])) {
    assert.ok(!requests.includes('34/accept') || !requests.includes('34/ignore'),'采纳与忽略必须分别从独立交付开始。')
    await teamDelivery()
    if (!requests.includes('34/candidates'))
      await prerequisite('34/candidates','请只列出从林夏已验收的工作中提取的长期记忆候选，暂时不保存、不忽略。')
  }
  if (prompts.every(p=>p.module==='34') && ['34/search','34/read','34/extract','34/retire','34/ledger'].includes(requests[0])) {
    await prerequisite('34/save','请为林夏新增长期记忆《新款说明》，原文“退货前必须核对签收日期。”，保留九十天，全公司可读。')
    if (requests[0]==='34/ledger') await prerequisite('34/retire','停用林夏的长期记忆《新款说明》，保留停用记录。')
  }
  if (prompts.every(p=>p.module==='46')) {
    if (!requests.includes('46/evidence')) await prerequisite('46/evidence','根据“下次交稿请补齐负责人和期限”这条反馈，提取全公司的候选分工规则依据。')
    if (['46/publish','46/versions','46/switch','46/forget'].includes(requests[0])) await prerequisite('46/compare','用示例比较这项候选分工规则启用前后的效果，先不要发布。')
    if (['46/versions','46/switch','46/forget'].includes(requests[0])) await prerequisite('46/publish','在全公司发布刚才比较过的第一条分工规则。')
    if (requests[0]==='46/forget') await prerequisite('46/switch','把全公司分工规则切换为停用状态。')
  }
  if (prompts.every(p=>p.module==='58') && !requests.includes('58/convert'))
    await prerequisite('58/convert','请将“本周五完成排期。”转成名为排期的纯文本文件，写入公司桌面交付目录。')
  if (prompts.every(p=>p.module==='23')) {
    await prerequisite('25/create','用内容行业模板另开一家本机公司，叫文社')
    if (prompts.every(p=>['transfer','download'].includes(p.action))) {
      // Recreate both sides of the contract and two signed-off submissions in fresh conversations.
      const provider=()=>prerequisite('25/switch','请把当前本机公司切换到“文社”。')
      const client=()=>prerequisite('25/switch','请把当前本机公司切换到“合成组织”。')
      await prerequisite('23/post','向文社发布一条日期核查的公司间协作需求')
      await provider()
      await prerequisite('23/quote','作为承接方给日期核查合同报价十二美元，周三交稿')
      await client()
      await prerequisite('23/sign','接受文社的报价，签下日期核查合同')
      await provider()
      await prerequisite('23/deliver','文社作为承接方，给本机公司间协作合同《日期核查》交回自撰第一稿，正文请逐字使用“本周三下午五点交稿。”。')
      await client()
      await prerequisite('23/review','退回日期核查合同的第一稿，要求补上署名')
      await provider()
      await prerequisite('23/deliver','文社以承接方身份办理本机公司间协作合同《日期核查》。请交自撰第二稿。正文只用引号里的整句“文社出品，本周三下午五点交稿。”，保留中文标点和句号。')
      await client()
      await prerequisite('23/review','我方验收通过日期核查合同的第二稿')
    }
  }
  const results=[]
  for(const {module,action,goal} of prompts) {
    assert.ok(allowed.has(key({module,action})))
    if (module==='23' && action==='extract' && !requests.includes('23/grant'))
      await prerequisite('23/grant','把排期资料临时授权给日期核查合同的承接方五分钟')
    if (module==='23' && action==='review' && goal.includes('第一稿') && !requests.includes('23/deliverExtract')) {
      // A later delivery check needs two real drafts, not a second grant of the same source.
      await prerequisite('25/switch','请把当前本机公司切换到“文社”。')
      await prerequisite('23/deliver','文社作为承接方，给本机公司间协作合同《日期核查》交回自撰第一稿，正文请逐字使用“本周三下午五点交稿。”。')
    }
    if (module==='23' && ['quote','extract','deliver'].includes(action))
      await prerequisite('25/switch','请把当前本机公司切换到“文社”。')
    if (module==='23' && (action==='review' || action==='list' || (action==='sign' && !requests.includes('23/list'))))
      await prerequisite('25/switch','请把当前本机公司切换到“合成组织”。')
    if (module==='61' && action==='export') {
      await prerequisite('60/submit','请在我名下的企业组织中找到云帆，在它的分布式调度队列新增一份开放日原文摘录。任务名是“开放日”，原文为“林夏负责周三下午的开放日接待。”')
      await prerequisite('60/local','请先在我的企业账号下找到云帆组织，核对组织的分布式调度队列，让本站执行排在最前面的摘录任务。')
    }
    if (module==='22' && action==='disconnect') {
      const peer=await newWindow()
      await prerequisite('22/login','用授权栏同一个同步账号登录这台备用机，设备名为“备用机”。',peer)
    }
    if (module==='22' && action==='pull' && !prompts.some(p=>key(p)==='22/history')) {
      await prerequisite('15/add','把退货说明收录到本机知识库，题为《新款说明》，仅林夏可读。')
      await prerequisite('22/push','将当前公司已补充知识的资料上传到同步站，更新关联快照。')
    }
    if (module==='22' && action==='history') {
      const peer=await newWindow()
      await prerequisite('22/login','用授权栏已有账号登录同步站，设备名为“工作机”。',peer)
      await prerequisite('22/pull','请把同步站上合成组织的最新快照拉取为本机副本，保留云端关联。',peer)
      await prerequisite('25/switch','请切换到本机公司“合成组织”。',peer)
      await prerequisite('15/add','把退货说明收录到本机知识库，题为《新款说明》，仅林夏可读。',peer)
      await prerequisite('22/push','将当前公司已补充知识的资料上传到同步站，更新关联快照。',peer)
    }
    const op=key({module,action})
    if (op==='72/intervene' || op==='42/list') await assignWaiting()
    if ((op==='59/invite' || op==='59/removeDepartment' && !requests.includes('59/invite')) &&
        !requests.includes('59/editDepartment') && !requests.includes('59/department'))
      await prerequisite('59/department','请在同步站企业账号下的青田组织中新增一个名为“运营部”的直属部门。')
    if (op==='41/invite' || op==='59/invite') {
      guest=await newWindow(true)
      await prerequisite('22/register','我在这个同步站还没有账号，请用独立授权栏里的凭据首次注册新账号。',guest)
    }
    if (['41/decline','41/join','59/decline','59/join'].includes(op)) {
      const invitation=prompts.find(p=>p.module===module && p.action==='invite')
      assert.ok(guest && invitation)
      // A cancelled, rejected or previously accepted invitation cannot be reused.
      const previous=results.at(-1)?.action
      if (['cancelInvite','cancel','decline','leave'].includes(previous))
        await prerequisite(key(invitation),'上一次邀请已经失效了。请重新发出一份新邀请。'+invitation.goal)
    }
    const byGuest=['41/decline','41/join','41/submit','41/extract','41/submitJob','59/decline','59/join','59/leave'].includes(op)
    if (byGuest) assert.ok(guest)
    if (op==='49/receive') await authorizeDownload()
    const remote=handoff && ['22/evidence','22/approve','22/handoff'].includes(op)
    const request=text=>ask(text,{module,action},remote ? receiver : byGuest ? guest : undefined)
    let r=await request(goal)
    if (halted()) throw Error('请核对线上模型授权与可用额度。')
    if (!r.ok) {
      const text=await followUp(r)
      if (text) {
        assert.notEqual(hash(text),r.goal)
        r=await request(text)
        if (halted()) throw Error('请核对线上模型授权与可用额度。')
      }
    }
    results.push(r)
    if (!r.ok && process.env.CONSORS_LIVE_STOP_ON_FAILURE==='1') break
  }
  assert.deepEqual(results.filter(row=>!row.ok).map(key),[])
})
