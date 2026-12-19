import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { call, fixture, people, settings } from './work-order-fixture.mjs'

const origin = { kind: 'chat', id: 'announcement' }
const source = '内部材料只限本单。'.repeat(450) + '场馆北门'
const draft = '活动安排已核实。'.repeat(400)
const submit = {
  op: 'submit', id: 'notice', owner: 'lin', employees: people.slice(0, 1),
  approved: true, engine: 'model', limit: 6, goal: '核对活动安排并交稿',
  source, grants: [], origin: { ...origin, version: 'c'.repeat(64) },
  routes: [{ owner: 'lin', model: settings.model, alias: settings.model,
    destination: new URL(settings.endpoint).origin }],
}

function inspect(path) {
  const db = new DatabaseSync(path, { readOnly: true })
  try {
    const body = db.prepare('SELECT body FROM m72_state').get().body
    assert.doesNotMatch(body, /内部材料|活动安排已核实/)
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), [])
    return db.prepare('SELECT count(*) AS n FROM employee_work_payloads').get().n
  } finally {
    db.close()
  }
}

function office(t) {
  const observations = []
  const f = fixture(t, (_, { body }) => {
    const { history } = JSON.parse(JSON.parse(body).messages.at(-1).content)
    observations.push(history)
    const original = history.find((e) => e.name === 'read_source')
    if (!original) return call('read_source')
    if (!original.text.includes('场馆北门')) return call('help', { text: '资料不完整' })
    const answer = history.find((e) => e.type === 'wake')
    if (!answer) return call('wait_for_event', { reason: '请确认日期', timeoutSeconds: 60 })
    if (answer.text === '周三') return call('finish', { text: draft })
    return call('help', { text: '日期待核对' })
  })
  f.ledger({ action: 'limit', target: '', calls: 6, usd: null })
  return { ...f, observations }
}

async function parked(f) {
  await f.request(submit)
  const [job] = (await f.read(([task]) => task.phase === 'listening')).tasks
  const page = await f.request({ op: 'entry', origin })
  assert.equal(page.items[0].wake.received, false)
  assert.doesNotMatch(JSON.stringify(page), /内部材料|场馆北门|workText|payloads/)
  f.close()
  assert.equal(inspect(f.path), 2)
  f.open()
  return {
    op: 'wake', mode: 'evidence', id: job.id, version: job.wake.version,
    revision: job.wake.revision, approved: true, eventId: 'answer', text: '周三',
  }
}

test('M85 长材料与工具历史重启后原会话补证，交稿引用复用、验收版本稳定且清单回收', async (t) => {
  const f = office(t)
  const send = await parked(f)
  await f.request(send)
  const board = await f.read(([task]) => task.phase === 'done')
  const [job] = board.tasks
  assert.equal(board.sessions.length, 1)
  assert.equal(board.sessions[0].turns, 3)
  assert.equal(job.result, draft)
  assert.ok(f.observations[2].some((item) => item.text.includes(source)))
  assert.doesNotMatch(JSON.stringify(f.observations), /workText|payloads|result_ref/)
  f.close()
  assert.equal(inspect(f.path), 3)
  f.open()
  const [item] = (await f.request({ op: 'entry', origin })).items
  assert.equal(item.result, draft)
  assert.equal(item.deliveryVersion, job.deliveryVersion)
  assert.equal((await f.request(send)).duplicate, true)
  await f.request({ op: 'acceptDelivery', id: item.id, deliveryVersion: item.deliveryVersion, approved: true })
  await f.request({ op: 'remove', id: item.id, approved: true })
  assert.equal(f.ledger().totals.used, 3)
  await assert.rejects(f.request(send))
  f.close()
  assert.equal(inspect(f.path), 0)
  f.open()
  await assert.rejects(f.request(submit))
})

test('M85 同一份长历史遇到未确认日期转求助，撤权后不再接收旧订阅', async (t) => {
  const f = office(t)
  const send = await parked(f)
  await f.request({ ...send, text: '未确认' })
  const [job] = (await f.read(([task]) => task.phase === 'help')).tasks
  assert.equal(job.result, '日期待核对')
  assert.equal(f.ledger().totals.used, 3)
  const another = { ...submit, id: 'withdraw' }
  await f.request(another)
  const [, waiting] = (await f.read((tasks) => tasks[1]?.phase === 'listening')).tasks
  await f.request({ op: 'restrict', people: [], permits: [] })
  f.close()
  f.open()
  await assert.rejects(f.request({ ...send, id: waiting.id, version: waiting.wake.version }))
  assert.equal((await f.request()).tasks[1].phase, 'stopped')
  assert.equal(f.ledger().totals.used, 5)
})
