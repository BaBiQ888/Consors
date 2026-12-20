import assert from 'node:assert/strict'
import { test } from 'node:test'
import { build } from 'esbuild'
import { JSDOM } from 'jsdom'
import { setTimeout as delay } from 'node:timers/promises'
import { createHandler } from '../backend/dist/http/gateway.js'
import { api } from '../shared/dist/contracts/api.js'
import { openCloud } from '../backend/dist/modules/organization/station.js'
import { workOrders } from '../backend/dist/modules/employees/application/commands.js'
import { deviceWorkGateway } from '../backend/dist/application/device-work.js'
import { call, fixture, people, settings } from './work-order-fixture.mjs'
import { load } from './load.mjs'

const local = { client: 'a'.repeat(48), company: 'venue' }
const id = 'agenda'
const order = {
  op: 'submit', id, owner: 'lin', engine: 'model', approved: true, goal: '确认开放日',
  source: '仅本单可见资料', employees: people.slice(0, 1), grants: [], limit: 5,
  routes: [{ owner: 'lin', model: settings.model, alias: settings.model,
    destination: new URL(settings.endpoint).origin }],
}

test('M99 · 同账号跨设备补料唤醒原单，冲突不覆盖，撤销登录后不能读写', async (t) => {
  const f = fixture(t, (_, { body }) => {
    const input = JSON.parse(JSON.parse(body).messages.at(-1).content)
    const evidence = input.history.findLast((e) => e.type === 'wake')
    return evidence ? call('finish', { text: evidence.text + '开放。' })
      : call('wait_for_event', { reason: '核实日期', timeoutSeconds: 60 })
  })
  f.ledger({ action: 'limit', target: '', calls: 6, usd: null })
  await f.request(order)
  const before = await f.read(([j]) => j.phase === 'listening')
  const cloud = openCloud({ path: ':memory:' })
  t.after(() => cloud.close())
  const handle = createHandler(settings, null, fetch, {}, cloud, f)
  const { origin, token } = settings
  const headers = { host: new URL(origin).host, origin, 'Content-Type': 'application/json', 'X-Consors': token }
  async function post(data, expected = 200, path = api.cloud) {
    const res = await handle(new Request(origin + path, {
      method: 'POST', headers, body: JSON.stringify(data),
    }))
    const json = await res.json()
    assert.equal(res.status, expected, JSON.stringify(json))
    return json
  }
  const invoke = async (command, status) => (await post({
    version: 1, source: 'harness', command: { ...local, ...command },
  }, status, api.agentRuntime)).receipt
  const credentials = { username: '临时展馆', password: 'test-only-passphrase' }
  const a = await post({ ...credentials, action: 'register', device: '甲' })
  const b = await post({ ...credentials, action: 'login', device: '乙' })
  const c = await post({ ...credentials, username: '另一展馆', action: 'register' })
  const [candidate] = (await invoke({ op: 'deviceCandidates' })).items
  const share = { op: 'deviceShare', id, binding: candidate.binding, session: a.session, approved: true }
  await invoke({ ...share, client: 'c'.repeat(48) }, 400)
  await invoke({ ...share, approved: false }, 400)
  const link = await invoke(share)
  assert.deepEqual(await invoke(share), link)
  await post({ action: 'handoffOwner', session: a.session }, 403)
  const list = { action: 'deviceWork', op: 'list', session: b.session }
  assert.deepEqual((await post(list)).items, [{ ...link, id }])
  assert.deepEqual((await post({ ...list, session: c.session })).items, [])
  const query = { ...list, op: 'card', handle: link.handle }
  await post({ ...query, session: c.session }, 404)
  await post({ ...query, client: local.client }, 400)
  const first = await post(query)
  assert.equal(first.wait.reason, '核实日期')
  assert.doesNotMatch(JSON.stringify(first), /仅本单|binding|session|history|source|client|profile/)
  assert.deepEqual(await post({ ...query, ifRevision: first.revision }), { unchanged: true })
  const send = { ...query, op: 'evidence', approved: true, eventId: 'day', text: '周三', revision: first.revision }
  const { wake } = before.tasks[0]
  await f.request({ op: 'wake', mode: 'quiet', id, version: wake.version, revision: wake.revision, approved: true })
  await post(send, 409)
  const latest = await post(query)
  assert.ok(latest.wait.quiet)
  assert.notEqual(latest.revision, first.revision)
  send.revision = latest.revision
  await post(send)
  await post(send, 409)
  assert.equal((await post(query)).quiet, true)
  const queued = await f.request()
  const ticket = queued.tasks[0].wake
  await f.request({ op: 'wake', mode: 'resume', id, version: ticket.version, revision: ticket.revision, approved: true })
  const after = await f.read(([j]) => j.phase === 'done')
  assert.equal(after.sessions.length, 1)
  assert.equal(after.sessions[0].id, before.sessions[0].id)
  assert.equal((await post(query)).result, '周三开放。')
  assert.equal(f.ledger().totals.used, 2)
  const devices = await post({ action: 'devices', session: a.session })
  await post({ action: 'disconnect', session: a.session, id: devices.devices.find((v) => !v.current).id })
  await post(query, 401)
  await post(send, 401)
  await post({ ...query, session: a.session, op: 'revoke', approved: true })
  await post({ ...query, session: a.session }, 404)
  assert.equal((await f.request()).tasks[0].phase, 'done')
})

function approvalFixture() {
  const pending = { id: 'call1', name: 'summarize', args: { fragment: '摘录' }, signature: 'privateSignature' }
  const root = {
    id, root: id, owner: 'lin', goal: '提炼', fingerprint: 'privateFingerprint', history: [],
    phase: 'approval', pending, engine: 'model', limit: 5, attempts: 1, updated: 1, created: 1,
  }
  const calls = []
  let reads = 0
  const employee = { request: workOrders({
    store: {
      revision: () => root.phase,
      read: () => {
        reads++
        return { tasks: [root, { ...root, id: 'external', root: 'external', openVersion: 1 }] }
      },
    },
    available: () => true,
    snapshot: ({ tasks }) => {
      assert.equal(tasks.length, 1)
      const { id, name, args } = pending
      return { tasks: [{ ...root, pending: { id, name, args, destination: { origin: 'https://example.invalid' } } }] }
    },
    runtime: { confirm(key, id, call, allow) {
      calls.push({ key, id, call, allow })
      root.phase = 'running'
      delete root.pending
    } },
  }) }
  let now = 0
  const session = 'b'.repeat(64)
  const grant = { op: 'deviceShare', id, ...local, session, approved: true }
  const station = { request: () => ({ owner: 'account' }) }
  const gateway = deviceWorkGateway(station, employee, () => now)
  const query = { action: 'deviceWork', op: 'card', session }
  return { gateway, grant, query, calls, reads: () => reads, advance() { now += 12 * 3600_000 } }
}

test('M99 · 只批准选定单的一次调用，禁止换参、换号、越过平台直接写入', async () => {
  const { gateway, grant, query, calls } = approvalFixture()
  const { items } = await gateway.local.request({ ...local, op: 'deviceCandidates' })
  assert.equal(items.length, 1)
  const { handle } = await gateway.local.request({ ...grant, binding: items[0].binding })
  const card = await gateway.cloud({ ...query, handle })
  assert.equal(card.approval.destination.origin, 'https://example.invalid')
  assert.doesNotMatch(JSON.stringify(card), /privateSignature|privateFingerprint/)
  const approve = { ...query, handle, op: 'confirm', revision: card.revision, call: card.approval.id,
    approved: true, allow: true }
  await assert.rejects(gateway.cloud({ ...approve, args: {} }), { status: 400 })
  await assert.rejects(gateway.cloud({ ...approve, call: 'different' }), { status: 409 })
  await assert.rejects(gateway.cloud({ ...approve, approved: false }), { status: 400 })
  assert.throws(() => gateway.local.request({ ...local, op: 'deviceConfirm' }))
  assert.equal(calls.length, 0)
  await gateway.cloud(approve)
  await assert.rejects(gateway.cloud(approve), { status: 409 })
  assert.deepEqual(calls, [{ key: JSON.stringify([local.client, local.company]), id, call: 'call1', allow: true }])
})

test('M99 · 到期回收、静默和草稿重核均不触发后台操作', async () => {
  const { gateway, grant, query, calls, advance } = approvalFixture()
  const { items } = await gateway.local.request({ ...local, op: 'deviceCandidates' })
  const { handle } = await gateway.local.request({ ...grant, binding: items[0].binding })
  advance()
  await assert.rejects(gateway.cloud({ ...query, handle }), { status: 404 })
  assert.deepEqual(await gateway.cloud({ ...query, op: 'list' }), { items: [] })
  assert.equal(calls.length, 0)
  const { shouldAnnounce, sameWait } = await load('frontend/modules/platform/application/deviceWork.ts')
  const draft = { handle, revision: 'old', text: '草稿' }
  const newer = { revision: 'new', wait: { quiet: false } }
  assert.equal(sameWait(draft, handle, newer), false)
  assert.equal(sameWait(draft, 'other', { ...newer, revision: draft.revision }), false)
  assert.equal(shouldAnnounce(false, draft, newer), false)
  assert.equal(shouldAnnounce(true, draft, newer), true)
  assert.equal(shouldAnnounce(true, draft, { ...newer, quiet: true }), false)
  assert.equal(shouldAnnounce(true, draft, { ...newer, wait: { quiet: true } }), false)
})

test('M99 · 同版本轮询只取索引，状态改变后重新取原单', async () => {
  const { gateway, grant, query, reads } = approvalFixture()
  const { items } = await gateway.local.request({ ...local, op: 'deviceCandidates' })
  const { handle } = await gateway.local.request({ ...grant, binding: items[0].binding })
  const card = await gateway.cloud({ ...query, handle })
  const before = reads()
  const poll = { ...query, handle, ifRevision: card.revision }
  assert.deepEqual(await gateway.cloud(poll), { unchanged: true })
  assert.equal(reads(), before)
  await gateway.cloud({ ...query, handle, op: 'confirm', revision: card.revision, call: card.approval.id,
    approved: true, allow: true })
  assert.notEqual((await gateway.cloud(poll)).revision, card.revision)
  assert.equal(reads(), before + 2)
})

test('M99 · 跨页面撤销后刷新原单或列表，清除旧交接内容和授权提示', async t => {
  const original = fixture(t, () => call('finish', { text: '周三开馆。' }))
  original.ledger({ action: 'limit', target: '', calls: 3, usd: null })
  await original.request(order)
  await original.read(([job]) => job.phase === 'done')
  const cloud = openCloud({ path: ':memory:' })
  t.after(() => cloud.close())
  const { origin } = settings
  const handle = createHandler(settings, '<html><head></head><body><main></main></body></html>', fetch, {}, cloud, original)
  const page = await (await handle(new Request(origin, { headers: { host: new URL(origin).host } }))).text()
  const bundle = await build({
    stdin: { loader: 'tsx', resolveDir: process.cwd(), contents: `
      import { createRoot } from 'react-dom/client'
      import Panel from './frontend/modules/platform/views/CloudPanel'
      import { setSession } from './frontend/modules/platform/application/cloud'
      import { makeCompany } from './shared/domain/office/model'
      setSession(window.context)
      const c = makeCompany('临时办公室', true)
      c.id = window.company
      createRoot(document.querySelector('main')).render(<Panel c={c} notify={()=>{}} canWrite={()=>true} />)
    ` },
    write: false, bundle: true, format: 'iife', jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"production"' },
  })
  async function open(action, company, client) {
    const w = new JSDOM(page, { url: origin, runScripts: 'outside-only', pretendToBeVisual: true }).window
    t.after(() => w.close())
    const context = await cloud.request({ action, username: '展馆同事', password: 'temporary-test-pass', device: company })
    Object.assign(w, { company, context, TextEncoder, TextDecoder, structuredClone,
      fetch(path, init) {
        assert.ok([api.cloud, api.harness, api.agentRuntime].includes(path))
        return handle(new Request(origin + path, {
          method: init.method, body: init.body, headers: { ...init.headers, origin, host: new URL(origin).host },
        }))
      },
    })
    w.localStorage.setItem('consors:duty:v1', client)
    w.eval(bundle.outputFiles[0].text)
    const panel = () => w.document.querySelector('[aria-label="跨设备工作台"]')
    async function until(predicate) {
      for (let i = 0; i < 160; i++) {
        await delay(15)
        if (panel() && predicate(panel())) return
      }
      assert.fail('面板状态未更新 ' + (panel()?.textContent || '').slice(0, 350))
    }
    const button = name => Array.from(panel().querySelectorAll('button')).find(b => b.textContent.includes(name) && !b.disabled)
    async function click(name) {
      await until(() => button(name))
      button(name).click()
    }
    return { w, click, until, panel }
  }
  const a = await open('register', local.company, local.client)
  await a.click('选择本机工单')
  await a.until(p => p.querySelectorAll('option').length === 2)
  const select = a.panel().querySelector('select')
  select.selectedIndex = 1
  select.dispatchEvent(new a.w.Event('change', { bubbles: true }))
  await a.click('确认授权给')
  await a.until(p => p.textContent.includes('已授权'))
  const b = await open('login', 'second', 'b'.repeat(48))
  await b.click('查看账号交接单')
  await b.click('查看进度')
  await b.until(p => p.textContent.includes('周三开馆。'))
  assert.ok(!b.panel().textContent.includes(order.source))
  await a.click('查看进度')
  await a.until(p => p.textContent.includes('周三开馆。'))
  const c = await open('login', 'third', 'c'.repeat(48))
  await c.click('查看账号交接单')
  await c.click('撤销交接')
  await c.until(p => p.textContent.includes('已撤销交接'))
  await a.click('刷新原单')
  await a.until(p => p.querySelector('[role="alert"]'))
  assert.doesNotMatch(a.panel().textContent, /已授权，|周三开馆。/)
  await b.click('查看账号交接单')
  await b.until(p => p.textContent.includes('上一份交接已失效'))
  assert.ok(!b.panel().textContent.includes('周三开馆。'))
})
