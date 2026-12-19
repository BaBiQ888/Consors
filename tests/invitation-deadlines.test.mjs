import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate as flush } from 'node:timers/promises'
import { call, fixture, people, settings } from './work-order-fixture.mjs'
import { inviteTTL } from '../backend/dist/modules/employees/application/invitation-journal.js'

const origin = { kind: 'meeting', id: 'library', topic: 0 }
const staff = people.slice(0, 2)
const order = {
  op: 'submit',
  approved: true,
  id: 'book',
  owner: 'lin',
  engine: 'model',
  origin: { ...origin, version: 'c'.repeat(64) },
  goal: '安排发布会。',
  source: '仅供接受后的工作读取',
  limit: 8,
  employees: staff,
  grants: [],
  routes: staff.map(({ id }) => ({
    owner: id,
    model: settings.model,
    alias: settings.model,
    destination: new URL(settings.endpoint).origin,
  })),
}
const question = '核对日期时还需哪些材料？'
const ask = () =>
  call('invite_work', {
    base: 0,
    reason: '需要核对日期',
    requests: [{ part: '日期', to: 'he', text: question }],
  })
const accept = () =>
  call('respond_invite', { version: 1, decision: 'accept', text: '已承接核查。' })

function office(t, reply) {
  const calls = []
  const f = fixture(t, async (_, { body }) => {
    const input = JSON.parse(JSON.parse(body).messages.at(-1).content)
    calls.push(input)
    if (input.employee === staff[1].name) return reply(input)
    const response = input.history.find((e) => e.type === 'reply')
    return !response
      ? ask()
      : response.outcome === 'done'
        ? call('finish', { text: '已经核实。' })
        : call('help', { text: '请确认是否需要调整。' })
  })
  f.ledger({ action: 'limit', target: '', calls: 10, usd: null })
  const entry = async () => (await f.request({ op: 'entry', origin })).items[0]
  async function until(check) {
    for (let i = 0; i < 100; i++) {
      await flush()
      const current = await entry()
      if (check(current)) return current
    }
    assert.fail('未等到预期的来源状态')
  }
  return { ...f, calls, entry, until }
}

test('M82 排队邀请在截止时释放，接收人仍被其他工作占用也能通知发起人', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.now() })
  const f = office(t, () => assert.fail('超时邀请不能再调用模型'))
  const release = f.gate('he')
  try {
    await f.request(order)
    const waiting = await f.until((item) => item.invitations?.waiting === 1)
    await flush()
    assert.equal(waiting.phase, 'waiting')
    assert.doesNotMatch(JSON.stringify(waiting), /核对日期时|仅供接受后/)
    const status = async () => (await f.request({ op: 'workStatus', owner: 'he' })).items[0]
    assert.equal((await status()).step, '邀请待回应')
    t.mock.timers.tick(inviteTTL - 1)
    await flush()
    assert.equal((await f.entry()).invitations.waiting, 1)
    t.mock.timers.tick(1)
    const final = await f.until((item) => item.phase === 'help')
    assert.equal(final.invitations.expired, 1)
    assert.equal(final.invitations.waiting, 0)
    assert.equal(final.used, 2)
    const record = await status()
    assert.equal(record.step, '邀请已超时')
    assert.equal(record.state, 'history')
    assert.equal(f.calls.at(-1).history.find((e) => e.type === 'reply').decision, 'expired')
  } finally {
    await release()
  }
  await flush()
  assert.equal(f.calls.length, 2)
  assert.equal((await f.request()).sessions.length, 1)
  assert.equal(f.ledger().totals.used, 2)
})

test('M82 停机跨过回应期限，重启只记录一条到期回复，重复提交不扣费', async (t) => {
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  const f = office(t, () => assert.fail('过期时不应投递'))
  const release = f.gate('he')
  await f.request(order)
  await f.until((item) => item.invitations?.waiting)
  f.close()
  await release()
  now += inviteTTL + 1000
  f.open()
  await f.until((item) => item.phase === 'help')
  f.close()
  f.open()
  await f.request(order)
  const { tasks } = await f.request()
  assert.equal(tasks[0].history.filter((e) => e.type === 'reply').length, 1)
  assert.equal(tasks[1].attempts, 0)
  assert.equal((await f.entry()).invitations.expired, 1)
  assert.equal(f.ledger().totals.used, 2)
})

test('M82 已付费的回应迟到时只核账，不能接受、读取或重复唤醒', async (t) => {
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  const f = office(t, () => {
    now += inviteTTL + 1
    return accept()
  })
  await f.request(order)
  const final = await f.until((item) => item.phase === 'help')
  assert.equal(final.invitations.expired, 1)
  assert.equal(final.usage.unknown, 0)
  assert.equal(f.ledger().totals.used, 3)
  assert.equal(f.calls.length, 3)
  assert.doesNotMatch(JSON.stringify(await f.request()), /已承接核查/)
})

test('M82 未知的迟到回应保留人工核账，期限不能代替确认', async (t) => {
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  const f = office(t, () => {
    now += inviteTTL + 1
    throw Error('回执丢失')
  })
  await f.request(order)
  const item = await f.until((item) => item.attention?.phase === 'uncertain')
  assert.equal(item.invitations.expired, 0)
  assert.equal(item.invitations.blocked, 1)
  assert.equal(item.phase, 'waiting')
  f.close()
  f.open()
  const { tasks } = await f.request()
  assert.equal(tasks[1].phase, 'uncertain')
  assert.ok(!tasks[0].history.some((e) => e.type === 'reply'))
  await f.request({ op: 'resolve', id: tasks[1].id, call: tasks[1].pending.id, approved: true })
  assert.equal((await f.entry()).phase, 'stopped')
  assert.equal(f.calls.length, 2)
})

test('M82 接受后不再受邀请倒计时影响，原入口只统计当前进度', async (t) => {
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  const pending = Promise.withResolvers()
  const f = office(t, ({ history }) =>
    history.some((e) => e.type === 'answer') ? pending.promise : accept(),
  )
  await f.request(order)
  const active = await f.until((item) => item.invitations?.accepted === 1)
  assert.equal(active.invitations.waiting, 0)
  assert.equal(active.open, true)
  now += inviteTTL + 5000
  pending.resolve(call('finish', { text: '仅发给负责人核对的回信。' }))
  const done = await f.until((item) => item.phase === 'done')
  assert.equal(done.invitations.done, 1)
  assert.equal(done.invitations.accepted, 0)
  assert.equal(done.invitations.expired, 0)
  assert.ok(done.deliveryVersion)
  assert.doesNotMatch(JSON.stringify(done), /仅发给负责人|仅供接受后|核对日期时/)
  const other = await f.request({ op: 'entry', origin: { ...origin, topic: 1 } })
  assert.deepEqual(other.items, [])
})
