import { test } from 'node:test'
import assert from 'node:assert/strict'
import { wakeClock, wakeReadiness } from '../backend/dist/modules/employees/application/wake-clock.js'
import { DeadlineTimers } from '../backend/dist/modules/employees/application/deadline-timers.js'
import { invitationDeadlines } from '../backend/dist/modules/employees/application/invitation-deadlines.js'

const start = 10_000
const ticket = (owner, attrs = {}) => ({
  phase: 'queued',
  owner,
  wake: { kind: 'evidence', receivedAt: start, quiet: false, expires: start + 500, ...attrs },
})
const previous = (owner, at) => ({ phase: 'done', owner, lastWake: { at, kind: 'reply', delayMs: 0 } })

test('M84 同人取跨单最近一次唤醒，其他员工与普通排队任务可继续', () => {
  const work = ticket('lin', { kind: 'approval' })
  const tasks = [work, previous('lin', start), previous('lin', start - 100)]
  const ready = wakeReadiness(tasks, start + 199)
  assert.equal(ready(work), false)
  assert.equal(ready({ phase: 'queued', owner: 'lin' }), true)
  assert.equal(ready(ticket('he', { kind: 'reply' })), true)
  assert.equal(wakeReadiness(structuredClone(tasks), start + 200)(work), true)
  assert.equal(wakeReadiness(tasks, start + 500)(work), false)
})

test('M84 静默、等待证据、未到送达时间或已停止时不得认领', () => {
  const ready = wakeReadiness([], start)
  assert.equal(ready(ticket('lin')), true)
  assert.equal(ready(ticket('lin', { quiet: true })), false)
  assert.equal(ready(ticket('lin', { receivedAt: undefined })), false)
  assert.equal(ready(ticket('lin', { receivedAt: start + 1 })), false)
  assert.equal(ready({ ...ticket('lin'), phase: 'listening' }), false)
  assert.equal(ready({ ...ticket('lin'), phase: 'stopped' }), false)
})

test('M84 冷却结束后等待员工空闲，等待期间仍按时到期且不反复触发', (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: start })
  const kicks = []
  const clock = wakeClock((key) => kicks.push([key, Date.now()]))
  const work = ticket('lin')
  const tasks = [work, previous('lin', start)]
  assert.equal(clock.schedule('space', tasks)(work), false)
  t.mock.timers.tick(199)
  assert.deepEqual(kicks, [])
  t.mock.timers.tick(1)
  assert.deepEqual(kicks, [['space', start + 200]])
  assert.equal(clock.schedule('space', tasks)(work), true)
  t.mock.timers.tick(299)
  assert.equal(kicks.length, 1)
  t.mock.timers.tick(1)
  assert.deepEqual(kicks[1], ['space', start + 500])
  assert.equal(clock.schedule('space', tasks)(work), false)
  t.mock.timers.tick(1000)
  assert.equal(kicks.length, 2)
  clock.close()
})

test('M84 静默只等到期，未收证据与冷却中的票以更早的期限为准', (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: start })
  const kicks = []
  const clock = wakeClock((key) => kicks.push(key))
  const last = previous('lin', start)
  const listening = { ...ticket('lin', { receivedAt: undefined, expires: start + 80 }), phase: 'listening' }
  const short = ticket('lin', { expires: start + 100 })
  const quiet = ticket('lin', { quiet: true })
  clock.schedule('a', [last, short, listening])
  clock.schedule('b', [last, quiet])
  t.mock.timers.tick(80)
  assert.deepEqual(kicks, ['a'])
  clock.schedule('a', [last, short])
  t.mock.timers.tick(20)
  assert.deepEqual(kicks, ['a', 'a'])
  t.mock.timers.tick(399)
  assert.equal(kicks.length, 2)
  t.mock.timers.tick(1)
  assert.deepEqual(kicks, ['a', 'a', 'b'])
  clock.close()
})

test('M84 同空间重排风暴复用单个计时器，替换、清空与关闭撤销旧回调', (t) => {
  const active = new Set()
  let created = 0
  t.mock.method(globalThis, 'setTimeout', (fn, delay) => {
    const timer = { fn, delay, unref: () => timer }
    active.add(timer)
    created++
    return timer
  })
  t.mock.method(globalThis, 'clearTimeout', (timer) => active.delete(timer))
  const clock = wakeClock(() => assert.fail('已取消的计时器不应再触发'))
  const tasks = [ticket('lin')]
  for (let i = 0; i < 1000; i++) clock.schedule('a', tasks, start)
  assert.equal(created, 1)
  const [old] = active
  assert.equal(old.delay, 500)
  clock.schedule('a', [...tasks, previous('lin', start)], start)
  old.fn()
  assert.equal(active.size, 1)
  assert.equal([...active][0].delay, 200)
  clock.schedule('b', tasks, start)
  assert.equal(active.size, 2)
  clock.schedule('a', [], start)
  assert.equal(active.size, 1)
  const [remaining] = active
  clock.close()
  remaining.fn()
  clock.schedule('a', tasks, start)
  assert.equal(active.size, 0)
})

test('M82 / M84 · 邀请与唤醒共用截止计时器，关闭后不再登记，被替换的旧计时器不会触发', (t) => {
  const active = new Set()
  t.mock.method(globalThis, 'setTimeout', (fn, delay) => {
    const timer = { fn, delay, unref: () => timer }
    active.add(timer)
    return timer
  })
  t.mock.method(globalThis, 'clearTimeout', (timer) => active.delete(timer))
  const kicks = []
  const timers = new DeadlineTimers((key) => kicks.push(key), (next, now) => next - now)
  timers.arm('a', start + 500, start)
  const [old] = active
  timers.arm('a', start + 300, start)
  old.fn()
  assert.deepEqual(kicks, [])
  const [current] = active
  assert.equal(current.delay, 300)
  current.fn()
  assert.deepEqual(kicks, ['a'])
  timers.close()
  timers.arm('b', start + 100, start)
  assert.equal(active.size, 1)
  const invitations = invitationDeadlines(() => assert.fail('关闭后不应再唤醒'))
  invitations.close()
  invitations.schedule('a', [], start)
})
