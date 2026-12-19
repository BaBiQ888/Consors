import assert from 'node:assert/strict'
import { test } from 'node:test'
import { RuntimeMonitor } from '../backend/dist/infrastructure/observability/monitor.js'

const order = { source: 'harness', space: 'sample-space', owner: 'sample-author', id: 'sample-order' }
const turn = { ...order, elapsedMs: 10, waitMs: 1, failed: false }

test('M93 监测只保存脱敏定位码，工单按来源、公司和员工隔离，错误不回传正文', () => {
  const monitor = new RuntimeMonitor()
  const work = monitor.record({ ...turn, prompt: '不应出现的材料', failed: true, error: new Error('报错正文') })
  assert.match(work, /^[a-f0-9]{32}$/)
  assert.equal(work, monitor.correlate(order))
  assert.notEqual(work, new RuntimeMonitor().correlate(order))
  for (const changed of [{ space: 'second-space' }, { owner: 'second-author' },
    { id: 'second-order' }, { source: 'duty' }])
    assert.notEqual(monitor.record({ ...turn, ...changed }), work)
  const report = monitor.sample({ active: 1, waiting: 2, client: '不要记录' })
  assert.equal(report.total, 5)
  assert.equal(report.errors, 1)
  assert.equal(report.errorRate, 0.2)
  assert.doesNotMatch(JSON.stringify(report), /sample-|second-|不应出现|报错正文|不要记录/)
  const target = monitor.snapshot(work)
  assert.equal(target.total, 1)
  assert.equal(target.errors, 1)
  assert.equal(target.recent[0].work, work)
  assert.equal(target.recent[0].failed, true)
  assert.equal(monitor.snapshot('bad').count, 0)
  target.recent[0].work = 'changed'
  target.resources.waiting = 100
  assert.equal(monitor.snapshot(work).recent[0].work, work)
  assert.equal(monitor.snapshot().resources.waiting, 2)
})

test('M93 分位延迟使用最近窗口，历史淘汰后只保留累计数，明细有界', () => {
  const monitor = new RuntimeMonitor({ window: 100 })
  const empty = monitor.snapshot()
  assert.equal(empty.count, 0)
  assert.equal(empty.errorRate, null)
  assert.equal(empty.elapsedMs.p95, null)
  const old = monitor.record({ ...turn, id: 'discard', elapsedMs: 1000, failed: true })
  for (let i = 1; i <= 100; i++)
    monitor.record({ ...turn, elapsedMs: i, waitMs: 101 - i, failed: i % 10 === 0 })
  const report = monitor.snapshot()
  assert.equal(report.count, 100)
  assert.equal(report.total, 101)
  assert.equal(report.errors, 11)
  assert.equal(report.failures, 10)
  assert.equal(report.errorRate, 0.1)
  assert.deepEqual(report.elapsedMs, { p50: 50, p95: 95, p99: 99 })
  assert.deepEqual(report.waitMs, report.elapsedMs)
  assert.equal(report.recent.length, 16)
  assert.equal(report.recent[0].elapsedMs, 85)
  assert.equal(report.recent.at(-1).elapsedMs, 100)
  assert.equal(monitor.snapshot(old).total, 0)
  for (let i = 0; i < 2000; i++) monitor.record({ ...turn, id: 'work' + i, elapsedMs: i })
  const many = monitor.snapshot()
  assert.equal(many.count, 100)
  assert.equal(many.total, 2101)
  assert.equal(many.recent.length, 16)
  assert.equal(many.elapsedMs.p99, 1998)
})

test('M93 资源采样、队列积压和错误告警只在越界与恢复时触发，未知值不解除告警', () => {
  const monitor = new RuntimeMonitor({
    window: 1,
    thresholds: { waiting: 10, connections: 3, diskBytes: 1024, waitMs: 30, elapsedMs: 100 },
  })
  monitor.record({ ...turn, elapsedMs: 100, waitMs: 40, failed: true })
  const first = monitor.sample({ waiting: 10, active: 6, connections: 3, busy: 2, diskBytes: 1024 })
  assert.equal(first.resources.active, 6)
  assert.equal(first.resources.busy, 2)
  assert.ok(Number.isInteger(first.resources.timers))
  assert.ok(first.resources.heapBytes > 0 && first.resources.rssBytes > 0)
  for (const metric of ['waiting', 'connections', 'diskBytes', 'errorRate', 'elapsedMs', 'waitMs'])
    assert.ok(first.open.includes(metric), metric)
  const transitions = () => monitor.snapshot().alerts.filter((event) => event.metric === 'waiting')
  transitions()[0].state = 'mutated'
  monitor.sample({ waiting: 12 })
  monitor.sample({ waiting: 8 })
  const missing = monitor.sample({ waiting: -3, busy: NaN })
  assert.equal(missing.resources.waiting, null)
  assert.equal(missing.resources.busy, null)
  assert.equal(missing.resources.connections, null)
  assert.ok(missing.open.includes('waiting') && missing.open.includes('connections'))
  assert.deepEqual(transitions().map((e) => e.state), ['raised'])
  monitor.record(turn)
  const recovered = monitor.sample({ waiting: 7, diskBytes: 10, connections: 2, timers: 0 })
  for (const metric of ['waiting', 'connections', 'diskBytes', 'errorRate', 'elapsedMs', 'waitMs'])
    assert.ok(!recovered.open.includes(metric), metric)
  assert.deepEqual(transitions().map((e) => e.state), ['raised', 'recovered'])
  for (let i = 0; i < 40; i++) monitor.sample({ waiting: i % 2 ? 0 : 12, timers: 0 })
  assert.equal(monitor.snapshot().alerts.length, 32)
  assert.equal(transitions().at(-1).state, 'recovered')
})

test('M93 监测器拒绝超大窗口和非法阈值，异常观测不进入窗口', () => {
  for (const window of [0, NaN, -1, 4097, 1.1]) assert.throws(() => new RuntimeMonitor({ window }))
  for (const thresholds of [{ unknown: 1 }, { timers: 0 }, { waiting: Infinity }, { errorRate: 2 }])
    assert.throws(() => new RuntimeMonitor({ thresholds }))
  const monitor = new RuntimeMonitor()
  for (const invalid of [
    { source: 'web' }, { owner: '' }, { space: 'x'.repeat(257) }, { id: 'id\0extra' },
    { failed: 'yes' }, { waitMs: -1 }, { elapsedMs: NaN }, { elapsedMs: Infinity },
  ]) assert.equal(monitor.record({ ...turn, ...invalid }), undefined)
  assert.equal(monitor.snapshot().total, 0)
})
