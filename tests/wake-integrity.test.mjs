import assert from 'node:assert/strict'
import { test } from 'node:test'
import { workOrders } from '../backend/dist/modules/employees/application/commands.js'
import { automaticWake, bindWake, validBinding, wakeCommand } from '../backend/dist/modules/employees/application/wake-queue.js'
import { validWakeJournal } from '../backend/dist/modules/employees/application/wake-journal.js'
import { chatCompletions } from '../backend/dist/modules/employees/adapters/decision-model.js'
import { call, fixture, people, settings } from './work-order-fixture.mjs'

const client = 'a'.repeat(48)
const company = 'example'
const command = {
  op: 'wake', client, company, mode: 'evidence', approved: true, id: 'agenda',
  version: 'choice', revision: 0, text: '请核对新时间', eventId: 'receipt',
}

function parked() {
  const since = Date.now()
  const reason = '确认日期'
  const job = {
    id: command.id, root: command.id, session: 'existing', owner: 'lin', team: ['lin'],
    limit: 6, attempts: 1, engine: 'model', updated: since, waitCount: 1, phase: 'listening',
    history: [{ type: 'tool', name: 'wait_for_event', call: command.version,
      args: { reason, timeoutSeconds: 60 }, at: since }],
    wake: { kind: 'evidence', reason, since, expires: since + 60000,
      version: command.version, revision: 0, quiet: false },
  }
  const state = { company, tasks: [job], employees: [people[0]],
    sessions: [{ id: job.session, owner: job.owner, turns: 1 }] }
  bindWake(state, job)
  return state
}

test('M84 重投风暴只需一次工作树读取，索引版本变化后回查，停单后不返回旧回执', async () => {
  let stored = parked()
  let reads = 0, writes = 0, kicks = 0, revision = 1
  const store = {
    revision: () => String(revision),
    read: () => { reads++; return structuredClone(stored) },
    write(key, state) { writes++; revision++; stored = structuredClone(state) },
  }
  const send = workOrders({ store, runtime: { kick() { kicks++ } }, available: () => true })
  const first = await send(command)
  assert.equal(first.duplicate, false)
  first.mode = 'cancel'
  for (let i = 0; i < 1000; i++) {
    const ack = await send({ ...command })
    assert.equal(ack.duplicate, true)
    assert.equal(ack.mode, 'evidence')
  }
  assert.deepEqual([reads, writes, kicks], [1, 1, 1])
  revision++
  assert.equal((await send(command)).duplicate, true)
  assert.equal(reads, 2)
  await assert.rejects(send({ ...command, text: '冲突内容' }))
  await assert.rejects(send({ ...command, allow: true }))
  stored.tasks = []
  revision++
  await assert.rejects(send(command))
  assert.deepEqual([writes, kicks], [1, 1])
})

test('M84 订阅绑定原工作与员工，不绑定其他入口增加的轮次，残缺订阅不能变成普通排队', () => {
  const state = parked()
  const [task] = state.tasks
  state.sessions[0].turns++
  assert.ok(validBinding(state, task))
  assert.ok(validWakeJournal(task))
  for (const patch of [{ limit: 9 }, { attempts: 2 }, { goal: '新任务' }, { session: 'other' }]) {
    const next = structuredClone(state)
    Object.assign(next.tasks[0], patch)
    assert.equal(validBinding(next, next.tasks[0]), false)
    assert.throws(() => wakeCommand(next, command))
  }
  wakeCommand(state, command)
  assert.ok(validWakeJournal(task))
  assert.equal(validWakeJournal({ ...task, wake: undefined }), false)
  for (const change of [{ version: 'other' }, { reason: '改写' }, { text: '' },
    { receivedAt: task.wake.expires }, { inputRevision: 1 }, { extra: true }])
    assert.equal(validWakeJournal({ ...task, wake: { ...task.wake, ...change } }), false)
  const reply = { ...task, waitCount: 0, history: [
    { type: 'reply', peer: 'he', at: Date.now(), call: 'invite' },
  ] }
  automaticWake(state, reply, 'reply')
  assert.ok(validWakeJournal(reply))
  assert.equal(validWakeJournal({ ...reply, wake: { ...reply.wake, kind: 'approval' } }), false)
})

test('M84 认领后在模型编码期间过期，发送前复核拦截且不登记第二次费用', async (t) => {
  let now = Date.now(), sent = 0
  t.mock.method(Date, 'now', () => now)
  const modelAdapter = {
    ...chatCompletions,
    encode(input) {
      if (JSON.parse(input.input).workState.last === 'wake') now += 30000
      return chatCompletions.encode(input)
    },
  }
  const f = fixture(t, () => {
    sent++
    return call('wait_for_event', { reason: '核对', timeoutSeconds: 30 })
  }, { modelAdapter })
  f.ledger({ action: 'limit', target: '', calls: 6, usd: null })
  await f.request({ op: 'submit', id: 'agenda', owner: 'lin', engine: 'model', approved: true,
    goal: '确定开放日', source: '', employees: people.slice(0, 1), grants: [], limit: 4,
    routes: [{ owner: 'lin', model: settings.model, alias: settings.model,
      destination: new URL(settings.endpoint).origin }] })
  const [job] = (await f.read(([j]) => j.phase === 'listening')).tasks
  await f.request({ ...command, version: job.wake.version, company: 'venue' })
  const [end] = (await f.read(([j]) => j.phase === 'help')).tasks
  assert.match(end.result, /超时/)
  assert.equal(sent, 1)
  assert.equal(f.ledger().totals.used, 1)
  assert.equal(end.usage.unknown, 0)
})
