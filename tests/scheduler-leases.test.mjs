import assert from 'node:assert/strict'
import { test } from 'node:test'
import { performance } from 'node:perf_hooks'
import { setImmediate as tick } from 'node:timers/promises'
import { createKernel } from '../backend/dist/modules/runtime/kernel.js'
import { createEmployeeScheduler } from '../backend/dist/modules/employees/application/scheduler.js'
import { createSessions, spaceOf } from '../backend/dist/modules/employees/application/sessions.js'
import { recordTurnUsage, openEmployeeRepository } from '../backend/dist/modules/employees/application/recovery.js'

const key = JSON.stringify(['local', 'studio'])
const order = (id) => ({
  id, owner: id, root: id, team: [id], goal: '核对日期', source: '周六', engine: 'model',
  created: 1, updated: 1, phase: 'queued', attempts: 0, limit: 4, result: '', history: [],
  usage: { input: 0, output: 0, unknown: 0 },
})
const busy = () => Object.assign(Error('排队繁忙'), { code: 'LANE_BUSY' })
const finish = { action: 'finish', text: '周六', usage: { input: 3, output: 2 } }

function office(t, options = {}) {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 5000 })
  t.mock.method(performance, 'now', () => Date.now())
  const store = openEmployeeRepository(':memory:')
  const sessions = createSessions(store.sessionStore, { maxActive: 1, waitMs: 1000 })
  const runtime = createKernel(sessions)
  const admissions = [], calls = [], errors = []
  const state = () => store.read(key)
  const add = (id) => {
    const data = state() ?? { company: 'studio', tasks: [], employees: [], sessions: [], grants: [] }
    data.employees.push({
      id, name: id, role: '核对员', profile: { model: '', system: '', tools: ['draft_markdown'] },
    })
    data.tasks.push(order(id))
    store.write(key, data)
  }
  const scheduler = createEmployeeScheduler({
    store,
    kernel: {
      begin: runtime.begin,
      turn(turn, work) {
        admissions.push({ turn, work })
        return options.turn ? options.turn(turn, work, runtime) : runtime.turn(turn, work)
      },
    },
    tools: () => [],
    charge: recordTurnUsage,
    decide(input) {
      calls.push(input.task.pending.id)
      return options.decide ? options.decide(input) : finish
    },
    onError: (err) => errors.push(err),
  })
  t.after(() => {
    scheduler.close()
    sessions.close()
    store.close()
    assert.deepEqual(errors, [])
  })
  add('lin')
  const advance = async (ms = 0) => {
    t.mock.timers.tick(ms)
    await tick()
    await tick()
  }
  const kick = () => scheduler.kick(key)
  return { store, state, sessions, scheduler, add, admissions, calls, kick, advance }
}

test('M92 真实会话排队过期不消耗轮次，释放后仅新租约可进入同一员工会话', async (t) => {
  const f = office(t)
  const gate = Promise.withResolvers()
  const held = f.sessions.withLane({ space: spaceOf(key), owner: 'lin' }, () => gate.promise)
  f.kick()
  await f.advance()
  assert.deepEqual(f.sessions.stats(), { active: 1, waiting: 1 })
  await f.advance(1000)
  assert.deepEqual(f.sessions.stats(), { active: 1, waiting: 0 })
  assert.ok(f.admissions[0].turn.signal.aborted)
  assert.equal(f.state().tasks[0].attempts, 0)
  assert.deepEqual(f.state().sessions, [])
  assert.deepEqual(f.calls, [])
  await f.advance(150)
  assert.equal(f.admissions.length, 2)
  assert.equal(f.sessions.stats().waiting, 1)
  // A delayed callback from the old lease cannot start even while a new
  // callback for the same durable job is waiting.
  await f.admissions[0].work()
  assert.deepEqual(f.calls, [])
  gate.resolve()
  await held
  await f.advance()
  assert.equal(f.state().tasks[0].phase, 'done')
  assert.equal(f.state().sessions[0].turns, 1)
  assert.deepEqual(f.state().tasks[0].receipts, f.calls)
  assert.equal(f.calls.length, 1)
  assert.deepEqual(f.sessions.stats(), { active: 0, waiting: 0 })
})

test('M92 队列满按空间合并退避，频繁通知不重排，其他员工仍可开始', async (t) => {
  let blocked = true
  const f = office(t, {
    turn(turn, work, runtime) {
      if (turn.owner === 'lin' && blocked) return Promise.reject(busy())
      return runtime.turn(turn, work)
    },
  })
  const attempts = () => f.admissions.filter((a) => a.turn.owner === 'lin').length
  f.kick()
  await f.advance()
  assert.equal(attempts(), 1)
  f.add('he')
  for (let i = 0; i < 50; i++) f.kick()
  await f.advance(149)
  assert.equal(attempts(), 1)
  assert.equal(f.state().tasks[1].phase, 'done')
  await f.advance(1)
  assert.equal(attempts(), 2)
  blocked = false
  f.kick()
  await f.advance(299)
  assert.equal(attempts(), 2)
  await f.advance(1)
  assert.equal(attempts(), 3)
  assert.equal(f.state().tasks[0].phase, 'done')
  assert.equal(f.calls.length, 2)
})

test('M92 收回租约后重新检查授权，不沿用排队时的模型权限', async (t) => {
  let reject = true
  const f = office(t, {
    turn(turn, work, runtime) {
      if (reject) throw busy()
      return runtime.turn(turn, work)
    },
  })
  f.kick()
  await f.advance()
  reject = false
  const snapshot = f.state()
  snapshot.employees[0].profile.model = null
  f.store.write(key, snapshot)
  await f.advance(150)
  assert.equal(f.state().tasks[0].phase, 'help')
  assert.equal(f.state().tasks[0].attempts, 0)
  assert.deepEqual(f.calls, [])
})

test('M92 停止与关闭使队列和退避失效，旧回调不启动工作', async (t) => {
  const f = office(t, { turn: () => Promise.reject(busy()) })
  f.kick()
  await f.advance()
  f.scheduler.stop(key, 'lin')
  await f.advance()
  f.add('he')
  f.kick()
  await f.advance()
  assert.equal(f.admissions.length, 2)
  f.scheduler.close()
  for (const { work, turn } of f.admissions) {
    assert.equal(turn.signal.aborted, true)
    await work()
  }
  await f.advance(30_000)
  assert.equal(f.admissions.length, 2)
  assert.equal(f.state().tasks[0].phase, 'stopped')
  assert.equal(f.state().tasks[1].phase, 'queued')
  assert.deepEqual(f.calls, [])
})

test('M92 已开始的付费请求不被租约抢占，未知回执保留人工核对', async (t) => {
  const gate = Promise.withResolvers()
  const f = office(t, { decide: () => gate.promise })
  f.kick()
  await f.advance()
  await f.advance(20_000)
  f.kick()
  await f.advance()
  assert.equal(f.state().tasks[0].phase, 'thinking')
  assert.equal(f.sessions.stats().active, 1)
  assert.equal(f.admissions.length, 1)
  gate.reject(busy())
  await f.advance()
  f.kick()
  await f.advance(60_000)
  const [task] = f.state().tasks
  assert.equal(task.phase, 'uncertain')
  assert.equal(task.usage.unknown, 1)
  assert.deepEqual(task.receipts, f.calls)
  assert.equal(f.calls.length, 1)
  assert.equal(f.admissions.length, 1)
})
