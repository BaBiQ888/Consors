import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { setTimeout as wait } from 'node:timers/promises'
import { build } from 'esbuild'
import { JSDOM, VirtualConsole } from 'jsdom'
import { load } from './load.mjs'
import { openDispatchQueue, executeDispatch, dispatchLeaseMs, dispatchPermission } from '../backend/dist/modules/organization/application/workers.js'
import { workerEndpoint, serve60 } from '../scripts/worker60.mjs'
import { createHandler, httpListener } from '../backend/dist/http/gateway.js'
const { launchInput } = await load('shared/domain/projects/launch.ts')
const owner = { tenant: 'tenant-a', user: 'Alice', role: 'owner' }
const bob = { ...owner, tenant: 'tenant-b', user: 'Bob' }
const submit = { op: 'submit', ...launchInput, requestId: 'bookings_2026' }
const claim = (key) => ({ op: 'claim', key })
const done = (key, task) => ({
  op: 'complete',
  job: task.id,
  lease: task.lease,
  key,
  text: executeDispatch(task),
})
const beat = (key, task) => ({ op: 'heartbeat', job: task.id, lease: task.lease, key })
const bill = (job) => ({ tenant: owner.tenant, job: job.id, user: owner.user, units: 1 })
function fixture(t, options = {}) {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  let time = 1_800_000_000_000
  const charges = []
  const { request, worker } = openDispatchQueue(
    db,
    () => time,
    options.record ?? ((item) => charges.push(item)),
    options.check,
  )
  const send = (cmd, ctx = owner) => request(ctx, cmd)
  const register = (name = 'worker-A', ctx = owner) => send({ op: 'register', name }, ctx)
  return { db, send, worker, advance: (ms) => (time += ms), charges, register }
}

test('M60 · 只运行两种文本规则，拒绝歧义名额、额外参数、错误权限与未经授权的本机执行', (t) => {
  const { send } = fixture(t)
  assert.equal(dispatchPermission({ op: 'list' }), 'read')
  assert.equal(dispatchPermission(submit), 'dispatch')
  assert.equal(dispatchPermission({ op: 'register' }), 'manage')
  assert.throws(() => dispatchPermission({ op: 'constructor' }))
  const result = executeDispatch(submit)
  assert.equal(result, '东厅可预约 24 席。\n西厅可预约 8 席。\n可预约合计 32 席。')
  assert.match(executeDispatch({ ...submit, text: submit.text.replace('24', '11') }), /合计 19 席/)
  assert.equal(
    executeDispatch({
      kind: 'summary',
      text: '周五晚开会。\n主会场八点到场。\n明天晴天。',
      goal: '周五开会',
    }),
    '周五晚开会。',
  )
  for (const command of [
    { ...submit, kind: 'script' },
    { ...submit, source: 'unexpected' },
    { ...submit, user: 'Bob' },
    { ...submit, tenant: bob.tenant },
    { ...submit, requestId: 'bad' },
    { ...submit, text: submit.text + '\n西厅已满。' },
    { ...submit, text: '东厅可预约 10 席。' },
    { ...submit, text: 'a'.repeat(12001) },
    { ...submit, kind: 'summary', goal: '装饰海报' },
  ])
    assert.throws(() => send(command), { name: 'CloudError' })
  assert.throws(() => send(submit, { ...owner, role: 'viewer' }), { status: 403 })
  const { job } = send(submit)
  assert.throws(() => send({ op: 'local', job: job.id }), { status: 403 })
  assert.throws(
    () => send({ op: 'local', job: job.id, approved: true }, { ...owner, role: 'operator' }),
    { status: 403 },
  )
})

test('M60 · 唯一领取、持久租约和心跳，站点重启后另一节点接管，旧节点和回放不重复交付', async (t) => {
  const folder = await mkdtemp(join(tmpdir(), 'consors-queue60-'))
  const path = join(folder, 'queue.sqlite')
  let now = 10000
  let db = new DatabaseSync(path)
  t.after(async () => {
    db.close()
    await rm(folder, { recursive: true, force: true })
  })
  const charges = []
  const connect = () =>
    openDispatchQueue(
      db,
      () => now,
      (u) => charges.push(u),
    )
  let q = connect()
  const { key: a } = q.request(owner, { op: 'register', name: '一号机' })
  const { key: b } = q.request(owner, { op: 'register', name: '二号机' })
  const { job } = q.request(owner, submit)
  assert.equal(q.request(owner, submit).duplicate, true)
  assert.throws(() => q.request(owner, { ...submit, goal: '变化' }), { status: 409 })
  const first = q.worker(claim(a)).task
  assert.equal(first.attempts, 1)
  assert.equal(q.worker(claim(a)).task, null)
  assert.equal(q.worker(claim(b)).task, null)
  assert.notEqual(db.prepare('SELECT lease FROM m60_jobs').get().lease, first.lease)
  assert.notEqual(db.prepare('SELECT token FROM m60_nodes').get().token, a)
  now += dispatchLeaseMs - 1
  const renewal = q.worker(beat(a, first))
  db.close()
  db = new DatabaseSync(path)
  q = connect()
  now += 2
  assert.equal(q.worker(claim(b)).task, null)
  now = renewal.until
  const second = q.worker(claim(b)).task
  assert.equal(second.attempts, 2)
  assert.equal(second.id, first.id)
  assert.notEqual(first.lease, second.lease)
  assert.throws(() => q.worker(done(a, first)), { status: 409 })
  assert.throws(() => q.worker(beat(a, first)), { status: 409 })
  assert.throws(() => q.worker({ ...done(b, second), text: '错误' }), { status: 409 })
  assert.equal(q.worker(done(b, second)).duplicate, false)
  assert.equal(q.worker(done(b, second)).duplicate, true)
  assert.deepEqual(charges, [bill(job)])
  assert.equal(db.prepare('SELECT input FROM m60_jobs').get().input, null)
  const { jobs } = q.request(owner, { op: 'list' })
  assert.equal(jobs[0].status, 'done')
  assert.equal(jobs[0].text, executeDispatch(submit))
  assert.equal(q.request(owner, submit).job.id, job.id)
})

test('M60 · 组织、节点密钥与回执按租户隔离，撤销节点后立即释放，取消任务阻断迟到结果', (t) => {
  const { send, register, worker, charges } = fixture(t)
  const a = register(),
    b = register('worker-B'),
    other = register('worker-A', bob)
  const { job } = send(submit)
  assert.notEqual(send(submit, bob).job.id, job.id)
  const task = worker(claim(a.key)).task
  const otherTask = worker(claim(other.key)).task
  assert.notEqual(otherTask.id, task.id)
  assert.throws(() => worker({ ...claim(a.key), tenant: bob.tenant }), { status: 400 })
  assert.throws(() => worker(done(other.key, task)), { status: 409 })
  assert.throws(() => send({ op: 'cancel', job: job.id }, bob), { status: 409 })
  assert.throws(() => send({ op: 'revoke', node: a.node.id }, bob), { status: 404 })
  const view = JSON.stringify(send({ op: 'list' }))
  for (const sensitive of [a.key, b.key, task.lease, other.node.id, '东厅可预约', '核对东厅'])
    assert.ok(!view.includes(sensitive))
  send({ op: 'revoke', node: a.node.id })
  assert.throws(() => worker(done(a.key, task)), { status: 403 })
  const retry = worker(claim(b.key)).task
  assert.equal(retry.id, task.id)
  send({ op: 'cancel', job: job.id })
  assert.throws(() => worker(done(b.key, retry)), { status: 409 })
  assert.equal(send({ op: 'list' }).jobs[0].status, 'cancelled')
  assert.deepEqual(charges, [])
})

test('M60 · 发放人撤权使节点失效，派单人退出后跳过旧单，其他成员继续运行', (t) => {
  const active = new Set(['Alice', 'A2', 'A3'])
  const { send, register, worker, charges } = fixture(t, {
    check: (user) => {
      if (!active.has(user)) throw Object.assign(Error('撤权'), { name: 'CloudError', status: 403 })
      return { user }
    },
  })
  const a = register('A', { ...owner, user: 'A2' }),
    b = register('B')
  send(submit, { ...owner, user: 'A3' })
  const follow = send(submit)
  const task = worker(claim(a.key)).task
  active.delete('A2')
  assert.throws(() => worker(done(a.key, task)), { status: 403 })
  assert.equal(send({ op: 'list' }).nodes.find((n) => n.id === a.node.id).revoked, true)
  active.delete('A3')
  const next = worker(claim(b.key)).task
  assert.equal(next.id, follow.job.id)
  worker(done(b.key, next))
  assert.deepEqual(charges, [bill(follow.job)])
  assert.equal(send({ op: 'list' }).jobs.find((j) => j.id === task.id).status, 'cancelled')
})

test('M60 · 超时三次终止，持续续约有上限，不影响下一单', (t) => {
  const { worker, register, send, advance, charges } = fixture(t)
  const { key } = register()
  const { job } = send(submit)
  const follow = send({ ...submit, requestId: 'another_2026' })
  for (let attempt = 1; attempt <= 3; attempt++) {
    const { task } = worker(claim(key))
    assert.equal(task.id, job.id)
    assert.equal(task.attempts, attempt)
    if (attempt === 1)
      for (let i = 0; i < 11; i++) {
        advance(10000)
        worker(beat(key, task))
      }
    advance(dispatchLeaseMs)
    assert.throws(() => worker(beat(key, task)), { status: 409 })
  }
  assert.equal(worker(claim(key)).task.id, follow.job.id)
  assert.equal(send({ op: 'list' }).jobs.find((j) => j.id === job.id).status, 'failed')
  assert.equal(charges.length, 0)
})

test('M60 · 计量异常回滚到有效租约，重提后仅写一次；只读角色无法查看结果正文', (t) => {
  let fail = true
  const { worker, register, db, send } = fixture(t, {
    record: (usage) => {
      db.prepare('INSERT INTO units VALUES (?)').run(usage.job)
      if (fail) throw Error('record failed')
    },
  })
  db.exec('CREATE TABLE units(id TEXT PRIMARY KEY)')
  const { key } = register()
  send(submit)
  const complete = done(key, worker(claim(key)).task)
  assert.throws(() => worker(complete), /record failed/)
  assert.equal(db.prepare('SELECT * FROM units').all().length, 0)
  assert.equal(send({ op: 'list' }).jobs[0].status, 'running')
  fail = false
  worker(complete)
  worker(complete)
  assert.equal(db.prepare('SELECT * FROM units').all().length, 1)
  assert.ok(send({ op: 'list' }).jobs[0].text.includes('32'))
  assert.equal(send({ op: 'list' }, { ...owner, role: 'finance' }).jobs[0].text, '')
})

test('M60 · 本站单次执行仅消费明确核准的首单，队首变化时不接新单，结束后不留下临时凭据', (t) => {
  const { send, charges, db } = fixture(t)
  const first = send(submit)
  const second = send({ ...submit, requestId: 'different_2026' })
  const run = (job) => send({ op: 'local', job, approved: true })
  assert.equal(send({ op: 'list' }).next, first.job.id)
  assert.throws(() => run(second.job.id), { status: 409 })
  db.exec('BEGIN IMMEDIATE')
  assert.equal(run(first.job.id).job.text, executeDispatch(submit))
  db.exec('COMMIT')
  assert.throws(() => run(first.job.id), { status: 409 })
  assert.equal(send({ op: 'list' }).next, second.job.id)
  assert.deepEqual(charges, [bill(first.job)])
  assert.equal(db.prepare('SELECT * FROM m60_nodes').all().length, 0)
})

test('M60 · 两个独立进程经实际 HTTP 入口并发领取，凭据和原文不出现在进程输出', async (t) => {
  const { register, worker, send, charges } = fixture(t)
  const a = register('A'),
    b = register('B')
  const requests = []
  let listener
  const http = createServer((req, res) => listener(req, res))
  http.listen(0, '127.0.0.1')
  await once(http, 'listening')
  t.after(() => {
    http.close()
    http.closeAllConnections()
  })
  const origin = 'http://127.0.0.1:' + http.address().port
  const settings = { origin, cloudOnly: true }
  listener = httpListener(
    createHandler(settings, '', fetch, undefined, {
      worker(cmd) {
        requests.push(cmd.op)
        return worker(cmd)
      },
    }),
    settings,
  )
  const run = async ({ key }) => {
    const { stdout, stderr } = await promisify(execFile)(
      process.execPath,
      ['scripts/worker60.mjs', origin, '--once'],
      {
        timeout: 20000,
        env: { CONSORS_WORKER_KEY: key },
      },
    )
    assert.ok(!stdout.includes(key) && !stderr.includes(key))
    assert.doesNotMatch(stdout + stderr, /东厅|市集|西厅/)
    return stdout
  }
  const { job } = send(submit)
  const logs = await Promise.all([run(a), run(b)])
  assert.equal(logs.filter((x) => x.includes('已完成')).length, 1)
  assert.equal(logs.filter((x) => x.includes('没有可领取')).length, 1)
  assert.deepEqual(charges, [bill(job)])
  assert.equal(requests.filter((x) => x === 'heartbeat').length, 1)
  assert.equal(send({ op: 'list' }).jobs[0].status, 'done')
  const response = await fetch(origin + '/api/worker60', {
    method: 'POST',
    headers: { origin, 'content-type': 'application/json' },
    body: JSON.stringify(claim(a.key)),
  })
  assert.equal(response.status, 403)
})

test('M60 · 执行机只能连接回环或 HTTPS，拒绝密钥混入地址、路径、重定向及未知命令', async () => {
  for (const unsafe of [
    'http://other.invalid',
    'https://key@other.invalid',
    'https://other.invalid/api',
    'https://other.invalid/?token=x',
    'file:///tmp/a',
    'ftp://127.0.0.1',
  ])
    assert.throws(() => workerEndpoint(unsafe))
  assert.equal(workerEndpoint('https://other.invalid/').href, 'https://other.invalid/api/worker60')
  const calls = []
  const key = '0'.repeat(64)
  await assert.rejects(
    serve60({
      origin: 'http://127.0.0.1:4400',
      key,
      once: true,
      transport: async (_url, opts) => {
        calls.push(opts.redirect)
        return Response.json({
          task: { kind: 'command', text: 'private', goal: 'private', id: 'test', lease: 'bad' },
        })
      },
    }),
  )
  assert.deepEqual(calls, ['error', 'error'])
})

test('M60 · 成员权限变化与队列清理同事务，降权后重新授权不复活原节点及旧单', (t) => {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  let granted = true
  const q = openDispatchQueue(
    db,
    Date.now,
    () => {},
    () => granted,
  )
  const { key } = q.request(owner, { op: 'register', name: 'A' })
  q.request(owner, submit)
  db.exec('BEGIN IMMEDIATE')
  granted = false
  q.sweep(owner.tenant)
  db.exec('ROLLBACK')
  granted = true
  assert.equal(q.request(owner, { op: 'list' }).jobs[0].status, 'queued')
  db.exec('BEGIN IMMEDIATE')
  granted = false
  q.sweep(owner.tenant)
  db.exec('COMMIT')
  granted = true
  assert.throws(() => q.worker(claim(key)), { status: 403 })
  assert.equal(q.request(owner, { op: 'list' }).jobs[0].status, 'cancelled')
})

const panel = await build({
  stdin: {
    contents: `
 import {createRoot} from 'react-dom/client'
 import Panel from './frontend/modules/platform/views/WorkersPanel'
 import {setSession} from './frontend/modules/platform/application/cloud'
 import {setTenant} from './frontend/modules/organization/hooks/enterprise'
 import {trace} from './frontend/modules/quality/application/trace'
 import {launchInput} from './shared/domain/projects/launch'
 setSession({session:'test-account',username:'Demo',expires:Date.now()+300000})
 setTenant('tenant-a')
 trace('local',{module:58,run:'source58',step:'导出测试',status:'done',start:1,end:2})
 createRoot(document.getElementById('root')).render(<Panel c={{id:'local'}} seed={{...launchInput,parentRun:'source58'}} canWrite={()=>true} share={(...args)=>window.delivered=args} navigate={id=>window.page=id}/>)
 `,
    resolveDir: process.cwd(),
    loader: 'tsx',
  },
  bundle: true,
  format: 'iife',
  jsx: 'automatic',
  write: false,
  define: { 'process.env.NODE_ENV': '"production"' },
})
async function desk(t) {
  const errors = [],
    log = new VirtualConsole()
  log.on('jsdomError', (e) => errors.push(e.message))
  const dom = new JSDOM('<meta name="consors-cloud" data-token="local"><div id="root"></div>', {
    url: 'http://127.0.0.1:4400/',
    pretendToBeVisual: true,
    runScripts: 'outside-only',
    virtualConsole: log,
  })
  const w = dom.window,
    d = w.document
  t.after(() => {
    w.close()
    assert.deepEqual(errors, [])
  })
  const test = fixture(t)
  const tenants = [owner, bob].map((c) => ({
    name: c.tenant,
    id: c.tenant,
    role: c.role,
    permissions: ['read', 'manage', 'dispatch', 'bill'],
    version: 1,
  }))
  w.TextEncoder = TextEncoder
  w.TextDecoder = TextDecoder
  w.AbortController = AbortController
  w.AbortSignal = AbortSignal
  w.fetch = async (path, options) => {
    assert.equal(path, '/api/cloud')
    const { module, action, session, command } = JSON.parse(options.body)
    assert.equal(session, 'test-account')
    assert.equal(action, 'enterprise')
    if (module === 59) return Response.json({ tenants })
    assert.equal(module, 60)
    try {
      return Response.json(test.send(command, { ...owner, tenant: command.tenant }))
    } catch (e) {
      return Response.json({ error: e.message }, { status: e.status ?? 500 })
    }
  }
  w.eval(panel.outputFiles[0].text)
  const get = (s) => d.querySelector(s)
  const button = (label) =>
    [...d.querySelectorAll('button')].find((b) => b.textContent.trim() === label)
  async function until(test) {
    for (let i = 0; i < 220; i++) {
      const value = test()
      if (value) return value
      await wait(15)
    }
    assert.fail('M60 超时 ' + test + ' ' + d.querySelector('[role=alert]')?.textContent)
  }
  async function press(label) {
    const b = await until(() => {
      const b = button(label)
      return b && !b.disabled && b
    })
    b.click()
    await wait(20)
  }
  async function box(label) {
    const b = await until(() => get('input[aria-label="' + label + '"]'))
    assert.ok(!b.disabled && !b.checked)
    b.click()
    await wait(20)
  }
  function change(el, value) {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, value)
    el.dispatchEvent(new w.Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }))
  }
  await until(() => button('提交任务'))
  return { ...test, get, button, until, press, box, change, w }
}
test('M60 · 组织视图接收 M58 原文，派单与首单分别授权，核验 M61 入口、M58 回传与脱敏记录', async (t) => {
  const { get, button, until, press, box, change, w, charges } = await desk(t)
  assert.equal(get('textarea').value, launchInput.text)
  assert.ok(button('提交任务').disabled)
  await box('授权本次派单')
  const goal = get('.m60-fields + p + label input')
  change(goal, launchInput.goal + '逐句保留。')
  await until(() => button('提交任务').disabled)
  await box('授权本次派单')
  await press('提交任务')
  await until(() => button('本站运行一单'))
  assert.ok(button('本站运行一单').disabled)
  await box('授权本站首单')
  await press('本站运行一单')
  await until(() => get('.m60-output'))
  assert.equal(charges.length, 1)
  assert.equal(get('.m60-output').textContent, executeDispatch(submit))
  await press('查看用量账单')
  assert.equal(w.page, 61)
  await press('转交桌面操作')
  await until(() => w.delivered)
  assert.equal(w.delivered[0], 58)
  assert.equal(w.delivered[2], executeDispatch(submit))
  const history = w.localStorage.getItem('consors:trace:v1:local')
  assert.doesNotMatch(history, /市集|预约|tenant|Alice/)
  const steps = JSON.parse(history).filter((s) => s.module === 60)
  assert.ok(steps.length >= 2)
  assert.ok(steps.every((s) => s.parent === 'source58' && s.run === w.delivered[5]))
})
test('M60 · 注册密钥默认隐藏，切换组织后清空旧授权、密钥和任务状态', async (t) => {
  const { w, get, button, box, press, change, until } = await desk(t)
  change(get('input[placeholder*="办公室"]'), 'A')
  await press('注册节点')
  const input = await until(() => get('input[aria-label="节点密钥"]'))
  assert.equal(input.type, 'password')
  await press('显示密钥')
  assert.equal(input.type, 'text')
  const key = input.value
  await box('授权本次派单')
  change(get('[aria-label="调度组织"]'), bob.tenant)
  await until(
    () => get('[aria-label="调度组织"]').value === bob.tenant && button('提交任务')?.disabled,
  )
  assert.equal(get('input[aria-label="节点密钥"]'), null)
  assert.ok(!JSON.stringify(w.localStorage).includes(key))
})
