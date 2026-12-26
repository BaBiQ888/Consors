import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { build } from 'esbuild'
import { JSDOM, VirtualConsole } from 'jsdom'
import { openCloudJobs } from '../backend/dist/modules/organization/application/jobs.js'
import { openHub } from '../backend/dist/modules/organization/application/hub.js'
import { cloudSettings } from '../backend/dist/bootstrap/station-settings.js'
import { createHandler, httpListener } from '../backend/dist/http/gateway.js'
import { checkJobs } from '../scripts/m40-check.mjs'

const mainId = 'a'.repeat(32)
const req = (op, id = mainId) => ({
  action: 'jobs',
  op,
  session: 'page',
  ...(op === 'list' ? {} : { id }),
  ...(['stop', 'delete'].includes(op) ? { confirmed: true } : {}),
})
const create = (options = {}) => ({
  ...req('create'),
  title: '展览安排',
  goal: '林夏负责什么',
  text: '开放日安排在下周五。\n林夏负责周三前提交到访名单。\n展台布置有延期风险。',
  confirmed: true,
  delay: 0,
  ...options,
})
const fault = (status) => ({ name: 'CloudError', status })
function queue(t, validate, path = ':memory:', timer = { now: 1800000000000 }) {
  const db = new DatabaseSync(path)
  db.exec(
    "CREATE TABLE IF NOT EXISTS cloud_users(id TEXT PRIMARY KEY); INSERT OR IGNORE INTO cloud_users VALUES('alice'),('bob')",
  )
  const q = openCloudJobs(db, () => timer.now, validate)
  const call = (data, owner = 'alice') => q.request(data, owner)
  let closed = false
  const close = () => {
    if (!closed) {
      closed = true
      q.close()
      db.close()
    }
  }
  t.after(close)
  return { db, q, call, timer, close }
}

test('M40 · account isolation, real Pi output, minimal events and retry after disconnection', async (t) => {
  const { q, db, call } = queue(t)
  const original = call(create())
  assert.equal(original.job.status, 'queued')
  assert.deepEqual(call({ ...create(), session: 'another' }), original)
  assert.throws(() => call(create({ goal: '不同目标' })), fault(409))
  assert.throws(() => call(req('delete')), fault(409))
  for (const op of ['get', 'stop', 'delete']) assert.throws(() => call(req(op), 'bob'), fault(404))
  assert.deepEqual(call(req('list'), 'bob').items, [])
  assert.deepEqual(q.notifications('alice'), [])
  const flight = q.tick()
  assert.equal(call(req('get')).job.status, 'running')
  await Promise.all([q.tick(), flight])
  const { job } = call(req('get'))
  assert.equal(job.status, 'done')
  assert.match(job.body, /林夏负责周三前提交到访名单。 〔第 2 行〕/)
  assert.match(job.body, /延期风险/)
  assert.equal(db.prepare('SELECT input FROM m40_jobs').get().input, null)
  assert.deepEqual(call(create()).job, job)
  assert.deepEqual(
    call(req('list')).items.map((x) => x.id),
    [mainId],
  )
  assert.doesNotMatch(JSON.stringify(call(req('list'))), /到访名单|body|signature|session/)
  assert.throws(() => call(req('stop')), fault(409))
  const notices = q.notifications('alice')
  assert.equal(notices.length, 1)
  assert.equal(notices[0].target, mainId)
  assert.doesNotMatch(JSON.stringify(notices), /展览|林夏|名单|alice/)
  assert.deepEqual(q.notifications('bob'), [])
  assert.deepEqual(call(create(), 'bob').job.status, 'queued')
  await q.tick()
  assert.deepEqual(q.notifications('alice'), notices)
  assert.deepEqual(call(req('delete')), { deleted: true })
  assert.throws(() => call(req('get')), fault(404))
  assert.throws(() => call(create()), fault(409))
  assert.deepEqual(q.notifications('alice'), [])
  assert.doesNotMatch(
    JSON.stringify(db.prepare("SELECT * FROM m40_jobs WHERE owner='alice'").get()),
    /林夏|展览|到访/,
  )
  assert.equal(call(req('get'), 'bob').job.body, job.body)
})

test('M40 · scheduled and running cancellations, failure and independent cleanup', async (t) => {
  const { q, db, call, timer } = queue(t)
  call(create({ delay: 60 }))
  assert.throws(() => call({ ...req('stop'), confirmed: 1 }), fault(400))
  assert.equal(call(req('stop')).job.status, 'stopped')
  assert.equal(call(req('stop')).job.status, 'stopped')
  const other = 'b'.repeat(32)
  call(create({ id: other }))
  const work = q.tick()
  assert.equal(call(req('get', other)).job.status, 'running')
  call(req('stop', other))
  await work
  timer.now += 62000
  call(create({ text: '# 标题', id: 'c'.repeat(32) }))
  await q.tick()
  assert.deepEqual(
    call(req('list')).items.map((x) => x.status),
    ['failed', 'stopped', 'stopped'],
  )
  assert.equal(q.notifications('alice')[0].level, 'warning')
  assert.equal(
    db.prepare('SELECT count(*) n FROM m40_jobs WHERE input IS NOT NULL OR body IS NOT NULL').get()
      .n,
    0,
  )
  assert.deepEqual(q.health(), { service: 'cloud-jobs', version: 1, ready: true })
  timer.now += 16000
  assert.equal(q.health().ready, false)
})

test('M40 · due times survive restart, atomic claims fence concurrent workers and recover abandoned work', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'consors-m40-'))
  const path = join(dir, 'queue.sqlite')
  const timer = { now: 1800000000000 }
  const setup = () => queue(t, undefined, path, timer)
  try {
    const a = setup()
    assert.equal(a.call(create({ delay: 60 })).job.due, timer.now + 60000)
    a.close()
    const b = setup(),
      c = setup()
    timer.now += 59999
    await b.q.tick()
    assert.equal(c.call(req('get')).job.status, 'queued')
    timer.now++
    const first = b.q.tick()
    const lease = () => c.db.prepare('SELECT lease FROM m40_jobs').get().lease
    const original = lease()
    assert.ok(original)
    const second = c.q.tick()
    assert.equal(lease(), original)
    b.close()
    assert.equal(c.call(req('get')).job.status, 'queued')
    await Promise.all([first, second])
    const d = setup()
    const old = c.q.tick()
    const stale = lease()
    timer.now += 30001
    const recovery = d.q.tick()
    const current = lease()
    assert.ok(current && stale !== current)
    await Promise.all([old, recovery])
    assert.equal(c.call(req('get')).job.status, 'done')
    assert.equal(d.q.notifications('alice').length, 1)
    const before = c.call(req('get'))
    timer.now += 86400000
    await d.q.tick()
    assert.deepEqual(c.call(req('get')), before)
    c.close()
    d.close()
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('M40 · exact request allowlist, explicit consent and current workspace authority', (t) => {
  const ref = { id: 'e'.repeat(32), version: 3 }
  const { q, db, call } = queue(t, (conn, user, source) => {
    assert.equal(conn, db)
    assert.equal(user, 'alice')
    if (source.version !== 3) throw Object.assign(Error('版本已变更'), fault(409))
  })
  for (const changes of [
    { confirmed: false },
    { confirmed: 1 },
    { id: 'bad' },
    { goal: 'x'.repeat(301) },
    { title: 'x'.repeat(151) },
    { title: 'x\ny' },
    { text: ' ' },
    { text: 'x'.repeat(12001) },
    { text: 'x\0y' },
    { text: 'x\uD800' },
    { delay: 30 },
    { delay: '0' },
    { command: 'command' },
    { engine: 'model' },
    { owner: 'bob' },
    { tools: [] },
    { workspaceRef: null },
    { workspaceRef: { ...ref, version: -1 } },
    { workspaceRef: { ...ref, owner: 'bob' } },
  ])
    assert.throws(() => call(create(changes)), fault(400))
  assert.throws(() => call(create({ workspaceRef: { ...ref, version: 2 } })), fault(409))
  assert.deepEqual(call(req('list')).items, [])
  assert.deepEqual(call(create({ workspaceRef: ref })).job.workspaceRef, ref)
  assert.throws(() => call(create({ workspaceRef: undefined })), fault(409))
  q.close()
  assert.throws(() => call(req('get')), fault(503))
})

test('M40 · owner quotas count deleted requests and release after the rolling deadline', async (t) => {
  const { call, timer, q } = queue(t)
  const id = (i) => i.toString(16).padStart(32, '0')
  for (let i = 0; i < 8; i++) call(create({ id: id(i) }))
  assert.throws(() => call(create()), fault(429))
  await q.tick()
  for (let i = 8; i < 60; i++) {
    call(create({ id: id(i) }))
    call(req('stop', id(i)))
    call(req('delete', id(i)))
  }
  assert.throws(() => call(create()), fault(429))
  assert.equal(call(create(), 'bob').job.status, 'queued')
  timer.now += 86400000
  for (let i = 60; i < 132; i++) {
    if (i === 120) timer.now += 86400000
    call(create({ id: id(i) }))
    call(req('stop', id(i)))
  }
  assert.equal(call(req('list')).items.length, 80)
  assert.throws(() => call(create()), fault(429))
})

test('M40 · 自检途中站点重启，旧连接码不能搭配新队列通过', async (t) => {
  const server = createServer()
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const port = server.address().port
  t.after(() => new Promise((resolve) => server.close(resolve)))
  function station() {
    const hub = openHub({ path: ':memory:' })
    t.after(() => hub.close())
    const cfg = cloudSettings({ CONSORS_CLOUD_PORT: String(port) })
    return httpListener(createHandler(cfg, '<html><head></head></html>', fetch, undefined, hub), cfg)
  }
  const first = station(), second = station()
  let pages = 0, requests = 0
  server.on('request', (req, res) => {
    if (req.method === 'GET') pages++
    const listener = requests++ < 2 ? first : second
    return listener(req, res)
  })
  await assert.rejects(checkJobs(port), /队列未就绪/)
  assert.equal(pages, 1)
  assert.equal((await checkJobs(port)).ready, true)
  assert.equal(pages, 2)
})

test('M40 · isolated HTTP station self-check, unattended execution after logout and second-device delivery', async (t) => {
  const server = createServer()
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const port = server.address().port
  const cfg = cloudSettings({ CONSORS_CLOUD_PORT: String(port) })
  let now = Date.now()
  const hub = openHub({ path: ':memory:', clock: () => now })
  const handler = createHandler(
    cfg,
    '<html><head></head></html>',
    () => assert.fail('no external transport'),
    undefined,
    hub,
  )
  server.on('request', httpListener(handler, cfg))
  t.after(async () => {
    server.closeIdleConnections()
    await new Promise((resolve) => server.close(resolve))
    hub.close()
  })
  assert.equal((await checkJobs(port)).ready, true)
  await assert.rejects(checkJobs('4400/'), /端口/)
  const post = async (data, status = 200, path = '/api/cloud') => {
    const result = await fetch(cfg.origin + path, {
      method: 'POST',
      headers: { Origin: cfg.origin, 'Content-Type': 'application/json', 'X-Consors': cfg.token },
      body: JSON.stringify(data),
      redirect: 'error',
    })
    assert.equal(result.status, status, path + ' ' + data.action)
    return result.json().catch(() => null)
  }
  assert.deepEqual(await post({ action: 'jobsHealth' }), {
    service: 'cloud-jobs',
    version: 1,
    ready: true,
  })
  for (const route of ['tools', 'generate', 'embeddings', 'duty', 'browser', 'apps'])
    await post({}, 404, '/api/' + route)
  await post(req('list'), 401)
  const creds = { username: '清泉', password: 'temporary-m40-fixture' }
  const desk = await post({ action: 'register', ...creds })
  const paper = create({ session: desk.session, delay: 60 })
  assert.equal((await post(paper)).job.status, 'queued')
  const scheduled = create({ session: desk.session, id: 'd'.repeat(32), delay: 3600 })
  assert.equal((await post(scheduled)).job.status, 'queued')
  await post({ action: 'logout', session: desk.session })
  await post(paper, 401)
  now += 60000
  // No client, request or manual tick during processing.
  await wait(1350)
  const { session } = await post({ action: 'login', ...creds })
  const { job } = await post({ ...req('get'), session })
  assert.match(job.body, /林夏/)
  const { items } = await post({ action: 'inbox', session })
  assert.equal(items[0].module, 40)
  assert.equal(items[0].target, job.id)
  assert.doesNotMatch(JSON.stringify(items), /林夏|展台/)
  const other = await post({ action: 'register', ...creds, username: '另一个人' })
  await post({ ...req('get'), session: other.session }, 404)
  const stop = req('stop', scheduled.id)
  await post({ ...stop, session: other.session }, 404)
  assert.equal((await post({ ...req('get', scheduled.id), session })).job.status, 'queued')
  assert.equal((await post({ ...stop, session })).job.status, 'stopped')
  const reopened = await post({ action: 'login', ...creds })
  const saved = await post({ ...req('get', scheduled.id), session: reopened.session })
  assert.equal(saved.job.status, 'stopped')
  assert.equal(saved.job.body, undefined)
  await post({ ...req('get'), session, owner: other.username }, 400)
  assert.deepEqual((await post({ action: 'inbox', session: other.session })).items, [])
})

test('M40 · consent belongs to exact draft, handoff keeps version, inbox navigation and two-stage delete', async (t) => {
  const ref = { id: '7'.repeat(32), version: 2 }
  const { call, q } = queue(t, (_, owner, x) => {
    assert.equal(owner, 'alice')
    assert.deepEqual(x, ref)
  })
  const app = await build({
    stdin: {
      loader: 'tsx',
      resolveDir: process.cwd(),
      contents: `
        import {createRoot} from 'react-dom/client'
        import Panel from './frontend/modules/platform/views/CloudTasksPanel'
        import {setSession} from './frontend/modules/platform/application/cloud'
        const root=createRoot(document.querySelector('main'))
        let seq=0
        window.login=()=>setSession({username:'alice',session:'page',expires:Date.now()+120000})
        window.display=seed=>root.render(<Panel key={seq++} c={{id:'guest'}} seed={seed}
          navigate={n=>window.nav=n} share={(...args)=>window.shared=args}
          canWrite={()=>!window.stale}/>)
        window.display()
      `,
    },
    write: false,
    bundle: true,
    format: 'iife',
    jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"production"' },
  })
  const errors = [],
    requests = []
  const dom = new JSDOM('<meta name="consors-cloud" data-token="fixture"><main></main>', {
    url: 'http://127.0.0.1:4400/',
    runScripts: 'outside-only',
    pretendToBeVisual: true,
    virtualConsole: new VirtualConsole().on('jsdomError', (e) => errors.push(e.message)),
  })
  const w = dom.window,
    d = w.document
  t.after(() => {
    w.close()
    assert.deepEqual(errors, [])
  })
  Object.assign(w, {
    TextEncoder,
    TextDecoder,
    AbortController,
    AbortSignal,
    structuredClone,
    fetch: async (path, options) => {
      assert.equal(path, '/api/cloud')
      const data = JSON.parse(options.body)
      requests.push(data)
      assert.equal(data.session, 'page')
      try {
        return Response.json(call(data))
      } catch (e) {
        return Response.json({ error: e.message }, { status: e.status })
      }
    },
  })
  const button = (name) =>
    [...d.querySelectorAll('button')].find((b) => b.textContent.trim() === name)
  const field = (name) => d.querySelector('[aria-label="' + name + '"]')
  const until = async (test) => {
    for (let i = 0; i < 200; i++) {
      await wait(15)
      if (test()) return
    }
    assert.fail('页面无响应 ' + d.body.textContent.slice(-150) + ' ' + errors)
  }
  const ready = () => until(() => d.querySelector('.m40[aria-busy=false]'))
  const click = async (el) => {
    const target = typeof el === 'string' ? button(el) : el
    assert.ok(target && !target.disabled, '不可用 ' + el)
    target.click()
    await ready()
  }
  w.eval(app.outputFiles[0].text)
  await until(() => button('前往云端同步'))
  button('前往云端同步').click()
  assert.equal(w.nav, 22)
  assert.deepEqual(requests, [])
  w.login()
  w.display({ name: '展览', text: create().text, goal: '展台风险', workspaceRef: ref })
  await until(() => requests.length > 0)
  await ready()
  const send = '确认提交到云端',
    consent = '授权云端任务'
  assert.equal(field('云端任务原文').value, create().text)
  assert.equal(button(send).disabled, true)
  await click(field(consent))
  assert.equal(button(send).disabled, false)
  const choose = field('执行时间')
  choose.value = '60'
  choose.dispatchEvent(new w.Event('change', { bubbles: true }))
  await ready()
  assert.equal(field(consent).checked, false)
  assert.equal(button(send).disabled, true)
  choose.value = '0'
  choose.dispatchEvent(new w.Event('change', { bubbles: true }))
  await ready()
  w.stale = true
  await click(field(consent))
  await click(send)
  assert.match(d.body.textContent, /不能保存/)
  assert.equal(requests.filter((r) => r.op === 'create').length, 0)
  w.stale = false
  await click(field(consent))
  await click(send)
  const [sent] = requests.filter((r) => r.op === 'create')
  assert.deepEqual(sent.workspaceRef, ref)
  assert.equal(sent.confirmed, true)
  assert.ok(button('停止任务'))
  await q.tick()
  await click('刷新任务')
  await click('转交多人协作')
  assert.equal(w.shared[0], 41)
  assert.match(w.shared[2], /延期风险/)
  assert.deepEqual(structuredClone(w.shared[4]), ref)
  await click('转交专业办公')
  assert.equal(w.shared[0], 18)
  call(create())
  w.display({ name: '消息定位', text: sent.id })
  await until(() => d.querySelector('article b')?.textContent === '展览' && d.querySelector('pre'))
  await click('删除记录')
  assert.equal(call(req('list')).items.length, 2)
  await click('确认删除记录')
  assert.equal(call(req('list')).items.length, 1)
  await click('提交任务')
  assert.equal(field('云端任务原文').value, '')
  assert.equal(button('载入云端示例'), undefined)
  const text = field('云端任务原文')
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(text), 'value').set.call(text, '用户录入的工作材料')
  text.dispatchEvent(new w.Event('input', { bubbles: true }))
  await ready()
  assert.equal(field('云端任务原文').value, '用户录入的工作材料')
  assert.equal(field(consent).checked, false)
  assert.equal(w.localStorage.length + w.sessionStorage.length, 0)
})
