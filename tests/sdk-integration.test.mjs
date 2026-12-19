import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { options, services } from '../backend/dist/bootstrap/services.js'
import { createHandler, httpListener } from '../backend/dist/http/gateway.js'
import { connectWork, observe, runExample } from '../examples/open-work.mjs'
import { call, people } from './work-order-fixture.mjs'

const polls = { intervalMs: 100, maxPolls: 40 }
const approve = () => true
const ignore = () => {}
const conflict = { code: 'CONFLICT' }

// Real HTTP boundaries and a temporary employee database. Only model choices are controlled.
async function office(t) {
  const dir = await mkdtemp(join(tmpdir(), 'consors-sdk-'))
  const scope = { company: 'library', client: randomBytes(24).toString('hex') }
  const token = randomBytes(32).toString('hex')
  const employee = people[0]
  const seen = []
  const model = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    const request = JSON.parse(body)
    const { history } = JSON.parse(request.messages.at(-1).content)
    const answer = history.find((event) => event.type === 'wake')
    seen.push({ model: request.model, answer: answer?.text })
    const response = !answer
      ? call('wait_for_event', { reason: '请确认日期', timeoutSeconds: 60 })
      : answer.text === '确认周三开馆。'
        ? call('finish', { text: '周三开馆。' })
        : call('help', { text: '日期待核实。' })
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(await response.text())
  })
  const server = createServer()
  let runtime, listener
  t.after(async () => {
    for (const service of [server, model]) {
      service.close()
      service.closeAllConnections()
    }
    await runtime?.close()
    await rm(dir, { recursive: true, force: true })
  })
  for (const service of [server, model]) {
    service.listen(0, '127.0.0.1')
    await once(service, 'listening')
  }
  async function start(alias = 'first', app = 'notices') {
    if (listener) server.off('request', listener)
    server.closeAllConnections()
    await runtime?.close()
    const env = {
      CONSORS_API_PORT: String(server.address().port),
      CONSORS_MODEL: alias,
      CONSORS_BASE_URL: 'http://127.0.0.1:' + model.address().port + '/v1',
      CONSORS_OPEN_WORK: JSON.stringify({ token, app, employee, ...scope }),
    }
    const config = options(['--api-only'], env)
    const { settings } = config
    runtime = await services(config, env, dir)
    const { duty, cloud, harness } = runtime
    listener = httpListener(createHandler(settings, null, fetch, duty, cloud, harness), settings)
    server.on('request', listener)
    const identity = { origin: settings.origin, token, app, owner: employee.id }
    return { identity, client: await connectWork(identity) }
  }
  const initial = await start()
  const ledger = (command = {}) => runtime.duty.request({ ...scope, action: 'sync', ...command })
  await ledger({ action: 'limit', target: '', calls: 12, usd: null })
  const officeCommand = (command) => runtime.harness.request({ ...scope, ...command })
  const board = () => officeCommand({ op: 'read' })
  const disconnect = () => server.prependOnceListener('request', (req) => req.socket.destroy())
  return { ...initial, start, seen, board, ledger, disconnect, officeCommand }
}

test('M86 独立 SDK 提交、断线重连、补料、验收，共用员工后台的会话与额度', async (t) => {
  const { client, board, start, ledger, seen, disconnect } = await office(t)
  const id = 'opening'
  await runExample(client, 'submit', id, () => false, ignore, polls)
  assert.equal((await board()).tasks.length, 0)
  const waiting = await runExample(client, 'submit', id, approve, ignore, polls)
  assert.equal(waiting.phase, 'listening')
  assert.equal(waiting.wake.reason, '请确认日期')
  assert.equal(waiting.wake.quiet, false)
  assert.ok(waiting.wake.expires > Date.now())
  assert.deepEqual(waiting.usage, { input: 7, output: 4, unknown: 0 })
  const before = await board()
  assert.equal(before.tasks.length, 1)
  assert.equal(before.tasks[0].phase, waiting.phase)
  assert.equal(before.sessions.length, 1)
  assert.equal(before.sessions[0].turns, 1)
  const checkpoint = { id, ifRevision: waiting.revision }
  disconnect()
  await assert.rejects(observe(client, checkpoint, ignore, polls), { code: 'NETWORK' })
  const { client: resumed } = await start()
  assert.equal((await resumed.status(checkpoint)).unchanged, true)
  const evidence = {
    id, wakeVersion: waiting.wake.version, revision: waiting.wake.revision,
    eventId: 'date-confirmation', text: '确认周三开馆。', approved: true,
  }
  await assert.rejects(resumed.evidence({ ...evidence, revision: evidence.revision + 1 }), conflict)
  const delivered = await runExample(resumed, 'evidence', id, approve, ignore, polls)
  assert.equal(delivered.phase, 'done')
  assert.equal(delivered.wake, undefined)
  assert.deepEqual(delivered.usage, { input: 14, output: 8, unknown: 0 })
  assert.equal(delivered.result, '周三开馆。')
  const replay = await observe(resumed, checkpoint, ignore, polls)
  assert.equal(replay.revision, delivered.revision)
  await resumed.evidence(evidence)
  await assert.rejects(resumed.evidence({ ...evidence, text: '另一份材料' }), conflict)
  await assert.rejects(resumed.accept({ id, deliveryVersion: '0'.repeat(64), approved: true }), conflict)
  const accepted = await runExample(resumed, 'accept', id, approve, ignore, polls)
  assert.equal(accepted.accepted, true)
  const after = await board()
  assert.equal(after.sessions.length, 1)
  assert.equal(after.sessions[0].id, before.sessions[0].id)
  assert.equal(after.sessions[0].turns, 2)
  assert.equal(after.tasks[0].deliveryVersion, delivered.deliveryVersion)
  assert.equal(after.tasks[0].review.decision, 'accepted')
  assert.equal((await ledger()).totals.used, 2)
  assert.equal(seen.length, 2)
})

test('M86 更换受控模型后沿用契约，另一份证据转求助，隔离应用并停止等待', async (t) => {
  const { client, start, board, identity, seen } = await office(t)
  await assert.rejects(connectWork({ ...identity, token: randomBytes(32).toString('hex') }), {
    code: 'FORBIDDEN',
  })
  const id = 'notice'
  await runExample(client, 'submit', id, approve, ignore, polls)
  await runExample(client, 'submit', id, approve, ignore, polls)
  assert.equal(seen.length, 1)
  await assert.rejects(client.submit({
    id, goal: '改写目标', source: '', limit: 6, approved: true,
  }), conflict)
  const stopped = await runExample(client, 'cancel', id, approve, ignore, polls)
  assert.equal(stopped.phase, 'stopped')
  const session = (await board()).sessions[0].id
  const { client: replacement } = await start('second')
  const next = 'another'
  const pending = await runExample(replacement, 'submit', next, approve, ignore, polls)
  await replacement.evidence({
    id: next, wakeVersion: pending.wake.version, revision: pending.wake.revision,
    eventId: 'unconfirmed', text: '仍未确认。', approved: true,
  })
  const result = await observe(replacement, { id: next, ifRevision: pending.revision }, ignore, polls)
  assert.equal(result.phase, 'help')
  assert.equal(result.deliveryVersion, undefined)
  assert.deepEqual(seen.map((entry) => entry.model), ['first', 'second', 'second'])
  const { sessions } = await board()
  assert.equal(sessions.length, 1)
  assert.equal(sessions[0].id, session)
  assert.equal(sessions[0].turns, 3)
  const { client: other } = await start('second', 'other')
  await assert.rejects(other.status({ id: next }), { code: 'NOT_FOUND' })
  await assert.rejects(other.cancel({ id: next, approved: true }), { code: 'NOT_FOUND' })
  assert.equal(seen.length, 3)
})

test('M86 平台与 SDK 共享状态，撤权后旧订阅和未核准偏好不能启动新一轮', async (t) => {
  const { client, board, officeCommand, seen } = await office(t)
  const id = 'revoked'
  const waiting = await runExample(client, 'submit', id, approve, ignore, polls)
  const { items } = await officeCommand({ op: 'workStatus' })
  for (const field of ['owner', 'state', 'step', 'progress', 'reason', 'next'])
    assert.equal(waiting[field], items[0][field], field)
  await officeCommand({ op: 'restrict', people: [], permits: [] })
  const stopped = await client.status({ id, ifRevision: waiting.revision })
  assert.equal(stopped.phase, 'stopped')
  await assert.rejects(client.evidence({
    id, wakeVersion: waiting.wake.version, revision: waiting.wake.revision,
    eventId: 'late', text: '迟到的材料', approved: true,
  }), conflict)
  const { sessions } = await board()
  await officeCommand({
    op: 'preference', owner: waiting.owner, session: sessions[0].id,
    previous: '', text: '只在平台内授权的偏好', approved: true,
  })
  await assert.rejects(runExample(client, 'submit', 'another', approve, ignore, polls), conflict)
  assert.equal((await board()).tasks.length, 1)
  assert.equal(seen.length, 1)
})

test('M88 SDK 等待到期即刷新状态，即使存储版本没有变化', async (t) => {
  const { client } = await office(t)
  const id = 'expiry'
  const waiting = await runExample(client, 'submit', id, approve, ignore, polls)
  const query = { id, ifRevision: waiting.revision }
  assert.equal((await client.status(query)).unchanged, true)
  const clock = t.mock.method(Date, 'now', () => waiting.wake.expires + 1)
  try {
    const expired = await client.status(query)
    assert.equal(expired.wake, undefined)
    assert.notEqual(expired.revision, waiting.revision)
  } finally {
    clock.mock.restore()
  }
})
