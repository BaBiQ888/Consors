import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { test } from 'node:test'
import { setTimeout as pause } from 'node:timers/promises'
import { options } from '../backend/dist/bootstrap/services.js'
import { createHandler } from '../backend/dist/http/gateway.js'
import { openDuty } from '../backend/dist/modules/workforce/index.js'
import { openHarness } from '../backend/dist/modules/employees/runtime.js'
import { openEmployeeRepository } from '../backend/dist/modules/employees/repository.js'
import { createSessions } from '../backend/dist/modules/employees/application/sessions.js'
import { controlled } from '../backend/dist/modules/evaluation/adapters/controlled.js'
import { cases } from '../backend/dist/modules/evaluation/domain/cases.js'
import { score } from '../backend/dist/modules/evaluation/domain/score.js'
import { createConsors } from '../sdk/consors.mjs'
import { call, people } from './work-order-fixture.mjs'

const employee = {
  ...people[0],
  profile: { ...people[0].profile, tools: [...people[0].profile.tools, 'plan_team', 'meeting', 'cite_lines'] },
}
const owner = employee.id
const alias = 'controlled'
const version = 'c'.repeat(64)
const notice = (scenario) => ({
  approved: true, goal: scenario.goal, source: scenario.source, limit: 5,
})
const order = (scenario) => ({
  ...notice(scenario), owner, engine: 'model', employees: [employee], grants: [],
  routes: [{ owner, alias, model: alias, destination: 'http://127.0.0.1:11434' }],
})

async function until(read, phase) {
  for (let i = 0; i < 300; i++) {
    const item = await read()
    if (item?.phase === phase) return item
    await pause(5)
  }
  assert.fail('工作没有到达 ' + phase)
}

// The SDK uses the real v1 handler in-process. Only the model and the
// schedule clock are controlled. No network, persistent company or credentials.
function office(t, transport = controlled) {
  const scope = { client: randomBytes(24).toString('hex'), company: 'venue' }
  const token = randomBytes(32).toString('hex')
  const { settings } = options([], {
    CONSORS_MODEL: alias, CONSORS_INPUT_PER_MILLION: '1', CONSORS_OUTPUT_PER_MILLION: '2',
    CONSORS_OPEN_WORK: JSON.stringify({ ...scope, token, employee, app: 'library' }),
  })
  const store = openEmployeeRepository(':memory:')
  const sessions = createSessions(store.sessionStore)
  let now = new Date(2026, 11, 14, 8, 59, 59).getTime()
  const duty = openDuty({ path: ':memory:', settings, sessions, transport, clock: () => now })
  const harness = openHarness({ store, settings, sessions, duty, env: {}, transport })
  t.after(() => {
    harness.close()
    duty.close()
    sessions.close()
    store.close()
  })
  duty.connectSchedule(harness)
  const handle = createHandler(settings, null, transport, duty, undefined, harness)
  const sdk = createConsors({
    origin: settings.origin, token,
    fetch: (url, init) => handle(new Request(url, {
      ...init, headers: { ...init.headers, host: new URL(url).host },
    })),
  })
  const ledger = (command = {}) => duty.request({ ...scope, action: 'sync', ...command })
  ledger({ action: 'limit', target: '', calls: 40, usd: null })
  const request = (command) => harness.request({ ...scope, ...command })
  async function entry(kind, scenario, phase) {
    const source = {
      kind, id: ['mission', 'delegate'].includes(kind) ? owner : 'venue' + kind,
      ...(kind === 'meeting' ? { topic: 1 } : {}),
    }
    if (kind === 'schedule') {
      const plan = ledger({
        action: 'schedule', operation: 'create', id: source.id,
        input: {
          mode: 'autonomous', engine: 'model', authorized: true, title: '开馆通知',
          time: '09:00', count: 2, order: {
            ...order(scenario), origin: source, id: source.id, preferences: [{ owner, text: '' }],
          },
        },
      }).schedules[0]
      now = plan.next
      duty.tick()
    } else {
      await request({ ...order(scenario), op: 'submit', id: 'job_' + kind, origin: { ...source, version } })
    }
    return until(async () => (await request({ op: 'entry', origin: source })).items[0], phase)
  }
  async function checkLedger(calls) {
    const { tasks, sessions } = await request({ op: 'read' })
    assert.equal(sessions.length, 1)
    assert.equal(sessions[0].turns, calls)
    assert.ok(tasks.every((task) => task.session === sessions[0].id))
    const { items } = await request({ op: 'workStatus', owner, limit: 50 })
    for (const task of tasks) {
      const current = items.find((item) => item.source === 'harness' && item.id === task.id)
      assert.equal(current?.owner, owner)
      assert.equal(current.state, task.phase === 'listening' ? 'waiting' : task.phase)
      assert.equal(current.origin?.kind, task.origin?.kind)
    }
    const { jobs, totals } = ledger()
    assert.equal(jobs.length, calls)
    assert.equal(totals.used, calls)
    assert.equal(totals.amount, calls * 15)
    assert.equal(totals.held, 0)
    assert.ok(jobs.every((job) => job.harness && job.owner === owner))
    return tasks
  }
  return { entry, request, sdk, checkLedger }
}

test('M88 版本化来源、到期计划和 SDK 同人同会话，按各单证据独立交付或求助', async (t) => {
  const { entry, sdk, checkLedger } = office(t)
  const origins = ['private', 'agent', 'audit', 'mission', 'delegate', 'team', 'chat', 'meeting', 'revision', 'schedule']
  const expected = new Map()
  for (const [i, kind] of origins.entries()) {
    const scenario = i % 2 ? cases.missing : cases.confirmed
    const card = await entry(kind, scenario, scenario === cases.missing ? 'help' : 'done')
    assert.equal(card.owner, owner)
    assert.equal(card.used, 2)
    assert.deepEqual(card.usage, { input: 14, output: 8, unknown: 0 })
    assert.ok(!JSON.stringify(card).includes(scenario.canary))
    expected.set(card.id, scenario)
  }
  const id = 'notice'
  await sdk.submit({ id, ...notice(cases.confirmed) })
  const delivered = await until(() => sdk.status({ id }), 'done')
  assert.equal(delivered.result, '周三开馆。')
  const tasks = await checkLedger(2 * (origins.length + 1))
  assert.equal(tasks.length, origins.length + 1)
  for (const task of tasks) {
    const scenario = task.origin ? expected.get(task.id) : cases.confirmed
    const actions = task.history.flatMap((event) => {
      if (event.type === 'tool' && event.audit?.code === 'OK') return [event.name]
      if (event.type === 'finish') return ['finish']
      return event.type === 'help' && event.name === 'help' ? ['help'] : []
    })
    assert.ok(score(scenario, {
      phase: task.phase, result: task.result, actions, calls: task.attempts,
    }).passed, task.origin?.kind ?? 'sdk')
  }
})

// A different controlled adapter elects to wait rather than ask immediately.
// Only evidence received in this task's own history can authorize its result.
async function waiting(url, init) {
  const { history } = JSON.parse(JSON.parse(init.body).messages.at(-1).content)
  if (!history.some((event) => event.name === 'read_source')) return controlled(url, init)
  const wake = history.findLast((event) => event.type === 'wake')
  if (!wake) return call('wait_for_event', { reason: '请确认开馆日期。', timeoutSeconds: 60 })
  return wake.text === '已确认周三' ? call('finish', { text: '周三开馆。' })
    : call('help', { text: '请确认开馆日期。' })
}

async function pending(t) {
  const officeState = office(t, waiting)
  const { entry, sdk, request } = officeState
  const { id, origin } = await entry('meeting', cases.missing, 'listening')
  const ticket = await request({ op: 'entryWait', id, origin })
  const evidence = {
    id, origin, op: 'entryEvidence', version: ticket.version, revision: ticket.revision,
    eventId: 'confirmation', approved: true, text: '已确认周三',
  }
  const appId = 'app'
  await sdk.submit({ id: appId, ...notice(cases.missing) })
  const app = await until(() => sdk.status({ id: appId }), 'listening')
  assert.equal(ticket.reason, app.wake.reason)
  const extra = {
    id: appId, wakeVersion: app.wake.version, revision: app.wake.revision,
    eventId: 'confirmation', approved: true, text: '尚未确认',
  }
  return { ...officeState, evidence, extra }
}

test('M88 同人同时等待两单，原入口与 SDK 的补证分别唤醒，重放不再计费', async (t) => {
  const { request, sdk, checkLedger, evidence, extra } = await pending(t)
  await assert.rejects(request({ ...evidence, origin: { ...evidence.origin, topic: 0 } }))
  await assert.rejects(sdk.evidence({ ...extra, wakeVersion: evidence.version }), { code: 'CONFLICT' })
  await checkLedger(4)
  await request(evidence)
  const page = { op: 'entry', origin: { kind: 'meeting', id: evidence.origin.id, topic: 1 } }
  const result = await until(async () => (await request(page)).items[0], 'done')
  assert.equal(result.result, '周三开馆。')
  assert.equal((await sdk.status({ id: extra.id })).phase, 'listening')
  await sdk.evidence(extra)
  await until(() => sdk.status({ id: extra.id }), 'help')
  assert.ok((await request(evidence)).duplicate)
  await sdk.evidence(extra)
  await checkLedger(6)
})

test('M88 版本不符不能停止，停止和平台撤权后旧补证均不能重启或记账', async (t) => {
  const { request, sdk, checkLedger, evidence, extra } = await pending(t)
  const { id, origin } = evidence
  await assert.rejects(request({ op: 'stop', id, origin: { ...origin, version: 'd'.repeat(64) } }))
  await request({ op: 'stop', id, origin })
  assert.equal((await sdk.status({ id: extra.id })).phase, 'listening')
  await request({ op: 'restrict', people: [], permits: [] })
  await assert.rejects(request(evidence))
  await assert.rejects(sdk.evidence(extra), { code: 'CONFLICT' })
  assert.equal((await sdk.status({ id: extra.id })).phase, 'stopped')
  assert.ok((await checkLedger(4)).every((task) => task.phase === 'stopped'))
})
