import assert from 'node:assert/strict'
import { test } from 'node:test'
import { call, fixture, people, settings } from './work-order-fixture.mjs'
import { workOrders } from '../backend/dist/modules/employees/application/commands.js'

const version = 'd'.repeat(64)
const meeting = { kind: 'meeting', id: 'venue', topic: 2, version }
const wait = (id, origin = meeting) => ({ op: 'entryWait', id, origin })
const evidence = ({ id, version, revision }, origin = meeting, text = '确认周三。') => ({
  op: 'entryEvidence', origin, id, version, revision, eventId: 'notice', text, approved: true,
})
const submit = (id, origin = meeting, count = 1) => ({
  id, op: 'submit', approved: true, owner: 'lin', origin, engine: 'model', limit: 8,
  goal: '核实开馆时间。', source: '仅本单可见的材料', grants: [],
  employees: people.slice(0, count),
  routes: people.slice(0, count).map(({ id }) => ({
    owner: id, alias: settings.model, model: settings.model, destination: new URL(settings.endpoint).origin,
  })),
})

const listen = () => call('wait_for_event', { reason: '开馆日期是什么？', timeoutSeconds: 60 })
function office(t, decide = ({ history }) => {
  const observation = history.findLast((e) => e.type === 'wake')
  if (!observation) return listen()
  return observation.text.includes('周三')
    ? call('finish', { text: '周三开馆。' })
    : call('help', { text: '仍需确认。' })
}) {
  const f = fixture(t, (_, { body }) => decide(JSON.parse(JSON.parse(body).messages.at(-1).content)))
  f.ledger({ action: 'limit', target: '', calls: 12, usd: null })
  return f
}

test('M88 来源只读本单等待，补证后由同一员工按观察交付或求助', async (t) => {
  const f = office(t)
  const chat = { kind: 'chat', id: 'venue', version }
  for (const [id, origin, text, phase] of [
    ['date', meeting, '确认周三。', 'done'],
    ['verify', chat, '尚待核对。', 'help'],
  ]) {
    await f.request(submit(id, origin))
    const { tasks } = await f.read((tasks) => tasks.some((j) => j.id === id && j.phase === 'listening'))
    const job = tasks.find((j) => j.id === id)
    const { version: wakeVersion, revision, expires, reason, quiet } = job.wake
    const ticket = await f.request(wait(id, origin))
    assert.deepEqual(ticket, { id, owner: 'lin', version: wakeVersion, revision, expires, reason, quiet })
    const command = evidence(ticket, origin, text)
    assert.deepEqual(await f.request(command), {
      id, mode: 'evidence', accepted: true, version: wakeVersion, revision: revision + 1, duplicate: false,
    })
    const board = await f.read((tasks) => tasks.some((j) => j.id === id && j.phase === phase))
    assert.equal(board.sessions.length, 1)
    assert.equal(board.sessions[0].id, job.session)
    assert.equal((await f.request(command)).duplicate, true)
    await assert.rejects(f.request(wait(id, origin)))
    const { version: _, ...source } = origin
    const [card] = (await f.request({ op: 'entry', origin: source, id })).items
    assert.equal(card.phase, phase)
    assert.equal(card.used, 2)
    assert.doesNotMatch(JSON.stringify(card), /仅本单可见的材料|开馆日期是什么|确认周三|尚待核对/)
  }
  assert.equal(f.ledger().totals.used, 4)
})

test('M88 议题、来源版本、等待修订和授权分别校验，过期或撤权时不唤醒', async (t) => {
  const f = office(t)
  const id = 'meeting'
  await f.request(submit(id))
  await f.read(([job]) => job.phase === 'listening')
  const ticket = await f.request(wait(id))
  const send = evidence(ticket)
  for (const extra of [
    { id: 'unrelated' }, { company: 'other' }, { client: 'b'.repeat(48) },
    { origin: { ...meeting, topic: 1 } }, { origin: { ...meeting, version: 'e'.repeat(64) } },
    { origin: { kind: 'meeting', id: meeting.id, topic: 2 } },
    { origin: { ...meeting, id: 'elsewhere' } }, { origin: { kind: 'chat', id: meeting.id, version } },
    { mode: 'cancel' }, { owner: 'he' },
  ]) {
    await assert.rejects(f.request({ ...wait(id), ...extra }))
    await assert.rejects(f.request({ ...send, ...extra }))
  }
  for (const extra of [
    { approved: false }, { version: 'stale' }, { revision: 1 },
    { text: 'a'.repeat(1201) }, { eventId: '' }, { grants: [] },
  ]) await assert.rejects(f.request({ ...send, ...extra }))
  const clock = t.mock.method(Date, 'now', () => ticket.expires)
  try {
    await assert.rejects(f.request(wait(id)))
    await assert.rejects(f.request(send))
  } finally {
    clock.mock.restore()
  }
  await f.request({ op: 'restrict', people: [], permits: [] })
  await assert.rejects(f.request(wait(id)))
  await assert.rejects(f.request(send))
  assert.equal((await f.request()).tasks[0].phase, 'stopped')
  assert.equal(f.ledger().totals.used, 1)
})

test('M88 静默补证跨重启和后台重放只收件一次，不自动恢复', async (t) => {
  const f = office(t)
  const id = 'quiet'
  await f.request(submit(id))
  await f.read(([job]) => job.phase === 'listening')
  const first = await f.request(wait(id))
  await f.request({
    op: 'wake', id, mode: 'quiet', version: first.version, revision: first.revision, approved: true,
  })
  await assert.rejects(f.request(evidence(first)))
  const silent = await f.request(wait(id))
  assert.equal(silent.quiet, true)
  const send = evidence(silent)
  assert.equal((await f.request(send)).duplicate, false)
  f.close()
  f.open()
  await assert.rejects(f.request(wait(id)))
  assert.equal((await f.request(send)).duplicate, true)
  await assert.rejects(f.request({ ...send, text: '改为周四。' }))
  const { origin, ...same } = send
  assert.equal((await f.request({ ...same, op: 'wake', mode: 'evidence' })).duplicate, true)
  assert.equal(f.ledger().totals.used, 1)
  await f.request({
    op: 'wake', id, mode: 'resume', version: silent.version, revision: silent.revision + 1, approved: true,
  })
  await f.read(([job]) => job.phase === 'done')
  assert.equal(f.ledger().totals.used, 2)
})

test('M88 来源卡展示同事等待时不返回同事的模型问题或接收其补证', async (t) => {
  const f = office(t, ({ employee }) => employee === people[1].name
    ? listen() : call('request_review', { to: 'he', text: '请核实日期。' }))
  await f.request(submit('peer', meeting, 2))
  const [parent, child] = (await f.read((jobs) => jobs[1]?.phase === 'listening')).tasks
  for (const id of [parent.id, child.id]) {
    await assert.rejects(f.request(wait(id)))
    await assert.rejects(f.request(evidence({ id, ...child.wake })))
  }
  await f.request({ op: 'stop', origin: meeting, id: parent.id })
  assert.equal(f.ledger().totals.used, 2)
})

test('M88 未命中的入口查询不读取整树，也不触发后台预览', async () => {
  let reads = 0
  const send = workOrders({
    store: { hasEntry: () => false, read() { reads++ } },
    available: () => true, snapshot: assert.fail, runtime: { kick: assert.fail },
  })
  const scope = { client: 'a'.repeat(48), company: 'venue' }
  await assert.rejects(send({ ...scope, ...wait('absent') }))
  await assert.rejects(send({ ...scope, ...evidence({ id: 'absent', version: 'missing', revision: 0 }) }))
  assert.equal(reads, 0)
})
