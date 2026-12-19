import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { setImmediate as tick } from 'node:timers/promises'
import { observeOffice, queueLimits, monitorPeriod } from '../backend/dist/bootstrap/diagnostics.js'
import { options, services } from '../backend/dist/bootstrap/services.js'
import { createKernel } from '../backend/dist/modules/runtime/kernel.js'
import { createSessions } from '../backend/dist/modules/employees/application/sessions.js'
import { people } from './work-order-fixture.mjs'

test('M92/M93 限额及监控只接受范围内的十进制参数，缺省关闭采样', () => {
  assert.equal(monitorPeriod({}), undefined)
  for (const raw of ['0', '999', '300001', '-50', '1e5', '']) assert.throws(() => monitorPeriod({ CONSORS_MONITOR_MS: raw }))
  assert.equal(monitorPeriod({ CONSORS_MONITOR_MS: '1000' }), 1000)
  for (const [name, value] of [['ACTIVE', '65'], ['WAITING', '0'], ['OWNER', '1e1'], ['SPACE', '4097'], ['WAIT_MS', '3600001']])
    assert.throws(() => queueLimits({ ['CONSORS_QUEUE_' + name]: value }))
  assert.deepEqual(queueLimits({ CONSORS_QUEUE_OWNER: '1', CONSORS_QUEUE_WAIT_MS: '500' }),
    { maxActive: 8, maxWaiting: 256, perOwner: 1, perSpace: 128, waitMs: 500 })
})

test('M93 队列拒绝与模型失败分别记一轮，关闭后无采样，日志故障不改变结果', async (t) => {
  const events = []
  const sessions = createSessions({ advance: () => ({}) }, { maxActive: 1, maxWaiting: 1 })
  const sink = observeOffice(60000, sessions, undefined, (data) => events.push(data))
  t.after(() => { sink.close(); sessions.close() })
  const turn = { id: 'secretJob', kind: 'secretKind', source: 'duty', space: 'secretSpace', owner: 'secretOwner' }
  const kernel = createKernel(sessions, sink.record)
  const gate = Promise.withResolvers()
  const first = kernel.turn(turn, () => gate.promise)
  const second = kernel.turn(turn, (_session, markFailed) => {
    markFailed()
    return 'secretReceipt'
  })
  await assert.rejects(kernel.turn(turn, assert.fail), { code: 'LANE_BUSY' })
  await sink.sample()
  assert.equal(events.at(-1).queue.blocked, 1)
  assert.equal(events.at(-1).resources.waiting, 1)
  gate.resolve()
  await first
  assert.equal(await second, 'secretReceipt')
  await sink.sample()
  const report = events.at(-1)
  assert.equal(report.total, 3)
  assert.equal(report.errors, 2)
  assert.equal(report.resources.diskBytes, null)
  assert.ok(report.recent.every((row) => row.work === sink.correlate(turn)))
  assert.doesNotMatch(JSON.stringify(events), /secret/)
  sink.close()
  const n = events.length
  await sink.sample()
  assert.equal(events.length, n)
  const broken = createKernel(sessions, () => { throw Error('log unavailable') })
  assert.equal(await broken.turn(turn, () => 'ok'), 'ok')
})

test('M93 实际办公服务的工作状态与日志对应，重启失效，关闭观测后恢复原协议', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'consors-observe-'))
  let app
  t.after(async () => { await app?.close(); await rm(dir, { recursive: true, force: true }) })
  const events = []
  const write = process.stderr.write.bind(process.stderr)
  t.mock.method(process.stderr, 'write', (chunk, ...args) => {
    if (typeof chunk !== 'string' || !chunk.startsWith('{"type":"office.')) return write(chunk, ...args)
    events.push(JSON.parse(chunk))
    return true
  })
  const scope = { client: 'b'.repeat(48), company: 'secretCompany' }
  const enabled = { CONSORS_MONITOR_MS: '1000', CONSORS_QUEUE_ACTIVE: '1' }
  const start = (env) => services(options(['--api-only'], env), env, dir)
  const status = (extra) => app.harness.request({ ...scope, op: 'workStatus', ...extra })
  app = await start(enabled)
  await app.harness.request({
    ...scope, op: 'submit', id: 'secretJob', engine: 'local', approved: true,
    owner: 'lin', employees: people.slice(0, 1), limit: 12, grants: [],
    goal: '核对秘密材料', source: '秘密材料包含数字 12。',
  })
  for (let i = 0; i < 200; i++) {
    await tick()
    if ((await status()).items[0]?.state === 'done') break
  }
  const first = await status()
  const { trace, state } = first.items[0]
  assert.equal(state, 'done')
  assert.match(trace, /^[a-f0-9]{32}$/)
  assert.ok(events.some((e) => e.work === trace))
  assert.equal((await status({ ifRevision: first.revision })).unchanged, true)
  assert.doesNotMatch(JSON.stringify(events), /secret|秘密|lin|b{48}/)
  await app.close()
  app = await start(enabled)
  const next = await status({ ifRevision: first.revision })
  assert.notEqual(next.items[0].trace, trace)
  await app.close()
  app = await start({})
  assert.equal((await status()).items[0].trace, undefined)
})
