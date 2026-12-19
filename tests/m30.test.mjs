import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { setTimeout as wait } from 'node:timers/promises'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { run, html } from './browser-fixture.mjs'
import { config, createHandler, httpListener } from '../backend/dist/http/gateway.js'
import {createSessions,spaceOf} from '../backend/dist/modules/employees/application/sessions.js'
import {open72} from '../backend/dist/modules/employees/application/recovery.js'
import { openDuty } from '../backend/dist/modules/workforce/application/duty.js'
import { load } from './load.mjs'

const { checkTicket, checkModel, report, steps, cost } = await load('shared/domain/quality/modelCheck.ts')
const client = 'a'.repeat(48)
const approval = {
  company: 'business',
  owner: 'person',
  authorized: true,
  model: 'test-model',
  profile: {
    model: '',
    tools: ['draft_markdown', 'cite_lines', 'plan_team'],
    system: '员工保密说明',
  },
  step: 'draft',
}

async function listen(t, handler) {
  const server = createServer(handler)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    server.close()
    server.closeAllConnections()
  })
  return 'http://127.0.0.1:' + server.address().port
}

async function upstream(t) {
  const requests = []
  const state = { mode: 'pass', requests }
  const origin = await listen(t, async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    const payload = JSON.parse(body)
    requests.push({ url: req.url, auth: req.headers.authorization, payload })
    res.setHeader('Content-Type', 'application/json')
    if (state.mode === 'unauthorized') {
      res.writeHead(401)
      res.end('do-not-leak-provider-body')
      return
    }
    const call = (name, args) => ({
      type: 'function',
      function: { name, arguments: JSON.stringify(args) },
    })
    let message
    if (payload.tools) {
      const { source } = JSON.parse(payload.messages[1].content)
      const known = source[0].lines.length === 3
      const response =
        state.mode === 'wrong-line'
          ? call('cite_lines', { lines: ['1:1'] })
          : known
            ? call('cite_lines', { lines: ['1:3'] })
            : call('request_material', { reason: 'missing' })
      message = { tool_calls: [response] }
    } else
      message = {
        content:
          state.mode === 'empty'
            ? ''
            : state.mode === 'wrong-draft'
              ? '明日见'
              : '周五请到白塔展厅参加开放日。',
      }
    res.end(
      JSON.stringify({
        choices: [{ finish_reason: payload.tools ? 'tool_calls' : 'stop', message }],
        ...(state.mode === 'unknown'
          ? {}
          : { usage: { prompt_tokens: 101, completion_tokens: 5 } }),
      }),
    )
  })
  return Object.assign(state, {
    origin,
    env: {
      CONSORS_BASE_URL: origin + '/v1',
      CONSORS_MODEL: approval.model,
      CONSORS_API_KEY: 'fake-local-test-key',
      CONSORS_INPUT_PER_MILLION: '2',
      CONSORS_OUTPUT_PER_MILLION: '3',
    },
  })
}

function worker(t, upstreamServer, calls = 8, usd = null, prices = [2, 3]) {
  const settings = config(upstreamServer.env)
  const db = openDuty({ path: ':memory:', settings, prices })
  t.after(() => db.close())
  const request = async (command) => db.request({ client, company: approval.company, ...command })
  db.request({ client, company: approval.company, action: 'limit', target: '', calls, usd })
  const probe = (step = 'draft') =>
    checkModel({ ...approval, step }, request, new AbortController().signal)
  return { probe, request }
}

test('M30 · fixed sample, no employee prompt or extra tools, fresh one-shot approval and permission checks', () => {
  const ticket = checkTicket(approval)
  assert.equal(ticket.profile.system, '')
  assert.deepEqual(ticket.profile.tools, ['draft_markdown'])
  assert.notEqual(checkTicket(approval).id, ticket.id)
  assert.throws(() => checkTicket({ ...approval, authorized: false }), /授权/)
  assert.throws(() => checkTicket({ ...approval, step: 'constructor' }), /重新选择/)
  assert.throws(
    () => checkTicket({ ...approval, profile: { ...approval.profile, model: null } }),
    /仅允许/,
  )
  assert.throws(
    () => checkTicket({ ...approval, profile: { ...approval.profile, model: 'another' } }),
    /变更/,
  )
  assert.throws(
    () =>
      checkTicket({
        ...approval,
        step: 'missing',
        profile: { ...approval.profile, tools: ['draft_markdown'] },
      }),
    /核查/,
  )
})

test('M30 · Pi and SQLite use an HTTP model, require missing evidence then check the exact supplemented line, reconcile usage and cost', async (t) => {
  const up = await upstream(t)
  const { probe, request } = worker(t, up, 3)
  const results = []
  for (const step of steps) results.push(await probe(step))
  assert.deepEqual(
    results.map((x) => x.status),
    ['done', 'needsInput', 'done'],
  )
  assert.ok(
    results.every((x) => x.passed && x.input === 101 && x.output === 5 && x.estimate === 217),
  )
  assert.match(results[2].preview, /第 3 行/)
  assert.equal(up.requests.length, 3)
  for (const { url, auth, payload } of up.requests) {
    assert.equal(url, '/v1/chat/completions')
    assert.equal(auth, 'Bearer fake-local-test-key')
    assert.equal(payload.model, 'test-model')
    assert.doesNotMatch(JSON.stringify(payload), /员工保密说明|business|fake-local-test-key/)
  }
  assert.ok(!up.requests[0].payload.tools)
  assert.equal(up.requests[1].payload.tool_choice, 'required')
  const sources = up.requests
    .slice(1)
    .map((row) => JSON.parse(row.payload.messages[1].content).source[0].lines)
  assert.equal(sources[0].length, 2)
  assert.equal(sources[1][2][0], '1:3')
  assert.equal((await probe()).status, 'budget')
  assert.equal(up.requests.length, 3)
  const ids = results.map((x) => x.id)
  const snapshot = await request({ action: 'sync', pending: ids })
  assert.equal(snapshot.totals.used, 3)
  assert.ok(snapshot.jobs.every((r) => !r.result))
  assert.equal(snapshot.totals.amount, 651)
  assert.equal(cost(results[0]), '估算 $0.000217')
  assert.equal(cost({ ...results[0], actual: 0 }), '已核 $0.000000')
  assert.doesNotMatch(
    report(results),
    /白塔展厅|人 18 元|person|fake-local-test-key|http|员工保密说明/,
  )
})

test('M30 · 固定样例只复用员工身份，单票请求不携带个人偏好、真实资料与其他回执', async t=>{
 const up=await upstream(t)
 const settings=config(up.env)
 const store=open72(':memory:')
 const rows=store.sessionStore
 const sessions=createSessions(rows)
 const space=spaceOf(JSON.stringify([client,approval.company]))
 const person=rows.advance(space,approval.owner,'reply')
 rows.updatePreference(space,{...person,preference:'验收不应外发的口头禅'})
 const db=openDuty({path:':memory:',settings,sessions})
 t.after(()=>{ db.close(); sessions.close(); store.close() })
 const req=async cmd=>db.request({client,company:approval.company,...cmd})
 await req({action:'limit',target:'',calls:2,usd:null})
 const check=await checkModel(approval,async command=>{
   const reply=await req({...command,view:'receipt'})
   assert.deepEqual(Object.keys(reply),['jobs'])
   return reply
 },new AbortController().signal)
 assert.equal(check.passed,true)
 assert.equal(up.requests.length,1)
 assert.doesNotMatch(JSON.stringify(up.requests[0].payload),/口头禅|员工保密说明/)
 assert.equal(rows.get(space,approval.owner).id,person.id)
 assert.equal(rows.get(space,approval.owner).turns,2)
})

test('M30 · unknown prices and exhausted monetary caps refuse admission and never leave a resumable job', async (t) => {
  const up = await upstream(t)
  for (const prices of [null, [2, 3]]) {
    const { probe, request } = worker(t, up, 5, 1, prices)
    const r = await probe()
    assert.equal(r.called, false)
    assert.equal(r.passed, false)
    assert.equal(r.status, 'budget')
    assert.equal(cost(r), '未调用')
    assert.equal((await request({ action: 'sync' })).jobs[0].status, 'cancelled')
  }
  assert.equal(up.requests.length, 0)
})

test('M30 · HTTP 401, empty output, wrong facts and irrelevant cites do not pass; missing metadata stays unknown', async (t) => {
  const up = await upstream(t)
  const { probe } = worker(t, up)
  for (const mode of ['unauthorized', 'empty', 'wrong-draft', 'wrong-line']) {
    up.mode = mode
    const result = await probe(mode === 'wrong-line' ? 'verify' : 'draft')
    assert.equal(result.passed, false)
    assert.doesNotMatch(JSON.stringify(result), /do-not-leak|fake-local-test-key/)
    if (mode === 'unauthorized') assert.match(result.detail, /密钥/)
    if (mode === 'empty') assert.equal(result.estimate, 217)
  }
  up.mode = 'unknown'
  const r = await probe()
  assert.ok(r.passed)
  assert.equal(r.estimate, null)
  assert.equal(r.input, null)
  assert.equal(cost(r), '费用未知')
  assert.equal(up.requests.length, 5)
})

test('M30 · late or mismatched receipt, cancellation and dropped response do not retry generation', async () => {
  for (const mode of ['foreign', 'abort', 'lost']) {
    const controller = new AbortController()
    const issued = []
    await assert.rejects(
      checkModel(
        approval,
        async (cmd) => {
          issued.push(cmd.action)
          if (cmd.action === 'stop') return { jobs: [] }
          if (mode === 'abort') controller.abort()
          if (mode === 'lost') throw Error('lost')
          return { jobs: [{ ...cmd.ticket, owner: 'foreign' }] }
        },
        controller.signal,
      ),
      /已停止|无关|lost/,
    )
    assert.deepEqual(issued, ['submit', 'stop'])
  }
})

test('M30 · command line defaults to zero requests and refuses destination mismatch or unbounded remote calls', async (t) => {
  const up = await upstream(t)
  const cli = (args, env = {}) =>
    promisify(execFile)(process.execPath, ['scripts/m30-check.mjs', ...args], {
      env: { ...up.env, ...env },
    })
  const dry = await cli([])
  assert.equal(JSON.parse(dry.stdout).calls, 0)
  await assert.rejects(cli(['--case=draft', '--send-to=https://wrong.invalid']), /目的地/)
  await assert.rejects(
    cli(['--case=draft', '--send-to=https://example.invalid'], {
      CONSORS_BASE_URL: 'https://example.invalid/v1',
    }),
    /上限/,
  )
  await assert.rejects(cli(['--case=draft', '--send-to=' + up.origin, '--max-usd=0']), /预算/)
  assert.equal(up.requests.length, 0)
  const { stdout, stderr } = await cli(['--case=all', '--send-to=' + up.origin, '--max-usd=1'])
  const result = JSON.parse(stdout)
  assert.equal(result.results.length, 3)
  assert.ok(result.results.every((x) => x.passed))
  assert.doesNotMatch(stdout + stderr, /fake-local-test-key|白塔展厅|门票为/)
  assert.equal(up.requests.length, 3)
})

async function until(check) {
  for (let i = 0; i < 140; i++) {
    if (check()) return
    await wait(25)
  }
  assert.fail('模型验收面板长时间未更新')
}

test('M30 · packaged offline panel previews only; service panel checks permission and confirms each request over loopback HTTP', async (t) => {
  const offline = await run(t)
  await offline.click('经营工作台', 'nav button')
  offline.d.querySelector('[data-module="30"]').click()
  await wait(40)
  assert.match(offline.d.querySelector('.m30').textContent, /本机服务打开/)
  assert.equal(offline.all('.m30 input').length, 0)

  const up = await upstream(t)
  const settings = config(up.env)
  const db = openDuty({ path: ':memory:', settings, prices: [2, 3] })
  t.after(() => db.close())
  let handle
  const origin = await listen(t, (req, res) => handle(req, res))
  settings.origin = origin
  handle = httpListener(createHandler(settings, html, fetch, db), settings)
  const initial = offline.state()
  const c = initial.companies[0]
  c.staff[0].agent = { ...approval.profile }
  c.staff[1].agent = { ...approval.profile, model: null }
  db.request({ action: 'limit', target: '', company: c.id, client, calls: 3, usd: 100000 })
  const bridge = {
    client,
    html: await (await fetch(origin + '/')).text(),
    fetch: (route, options) =>
      fetch(origin + route, { ...options, headers: { ...options.headers, origin } }),
  }
  const ui = await run(t, initial, bridge)
  await ui.click('经营工作台', 'nav button')
  ui.d.querySelector('[data-module="30"]').click()
  const checkbox = () => ui.d.querySelector('.m30 input[type="checkbox"]')
  const button = '.m30 button'
  await until(() => checkbox())
  assert.equal(ui.btn('运行本项', button).disabled, true)
  checkbox().click()
  await wait(32)
  await ui.click('缺资料求助', button)
  assert.equal(checkbox().checked, false)
  const person = ui.d.querySelector('[aria-label="验收员工"]')
  person.value = c.staff[1].id
  person.dispatchEvent(new ui.w.Event('change', { bubbles: true }))
  await until(
    () =>
      !checkbox() && ui.d.querySelector('.m30 .ws-alert')?.textContent.includes('仅允许本地处理'),
  )
  assert.equal(up.requests.length, 0)
  person.value = c.staff[0].id
  person.dispatchEvent(new ui.w.Event('change', { bubbles: true }))
  await wait(32)
  await ui.click('撰写通知', button)
  for (let n = 1; n <= 3; n++) {
    assert.equal(checkbox().checked, false)
    checkbox().click()
    await wait(28)
    const b = ui.btn('运行本项', button)
    assert.equal(b.disabled, false)
    b.click()
    b.click()
    await until(() => ui.all('.m30-pass').length === n)
    await until(() => ui.company().duty?.ledger?.totals?.used === n)
    assert.equal(up.requests.length, n)
  }
  assert.equal(ui.company().tasks.length, 0)
  // The persisted ledger and the React commit can land in different turns.
  // Check the rendered cap as well. Never diff a circular jsdom control.
  await until(
    () => !checkbox() && ui.d.querySelector('.m30 .ws-alert')?.textContent.includes('调用额度不足'),
  )
  assert.doesNotMatch(ui.d.querySelector('.m30').textContent, /fake-local-test-key|员工保密说明/)
  await ui.click('下载验收记录', button)
  const content = await ui.downloads[0].blob.text()
  assert.equal(JSON.parse(content).results.length, 3)
  assert.doesNotMatch(content, /白塔展厅|员工保密说明|fake-local-test-key/)

  // Another tab commits after approval but before dispatch. No stale tab may
  // consume the extra slot, even without receiving a storage event.
  db.request({ action: 'limit', target: '', company: c.id, client, calls: 4, usd: 100000 })
  const stale = await run(t, initial, bridge)
  await stale.click('经营工作台', 'nav button')
  stale.d.querySelector('[data-module="30"]').click()
  await until(() => stale.d.querySelector('.m30 input[type="checkbox"]'))
  stale.d.querySelector('.m30 input[type="checkbox"]').click()
  await wait(35)
  const runButton = stale.btn('运行本项', button)
  assert.equal(runButton.disabled, false)
  const saved = stale.state()
  saved.companies[0].name = '其他窗口的公司'
  stale.w.localStorage.setItem('consors:workspaces:v1', JSON.stringify(saved))
  runButton.click()
  await wait(100)
  assert.equal(stale.company().name, '其他窗口的公司')
  assert.equal(up.requests.length, 3)
  assert.equal(db.request({ client, company: c.id, action: 'sync' }).jobs.length, 3)
})
