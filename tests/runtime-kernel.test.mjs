import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createSessions } from '../backend/dist/modules/employees/application/sessions.js'
import { createKernel, recover } from '../backend/dist/modules/runtime/kernel.js'

const action = {
  source: 'duty',
  space: 'company',
  owner: 'lin',
  id: 'order',
  kind: 'model',
  call: 'first',
  revision: 'r1',
}
const facts = { revision: 'r1', authorized: true, approved: true, budget: true }
const denied = { code: 'RUNTIME_DENIED' }

test('M80 · 同人跨入口串行，异人并行，排队中撤权不增加会话轮次', async (t) => {
  const advances = []
  const sessions = createSessions({ advance: (...args) => advances.push(args) })
  t.after(() => sessions.close())
  const kernel = createKernel(sessions)
  const gate = Promise.withResolvers()
  const lead = kernel.turn({ ...action, source: 'harness' }, () => gate.promise)
  let allowed = true
  const waiting = kernel.turn(action, assert.fail, () => allowed)
  const other = kernel.turn({ ...action, owner: 'he' }, (turn) => turn)
  assert.deepEqual(sessions.stats(), { active: 2, waiting: 1 })
  assert.equal(await other, 1)
  allowed = false
  gate.resolve()
  await lead
  await assert.rejects(waiting, denied)
  assert.deepEqual(advances, [['company', 'he', 'model']])
  assert.deepEqual(sessions.stats(), { active: 0, waiting: 0 })
})

test('M80 · 中止排队移除等待者，不启动调用，错误不吞掉真实存储故障', async (t) => {
  const sessions = createSessions({ advance: assert.fail })
  t.after(() => sessions.close())
  const kernel = createKernel(sessions)
  const gate = Promise.withResolvers()
  const running = kernel.turn({ ...action, source: 'harness' }, () => gate.promise)
  const abort = new AbortController()
  const waiting = kernel.turn({ ...action, signal: abort.signal }, assert.fail, assert.fail)
  abort.abort()
  await assert.rejects(waiting, { name: 'AbortError' })
  assert.equal(sessions.stats().waiting, 0)
  gate.resolve()
  await running
  const io = Error('write failed')
  assert.throws(
    () =>
      kernel.begin(
        action,
        () => facts,
        () => {
          throw io
        },
      ),
    (e) => e === io,
  )
})

test('M80 · 观察失效、未批、超支、异步检查和未知版本均不登记', () => {
  const kernel = createKernel()
  for (const change of [
    { revision: 'r2' },
    { approved: false },
    { authorized: 1 },
    { budget: null },
    { version: 2 },
  ])
    assert.throws(() => kernel.begin(action, () => ({ ...facts, ...change }), assert.fail), denied)
  for (const change of [
    { kind: 'other' },
    { version: 2 },
    { space: 'x\0y' },
    { id: '' },
    { source: 'other' },
  ])
    assert.throws(() => kernel.begin({ ...action, ...change }, assert.fail, assert.fail), denied)
  assert.throws(() => kernel.begin(action, async () => facts, assert.fail), denied)
  assert.throws(
    () =>
      kernel.begin(
        action,
        () => facts,
        async () => {},
      ),
    denied,
  )
})

test('M80 · 持久化优先，相同调用只收一次，旧回执和跨单回执不能消费当前动作', () => {
  const kernel = createKernel()
  const durable = new Set()
  const observe = () => ({ ...facts, authorized: !durable.has(action.call) })
  const ticket = kernel.begin(action, observe, () => {
    durable.add(action.call)
    return 'registered'
  })
  assert.equal(ticket.value, 'registered')
  assert.throws(() => createKernel().begin(action, observe, assert.fail), denied)
  for (const field of ['version', 'space', 'owner', 'source', 'id', 'call', 'revision'])
    assert.equal(ticket.accept({ ...action, [field]: 'different' }), false)
  assert.equal(ticket.accept(action), true)
  assert.equal(ticket.accept(action), false)
})

test('M80 · 重启已结算保留，发出未结算只核对，未发须经批准', () => {
  for (const approved of [false, true]) {
    assert.equal(recover({ sent: true, settled: true, approved }), 'keep')
    assert.equal(recover({ sent: true, settled: false, approved }), 'reconcile')
    assert.equal(recover({ sent: false, settled: false, approved }), approved ? 'resume' : 'block')
  }
  assert.throws(() => recover({ settled: false, approved: true }), denied)
})
