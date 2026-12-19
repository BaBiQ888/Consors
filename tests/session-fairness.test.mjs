import assert from 'node:assert/strict'
import { getEventListeners } from 'node:events'
import { performance } from 'node:perf_hooks'
import test from 'node:test'
import { createSessions, sessionLimits } from '../backend/dist/modules/employees/application/sessions.js'

function queue(t, options = {}) {
  const lanes = createSessions({ advance: assert.fail }, { maxActive: 1, ...options })
  t.after(lanes.close)
  return lanes
}

function block(t, lanes, space = 'host', owner = 'busy') {
  const gate = Promise.withResolvers()
  const ctrl = new AbortController()
  const pending = lanes.withLane({ space, owner, signal: ctrl.signal }, () => gate.promise)
  t.after(gate.resolve)
  return { ctrl, pending, release: gate.resolve }
}

function clock(t) {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1000 })
  t.mock.method(performance, 'now', () => Date.now())
  return t.mock.timers
}

test('M92 公司轮转、公司内员工轮转、同一员工先进先出', async (t) => {
  const lanes = queue(t)
  const gate = block(t, lanes)
  const seen = []
  const order = ['a1', 'a1', 'a1', 'a2', 'a2', 'a3', 'b1', 'b2', 'c1']
  const jobs = order.map((key, i) => lanes.withLane(
    { space: key[0], owner: key[1] }, () => seen.push(key + '-' + i),
  ))
  assert.deepEqual(lanes.stats(), { active: 1, waiting: order.length })
  assert.equal(lanes.diagnostics().spaces, 3)
  gate.release()
  await Promise.all([gate.pending, ...jobs])
  assert.deepEqual(seen, ['a1-0', 'b1-6', 'c1-8', 'a2-3', 'b2-7', 'a3-5', 'a1-1', 'a2-4', 'a1-2'])
  assert.deepEqual(lanes.diagnostics(), {
    active: 0, waiting: 0, spaces: 0, blocked: 0, cancelled: 0, expired: 0,
  })
})

test('M92 全局、公司、员工背压分别生效，取消队首后立刻归还容量', async (t) => {
  const lanes = queue(t, { maxWaiting: 3, perSpace: 2, perOwner: 1 })
  const gate = block(t, lanes)
  const ctrl = new AbortController()
  const blocked = lanes.withLane({ space: 'a', owner: '1', signal: ctrl.signal }, assert.fail)
  const denied = (space, owner) =>
    assert.rejects(lanes.withLane({ space, owner }, assert.fail), { code: 'LANE_BUSY' })
  await denied('a', '1')
  const seen = []
  const enqueue = (space, owner) => lanes.withLane({ space, owner }, () => seen.push(space + owner))
  const queued = [enqueue('a', '2')]
  await denied('a', '3')
  queued.push(enqueue('b', '1'))
  await denied('c', '1')
  ctrl.abort()
  await assert.rejects(blocked, { name: 'AbortError' })
  assert.equal(getEventListeners(ctrl.signal, 'abort').length, 0)
  queued.push(enqueue('c', '1'))
  assert.equal(lanes.diagnostics().blocked, 3)
  assert.equal(lanes.diagnostics().cancelled, 1)
  gate.release()
  await Promise.all([gate.pending, ...queued])
  assert.deepEqual(seen, ['a2', 'b1', 'c1'])
})

test('M92 忙员工积压达到上限时，空闲执行位仍可由其他员工直接使用', async (t) => {
  const lanes = queue(t, { maxActive: 2, maxWaiting: 1, perSpace: 1 })
  const gate = block(t, lanes, 'a', 'editor')
  const waiting = lanes.withLane({ space: 'a', owner: 'editor' }, () => 'later')
  assert.equal(await lanes.withLane({ space: 'a', owner: 'reader' }, () => 'now'), 'now')
  assert.equal(await lanes.withLane({ space: 'b', owner: 'editor' }, () => 'now'), 'now')
  assert.deepEqual(lanes.stats(), { active: 1, waiting: 1 })
  gate.release()
  assert.equal(await waiting, 'later')
})

test('M92 等待租约按先后释放，运行中即使撤销也须等真实结束，过期不写会话', async (t) => {
  const timers = clock(t)
  const lanes = queue(t, { waitMs: 100 })
  const gate = block(t, lanes)
  const ctrl = new AbortController()
  const pending = lanes.run({ space: 'host', owner: 'busy', kind: 'private', signal: ctrl.signal }, assert.fail)
  const expired = assert.rejects(pending, { code: 'LANE_BUSY', expired: true })
  timers.tick(50)
  const next = lanes.withLane({ space: 'host', owner: 'busy' }, () => 'next')
  gate.ctrl.abort()
  timers.tick(49)
  assert.equal(lanes.stats().waiting, 2)
  timers.tick(1)
  await expired
  assert.deepEqual(lanes.stats(), { active: 1, waiting: 1 })
  assert.equal(getEventListeners(ctrl.signal, 'abort').length, 0)
  assert.equal(lanes.diagnostics().expired, 1)
  gate.release()
  assert.equal(await next, 'next')
  timers.tick(5000)
  assert.equal(lanes.diagnostics().expired, 1)
})

test('M92 定时器尚未调度时仍核对过期，取消和关闭不会遗留等待或监听', async (t) => {
  const timers = clock(t)
  const lanes = queue(t, { waitMs: 100 })
  const gate = block(t, lanes)
  const expired = assert.rejects(lanes.withLane({ space: 'a', owner: 'e' }, assert.fail),
    { code: 'LANE_BUSY', expired: true })
  timers.setTime(1200)
  gate.release()
  await Promise.all([gate.pending, expired])
  assert.equal(lanes.busy('a', 'e'), false)
  const hold = block(t, lanes)
  const ctrl = new AbortController()
  const pending = lanes.withLane({ space: 'z', owner: 'e', signal: ctrl.signal }, assert.fail)
  lanes.close()
  lanes.close()
  await assert.rejects(pending, /已关闭/)
  assert.equal(getEventListeners(ctrl.signal, 'abort').length, 0)
  hold.release()
  await hold.pending
  timers.tick(1000)
  assert.equal(lanes.diagnostics().expired, 1)
  assert.equal(lanes.diagnostics().spaces, 0)
  assert.deepEqual(lanes.stats(), { active: 0, waiting: 0 })
})

test('M92 队列拒绝无限等待、非法类型及超限配置', () => {
  assert.deepEqual(sessionLimits(), {
    maxActive: 8, maxWaiting: 256, perOwner: 32, perSpace: 128, waitMs: 120000,
  })
  for (const options of [
    { maxWaiting: -1 }, { maxActive: 0 }, { perOwner: 1.5 }, { perSpace: Infinity },
    { waitMs: '100' }, { perSpace: 4097 }, { maxWaiting: 4097 }, { waitMs: 3600001 },
    { perOwner: 513 }, { maxActive: 65 }, { perOwner: null },
  ]) assert.throws(() => createSessions({}, options), /限额/)
})
