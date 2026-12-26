import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { DatabaseSync } from 'node:sqlite'
import { config } from '../backend/dist/http/gateway.js'
import { openDuty } from '../backend/dist/modules/workforce/application/duty.js'
import { dueRows } from '../backend/dist/modules/workforce/persistence/rows.js'
import { openHarness } from '../backend/dist/modules/employees/runtime.js'
import { openEmployeeRepository } from '../backend/dist/modules/employees/application/recovery.js'
import { createSessions } from '../backend/dist/modules/employees/application/sessions.js'
import { call, people } from './work-order-fixture.mjs'

const start = new Date(2026, 11, 14, 8, 59, 59).getTime()
const day = 24 * 3600000
const identity = { client: 'c'.repeat(48), company: 'studio' }
const id = 'morning'
const owner = people[0].id
const order = {
  id,
  origin: { kind: 'schedule', id },
  owner,
  employees: [people[0]],
  approved: true,
  engine: 'model',
  goal: '核对开放日期',
  source: '书店周五开放。',
  limit: 3,
  preferences: [{ owner, text: '' }],
  grants: [],
  routes: [{ owner, alias: 'fixture', model: 'fixture', destination: 'http://127.0.0.1:11434' }],
}
const input = {
  mode: 'autonomous',
  engine: 'model',
  authorized: true,
  title: '开店日程',
  time: '09:00',
  count: 2,
  order,
}
const action = (operation, extra = {}) => ({ action: 'schedule', operation, id, ...extra })
const create = (patch = {}) => action('create', { input: { ...input, ...patch } })
const preview = (run = 'first') => action('preview', { run })

async function until(condition) {
  for (let i = 0; i < 200; i++) {
    const result = await condition()
    if (result) return result
    await wait(5)
  }
  assert.fail('自主计划未进入预期状态')
}

function office(t, reply = () => call('finish', { text: '周五开放。' }), wrap = (h) => h) {
  const dir = mkdtempSync(join(tmpdir(), 'consors-recurring-'))
  const path = join(dir, 'duty.sqlite')
  const seen = []
  let now = start,
    duty,
    harness,
    sessions,
    store
  const settings = config({ CONSORS_MODEL: 'fixture' })
  function open() {
    store = openEmployeeRepository(join(dir, 'employees.sqlite'))
    sessions = createSessions(store.sessionStore)
    duty = openDuty({ path, settings, sessions, clock: () => now })
    harness = openHarness({
      store,
      settings,
      sessions,
      duty,
      env: {},
      transport: async (_url, options) => {
        seen.push(JSON.parse(options.body))
        return reply(seen.length, options.signal)
      },
    })
    duty.connectSchedule(wrap(harness))
  }
  function close() {
    harness.close()
    duty.close()
    sessions.close()
    store?.close()
    store = undefined
  }
  open()
  t.after(() => {
    close()
    rmSync(dir, { recursive: true, force: true })
  })
  const send = (patch = {}) => duty.request({ ...identity, action: 'sync', ...patch })
  const ask = (patch) => harness.request({ ...identity, ...patch })
  const plan = () => send().schedules[0]
  const latest = async (phase) =>
    until(async () => {
      const response = await ask({ op: 'entry', origin: { kind: 'schedule', id } })
      return response.items[0]?.phase === phase && response.items[0]
    })
  send({ action: 'limit', target: '', calls: 40, usd: null })
  return {
    ask,
    send,
    plan,
    latest,
    seen,
    settings,
    path,
    close,
    tick(at) {
      now = at
      duty.tick()
    },
    restart(at) {
      close()
      now = at
      open()
    },
  }
}

test('M81 周期授权限制材料、工具和期限，按空间隔离，撤销清除私有快照', (t) => {
  const q = office(t)
  for (const patch of [
    { authorized: false },
    { count: 0 },
    { count: 8 },
    { time: '25:00' },
    { order: { ...order, employees: people.slice(0, 2) } },
    { order: { ...order, source: '书'.repeat(12001) } },
    { order: { ...order, grants: [{ kind: 'mcp' }] } },
    { order: { ...order, preferences: [{ owner, text: '未确认的偏好' }] } },
    { order: { ...order, limit: 25 } },
    { order: { ...order, routes: [{ ...order.routes[0], destination: 'https://wrong.invalid' }] } },
  ])
    assert.throws(() => q.send(create(patch)), { name: 'DutyError' })
  const plan = q.send(create()).schedules[0]
  assert.equal(plan.expires, start + 7 * day)
  assert.equal(plan.next, start + 1000)
  assert.match(plan.version, /^[a-f0-9]{64}$/)
  assert.deepEqual(q.send(create()).schedules, [plan])
  assert.throws(() => q.send(create({ count: 3 })), /变更/)
  assert.doesNotMatch(JSON.stringify(q.send()), /周五开放|核对开放日期|127\.0\.0\.1|ccccc|profile/)
  assert.deepEqual(q.send({ company: 'other' }).schedules, [])
  assert.throws(() => q.send({ ...preview(), client: 'd'.repeat(48) }))
  q.send(action('revoke'))
  assert.deepEqual(q.send().schedules, [])
  assert.throws(() => q.send(create()))
  q.close()
  const db = new DatabaseSync(q.path, { readOnly: true })
  try {
    assert.equal(db.prepare('SELECT count(*) AS n FROM watch_checks').get().n, 0)
    assert.equal(db.prepare('SELECT plan FROM schedules').get().plan, null)
  } finally {
    db.close()
  }
})

test('M81 周期试跑与自动任务共用授权次数、长期会话、账本与来源，重启不补发', async (t) => {
  const q = office(t, (n) =>
    n % 2 ? call('read_source') : call('finish', { text: '已核对周五开放。' }),
  )
  const plan = q.send(create()).schedules[0]
  q.send(preview())
  q.send(preview())
  const first = await q.latest('done')
  assert.equal(first.used, 2)
  assert.deepEqual(first.origin, { kind: 'schedule', id, version: plan.version })
  assert.match(first.result, /周五开放/)
  assert.equal(q.plan().remaining, 1)
  q.restart(start + 65000)
  assert.equal(q.plan().next, start + day + 1000)
  q.send(preview())
  assert.equal(q.seen.length, 2)
  q.tick(start + day + 1000)
  q.tick(start + day + 1000)
  await until(() => q.plan().last !== first.id)
  const second = await q.latest('done')
  assert.notEqual(first.id, second.id)
  assert.equal(q.plan().remaining, 0)
  assert.equal(q.plan().next, null)
  assert.throws(() => q.send(preview('third')))
  assert.equal(q.seen.length, 4)
  assert.doesNotMatch(JSON.stringify(q.seen[2]), /已核对周五开放/)
  const { sessions } = await q.ask({ op: 'sessions' })
  assert.equal(sessions.length, 1)
  assert.equal(sessions[0].turns, 4)
  const ledger = q.send()
  assert.equal(ledger.totals.used, 4)
  assert.ok(ledger.jobs.every((j) => j.harness && j.target === id))
  q.close()
  const db = new DatabaseSync(q.path, { readOnly: true })
  try {
    const { mark } = db.prepare('SELECT mark FROM watch_checks WHERE id=?').get(id)
    assert.equal(JSON.parse(mark).issued.length, 2)
    assert.doesNotMatch(mark, /书店|开放|ccccc|profile|client|order/)
  } finally {
    db.close()
  }
})

test('M81 周期停在求助时阻止下一单，计划预算不足与员工授权撤回均不发包', async (t) => {
  const q = office(t)
  q.send({ action: 'limit', target: id, calls: 0, usd: null })
  q.send(create())
  q.tick(start + 1000)
  const first = await q.latest('help')
  assert.match(first.result, /额度/)
  q.tick(start + day + 1000)
  await until(() => q.plan().next === null)
  assert.equal(q.plan().remaining, 1)
  assert.equal(q.plan().last, first.id)
  await q.ask({ op: 'restrict', people: [], permits: [] })
  assert.equal(q.plan().locked, true)
  assert.throws(() => q.send(action('resume')))
  assert.deepEqual(q.seen, [])
})

test('M81 周期暂停停止在途模型，保留未决费用，恢复不得重发未知调用', async (t) => {
  const response = Promise.withResolvers()
  const q = office(t, () => response.promise)
  q.send(create())
  q.send(preview())
  await until(() => q.seen.length)
  q.send(action('pause'))
  const previous = await q.latest('uncertain')
  response.resolve(call('finish', { text: '迟到结果' }))
  assert.equal(q.plan().next, null)
  q.send(action('resume'))
  q.tick(start + 1000)
  await until(() => q.plan().next === null)
  assert.equal(q.plan().last, previous.id)
  assert.equal(q.send().totals.used, 1)
  assert.equal(q.seen.length, 1)
  assert.doesNotMatch((await q.latest('uncertain')).result, /迟到结果/)
  q.send(action('revoke'))
  assert.equal(q.send().schedules.length, 0)
})

test('M81 周期到期或模型绑定变化时必须重新授权，其他记录继续可读', (t) => {
  const q = office(t)
  q.send(create())
  q.settings.key = 'synthetic-change'
  q.tick(start + 1000)
  assert.equal(q.plan().locked, true)
  q.send(action('revoke'))
  const nextId = 'weekly'
  q.send({
    ...create({ order: { ...order, id: nextId, origin: { kind: 'schedule', id: nextId } } }),
    id: nextId,
  })
  q.tick(start + 8 * day)
  assert.equal(q.plan().next, null)
  assert.match(q.plan().issue, /过期/)
  assert.deepEqual(q.seen, [])
})

test('M81 周期提交确认丢失时停在原编号，重启不重试，同一试跑不再消耗次数', async (t) => {
  const q = office(t, undefined, (service) => ({
    async request(command) {
      const result = await service.request(command)
      if (command.op === 'submit') throw Error('模拟确认丢失')
      return result
    },
  }))
  q.send(create())
  q.send(preview())
  const first = await q.latest('done')
  q.restart(start + day + 1000)
  assert.equal(q.plan().next, null)
  assert.equal(q.plan().last, first.id)
  assert.match(q.plan().issue, /核对/)
  q.send(preview())
  assert.equal(q.plan().remaining, 1)
  assert.equal(q.seen.length, 1)
})

test('M81 试跑回执晚于暂停时不能恢复日期，暂停计划到期清除授权材料', async (t) => {
  const ack = Promise.withResolvers()
  const q = office(t, undefined, (service) => ({
    async request(command) {
      const value = await service.request(command)
      if (command.op === 'submit') await ack.promise
      return value
    },
  }))
  q.send(create())
  q.send(preview())
  await q.latest('done')
  q.send(action('pause'))
  ack.resolve()
  await wait(5)
  assert.equal(q.plan().next, null)
  q.tick(start + 8 * day)
  assert.equal(q.plan().locked, true)
  assert.match(q.plan().issue, /过期/)
  assert.equal(q.seen.length, 1)
  q.close()
  const db = new DatabaseSync(q.path, { readOnly: true })
  try {
    assert.equal(db.prepare('SELECT count(*) AS n FROM watch_checks').get().n, 0)
  } finally {
    db.close()
  }
})

test('M81 首次提交被拒时保留原编号，重启后恢复或试跑不得重发', async (t) => {
  let attempts = 0
  const q = office(t, undefined, (service) => ({
    async request(command) {
      if (command.op === 'submit') {
        attempts++
        throw Error('模拟接单前断开')
      }
      return service.request(command)
    },
  }))
  q.send(create())
  q.send(preview())
  const last = q.plan().last
  assert.ok(last)
  assert.equal(q.plan().next, null)
  await wait(5)
  q.restart(start + 65000)
  q.send(action('resume'))
  assert.equal(q.plan().next, start + day + 1000)
  q.send(preview())
  q.send(preview('second'))
  await until(() => q.plan().next === null)
  q.tick(start + day + 1000)
  assert.equal(q.plan().last, last)
  assert.equal(q.plan().remaining, 1)
  assert.equal(attempts, 1)
  assert.equal(q.seen.length, 0)
  assert.equal(q.send().totals.used, 0)
})

test('M81 同时到期的计划跨页扫描，前页仍排队时不遗漏也不重复', () => {
  const db = new DatabaseSync(':memory:')
  try {
    const due = dueRows(db)
    const insert = db.prepare('INSERT INTO schedules(space,id,plan,source,next) VALUES(?,?,?,?,?)')
    const pause = db.prepare('UPDATE schedules SET next=NULL WHERE space=? AND id=?')
    for (let i = 0; i < 260; i++) insert.run('space', String(i), '{}', null, start)
    insert.run('space', 'future', '{}', null, start + 1)
    const ids = new Set()
    for (const row of due(start)) {
      assert.equal(ids.has(row.id), false)
      ids.add(row.id)
      if (ids.size > 128) pause.run(row.space, row.id)
    }
    assert.equal(ids.size, 260)
    assert.equal(ids.has('future'), false)
    assert.equal(Array.from(due(start)).length, 128)
    assert.equal(Array.from(due(start + 1)).length, 129)
  } finally {
    db.close()
  }
})

test('M107 每周与工作日计划绑定具体周期，计划撤销后不触发也不沿用原单', async t => {
  const q = office(t)
  assert.throws(() => q.send(create({ cadence: 'weekly', weekday: 7 })))
  const first = q.send(create({ cadence: 'weekly', weekday: 1 })).schedules[0]
  assert.equal(first.next, start + 1000)
  assert.equal(first.expires, start + 14 * day)
  assert.throws(() => q.send(create({ cadence: 'weekly', weekday: 2 })), /变更/)
  q.tick(first.next)
  await q.latest('done')
  assert.equal(q.plan().next, start + 1000 + 7 * day)
  q.send(action('revoke'))
  q.tick(start + 1000 + 7 * day)
  assert.equal(q.seen.length, 1)
  assert.equal(q.plan(), undefined)
  const next = 'weekdays'
  const plan = q.send({ ...create({ cadence: 'workdays', order: { ...order, id: next,
    origin: { kind: 'schedule', id: next } } }), id: next }).schedules[0]
  assert.equal(plan.cadence, 'workdays')
  assert.equal(plan.next, start + 1000 + 8 * day)
})
