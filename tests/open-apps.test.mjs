import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fork } from 'node:child_process'
import { once } from 'node:events'
import { randomBytes } from 'node:crypto'
import { chmodSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { options, services } from '../backend/dist/bootstrap/services.js'
import { reloadApplications } from '../backend/dist/bootstrap/open-apps.js'
import { createHandler, httpListener } from '../backend/dist/http/gateway.js'
import { createConsors, createConsorsV2 } from '../sdk/consors.mjs'
import { inspectApp } from '../examples/open-app.mjs'
import { people, call } from './work-order-fixture.mjs'

const secret = () => randomBytes(32).toString('hex')
const scope = { client: randomBytes(24).toString('hex'), company: 'library' }
const binding = (app, operations) => ({ ...scope, app, employee: people[0], token: secret(), operations })
const legacy = binding('legacy')
const a = binding('notices', ['submit', 'status', 'audit', 'accept'])
const b = binding('events', ['submit', 'status', 'audit'])
const submit = { id: 'news', goal: '生成周一公告', source: '受限附件', approved: true, limit: 3 }
const forbidden = { code: 'FORBIDDEN' }
function config(t) {
  const dir = mkdtempSync(join(tmpdir(), 'consors-apps-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'apps.json')
  const env = { CONSORS_MODEL: 'fixture', CONSORS_OPEN_WORK: JSON.stringify(legacy), CONSORS_OPEN_WORK_APPS_FILE: file }
  const write = data => writeFileSync(file, JSON.stringify(data), { mode: 0o600 })
  write([a, b])
  const opts = options(['--api-only'], env)
  const apps = opts.settings.openApps
  const reload = data => {
    write(data)
    reloadApplications(apps, file)
  }
  return { dir, file, opts, env, apps, reload }
}

test('M100 授权文件拒绝身份歧义、弱权限和链接，错误不泄漏文件与凭据，失败保留完整旧版本', t => {
  const { apps, file, reload } = config(t)
  for (const data of [
    [a, { ...b, token: a.token }], [a, { ...b, token: legacy.token }], [a, { ...b, app: a.app }],
    [{ ...a, app: legacy.app }], [{ ...a, operations: ['admin'] }], [{ ...a, operations: ['status', 'status'] }],
    [{ ...a, company: 'changed' }], [a, { ...b, employee: { ...b.employee, role: '替身' } }],
    [{ ...a, extra: true }], Array(17).fill(a), 'X'.repeat(131073),
  ]) {
    assert.throws(() => reload(data), e => e.message === '请核对开放应用文件、权限与授权内容。')
    assert.equal(apps.authorize('Bearer ' + b.token).scope.app, b.app)
  }
  chmodSync(file, 0o644)
  assert.throws(() => reload([a]))
  chmodSync(file, 0o600)
  symlinkSync(file, file + '-link')
  assert.throws(() => reloadApplications(apps, file + '-link'))
  assert.equal(JSON.stringify(apps).includes(legacy.token), false)
})

test('M100 轮换期间旧凭据未提交请求失效，其他应用传输不受影响，审计有界且按应用隔离', async t => {
  const { apps, reload } = config(t)
  const first = apps.authorize('Bearer ' + a.token)
  const second = apps.authorize('Bearer ' + b.token)
  reload([{ ...a, token: secret() }, b])
  const run = (principal, op, app = b.app) => apps.run({}, { version: 2, op, app, owner: people[0].id }, new AbortController().signal, principal)
  await assert.rejects(run(first, 'capabilities', a.app), forbidden)
  for (let i = 0; i < 70; i++) await run(second, 'capabilities')
  await assert.rejects(run(second, 'accept'), forbidden)
  await assert.rejects(run(second, 'status', a.app), forbidden)
  const { entries } = (await run(second, 'audit')).receipt
  assert.equal(entries.length, 64)
  assert.equal(entries.at(-2).outcome, 'denied')
  assert.equal(entries.at(-1).op, 'status')
  assert.deepEqual(Object.keys(entries[0]).sort(), ['at', 'op', 'outcome'])
  reload([])
  await assert.rejects(run(second, 'capabilities'), forbidden)
})

test('M100 双应用经 HTTP 向同一员工提交同号工单，订阅、验收、轮换和 v1 权限相互隔离', async t => {
  const { dir, opts, env, reload } = config(t)
  const requests = []
  const model = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    const input = JSON.parse(JSON.parse(body).messages.at(-1).content)
    requests.push(input)
    const text = input.goal.includes('周一') ? '周一开馆' : '周二开馆'
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(await call('finish', { text }).text())
  })
  const server = createServer()
  let runtime
  t.after(async () => {
    for (const service of [server, model]) {
      service.close()
      service.closeAllConnections()
    }
    await runtime?.close()
  })
  for (const service of [server, model]) {
    service.listen(0, '127.0.0.1')
    await once(service, 'listening')
  }
  const serviceEnv = {
    ...env, CONSORS_API_PORT: String(server.address().port),
    CONSORS_BASE_URL: 'http://127.0.0.1:' + model.address().port + '/v1',
  }
  const configWithModel = options(['--api-only'], serviceEnv)
  const settings = { ...configWithModel.settings, openApps: opts.settings.openApps }
  runtime = await services({ ...configWithModel, settings }, env, dir)
  const { duty, cloud, harness } = runtime
  await duty.request({ ...scope, action: 'limit', target: '', calls: 12, usd: null })
  server.on('request', httpListener(createHandler(settings, null, fetch, duty, cloud, harness), settings))
  const { origin } = settings
  const credentials = ({ app, token }) => ({ app, token, owner: people[0].id, origin })
  const first = createConsorsV2(credentials(a))
  const second = createConsorsV2(credentials(b))
  const v1 = createConsors({ origin, token: legacy.token })
  assert.equal((await v1.capabilities()).app, legacy.app)
  await assert.rejects(createConsors({ origin, token: a.token }).capabilities(), forbidden)
  await assert.rejects(createConsorsV2(credentials(legacy)).capabilities(), forbidden)
  const query = { id: submit.id }
  await assert.rejects(createConsorsV2({ ...credentials(a), owner: 'other' }).submit(submit), forbidden)
  await assert.rejects(first.status(query), { code: 'NOT_FOUND' })
  await first.submit(submit)
  await assert.rejects(second.status(query), { code: 'NOT_FOUND' })
  await second.submit({ ...submit, goal: '生成周二公告' })
  async function observe(client) {
    for await (const snapshot of client.subscribe(query, { intervalMs: 100, maxPolls: 30 })) {
      if (snapshot.phase === 'done') return snapshot
    }
    assert.fail('未交付')
  }
  const [one, two] = await Promise.all([observe(first), observe(second)])
  assert.equal(one.result, '周一开馆')
  assert.equal(two.result, '周二开馆')
  assert.deepEqual(requests.map(r => r.goal).sort(), ['生成周一公告', '生成周二公告'])
  for (const input of requests) {
    assert.ok(!JSON.stringify(input).includes(input.goal.includes('周一') ? '周二' : '周一'))
    assert.ok(!JSON.stringify(input).includes('受限附件'))
  }
  assert.notEqual(one.revision, two.revision)
  assert.equal((await harness.request({ ...scope, op: 'read' })).sessions.length, 1)
  await assert.rejects(second.accept({ ...query, approved: true, deliveryVersion: two.deliveryVersion }), forbidden)
  await assert.rejects(first.accept({ ...query, approved: true, deliveryVersion: two.deliveryVersion }), { code: 'CONFLICT' })
  const rotated = { ...a, token: secret() }
  reload([rotated, b])
  await assert.rejects(first.status(query), forbidden)
  await createConsorsV2(credentials(rotated)).accept({ ...query, approved: true, deliveryVersion: one.deliveryVersion })
  assert.equal((await second.status({ ...query, ifRevision: two.revision })).unchanged, true)
  assert.equal((await v1.capabilities()).app, legacy.app)
  const report = await inspectApp(credentials(rotated), submit.id)
  assert.equal(report.phase, 'done')
  assert.ok(report.events.some(entry => entry.op === 'submit'))
  assert.equal(JSON.stringify(report).includes('开馆'), false)
  const events = (await second.audit()).entries
  assert.equal(events.some(e => e.op === 'accept' && e.outcome === 'accepted'), false)
  const ref = report.events.find(entry => entry.op === 'submit' && entry.outcome === 'accepted').work
  assert.match(ref, /^[0-9a-f]{16}$/)
  assert.equal(report.events.find(e => e.op === 'accept').work, ref)
  assert.notEqual(events.find(entry => entry.op === 'submit').work, ref)
  reload([b])
  await assert.rejects(createConsorsV2(credentials(rotated)).audit(), forbidden)

  // Replace the gateway and reopen the same SQLite office as the v1 application.
  // Changing the protocol alone must not allocate a second task or model turn.
  async function restart(config) {
    server.removeAllListeners('request')
    server.closeAllConnections()
    await runtime.close()
    runtime = await services(config, serviceEnv, dir)
    const { settings: next } = config
    server.on('request', httpListener(createHandler(next, null, fetch,
      runtime.duty, runtime.cloud, runtime.harness), next))
  }
  const oldToken = secret()
  await restart(options(['--api-only'], {
    ...serviceEnv, CONSORS_OPEN_WORK: JSON.stringify({ ...legacy, app: a.app, token: oldToken }),
  }))
  const restored = await createConsors({ origin, token: oldToken }).status(query)
  assert.equal(restored.accepted, true)
  assert.equal(restored.result, one.result)
  reload([rotated, b])
  await restart(options(['--api-only'], serviceEnv))
  const migrated = await createConsorsV2(credentials(rotated)).status(query)
  assert.equal(migrated.revision, restored.revision)
  assert.equal(requests.length, 2)
})

test('M100 v2 SDK 拒绝错误身份、降级响应和非预期回执', async () => {
  const args = { origin: 'http://127.0.0.1:4398', token: a.token, app: a.app, owner: a.employee.id }
  const payload = { version: 2, app: a.app, owner: args.owner, receipt: { entries: [] } }
  for (const override of [{ app: b.app }, { version: 1 }, { owner: 'other' }, { receipt: { entries: [{}] } }]) {
    const sdk = createConsorsV2({ ...args, fetch: () => Response.json({ ...payload, ...override }) })
    await assert.rejects(sdk.audit(), { code: 'INVALID_RESPONSE' })
  }
})

test('M100 在运行的独立 API 进程重载授权，坏配置不生效，轮换无需重启', { timeout: 15000 }, async t => {
  const { dir, file, env } = config(t)
  const server = createServer().listen(0, '127.0.0.1')
  await once(server, 'listening')
  const port = server.address().port
  await new Promise(resolve => server.close(resolve))
  const child = fork(new URL('../backend/dist/start.js', import.meta.url), ['--api-only'], {
    silent: true, cwd: dir, env: { ...env, CONSORS_API_PORT: String(port) },
  })
  const exit = once(child, 'exit')
  let log = ''
  for (const stream of [child.stderr, child.stdout]) stream.on('data', chunk => { log = (log + chunk).slice(-4096) })
  const sdk = row => createConsorsV2({
    origin: 'http://127.0.0.1:' + port, app: row.app, owner: row.employee.id, token: row.token,
  })
  async function swap(rows, stream, message) {
    writeFileSync(file, JSON.stringify(rows))
    const notice = once(stream, 'data', { signal: AbortSignal.timeout(3000) })
    child.kill('SIGHUP')
    const [chunk] = await notice
    assert.match(chunk.toString(), message)
  }
  try {
    const [ready] = await Promise.race([once(child, 'message', { signal: AbortSignal.timeout(8000) }), exit])
    assert.equal(ready, 'ready')
    const next = { ...a, token: secret() }
    await sdk(a).capabilities()
    await swap([a, a], child.stderr, /原授权仍有效/)
    await sdk(a).capabilities()
    await swap([next, b], child.stdout, /授权已更新/)
    await assert.rejects(sdk(a).capabilities(), forbidden)
    for (const app of [next, b]) assert.equal((await sdk(app).capabilities()).app, app.app)
    for (const value of [a.token, b.token, next.token, file]) assert.equal(log.includes(value), false)
  } finally {
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGTERM')
    await exit
  }
})
