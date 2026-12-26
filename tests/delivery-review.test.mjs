import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { fixture, key, people } from './work-order-fixture.mjs'
import {
  acceptDelivery, deliveryVersion, priorDelivery,
} from '../backend/dist/modules/employees/domain/delivery-review.js'
import { openEmployeeRepository } from '../backend/dist/modules/employees/application/recovery.js'

const initial = {
  op: 'submit',
  id: 'first',
  approved: true,
  owner: 'lin',
  employees: people.slice(0, 1),
  engine: 'local',
  goal: '请核对人数。',
  source: '预约名额为 28 人。',
  limit: 6,
  grants: [],
}
const done = (id) => (tasks) => tasks.some((q) => q.id === id && q.phase === 'done')
const accept = ({ id, deliveryVersion }) => ({ op: 'acceptDelivery', id, deliveryVersion, approved: true })
const remove = (id) => ({ op: 'remove', id, approved: true })
const rework = ({ id, deliveryVersion }) => ({
  ...initial,
  op: 'rework',
  id: 'second',
  reworkOf: id,
  deliveryVersion,
  source: '最新名额为 32 人。',
  feedback: '以最新名额为准，请核对并修订。',
})
async function deliver(f) {
  await f.request(initial)
  return f.read(done(initial.id))
}

test('M78 验收只绑定本范围当前交稿，重复确认不改版本、不派工', async (t) => {
  const f = fixture(t)
  const before = await deliver(f)
  const [first] = before.tasks
  assert.match(first.deliveryVersion, /^[a-f0-9]{64}$/)
  const command = accept(first)
  for (const change of [
    { approved: false }, { deliveryVersion: '0'.repeat(64) }, { deliveryVersion: undefined },
    { company: 'other' }, { client: 'b'.repeat(48) }, { id: 'other' }, { feedback: '添加新要求' },
  ]) await assert.rejects(f.request({ ...command, ...change }))
  assert.equal((await f.request()).revision, before.revision)
  const receipt = { accepted: true, id: first.id, deliveryVersion: first.deliveryVersion }
  assert.deepEqual(await f.request(command), receipt)
  const after = await f.request()
  assert.notEqual(after.revision, before.revision)
  assert.deepEqual(after.sessions, before.sessions)
  const { review, ...original } = after.tasks[0]
  assert.equal(review.decision, 'accepted')
  assert.ok(Number.isSafeInteger(review.at))
  assert.deepEqual(original, first)
  assert.deepEqual(await f.request(command), receipt)
  await assert.rejects(f.request(rework(first)))
  assert.deepEqual(await f.request(), after)
  f.close()
  f.open()
  assert.deepEqual(await f.request(command), receipt)
  assert.equal(f.ledger().totals.used, 0)
})

test('M78 工作树有未决回执、分项、缺稿、求助以及外部伪造的关联均不可验收', async (t) => {
  const f = fixture(t)
  const [first] = (await deliver(f)).tasks
  const child = { ...first, id: 'child', parent: first.id }
  for (const task of [
    child, { ...first, phase: 'help' }, { ...first, phase: 'stopped' },
    { ...first, phase: 'queued' }, { ...first, result: '   ' },
  ]) assert.equal(deliveryVersion(key, task), undefined)
  // A projected board omits the internal fingerprint. Compute the token
  // for the synthetic tree before testing the receipt guard in isolation.
  const tree = { ...first, deliveryVersion: deliveryVersion(key, first) }
  const command = { ...accept(tree), client: 'a'.repeat(48), company: 'venue' }
  for (const item of [{ ...child, phase: 'running' }, { ...child, pending: { id: 'unresolved' } }]) {
    assert.throws(() => acceptDelivery([first, item], key, command), /回执/)
    assert.throws(() => priorDelivery([tree, item], key, rework(tree)), /回执/)
  }
  const next = rework(first)
  for (const change of [
    { op: 'submit' }, { op: 'continue', continuedFrom: first.id }, { continuedFrom: first.id },
    { company: 'another' }, { client: 'b'.repeat(48) }, { id: first.id }, { reworkOf: 'missing' },
    { deliveryVersion: 'f'.repeat(64) }, { deliveryVersion: 123 }, { approved: false },
    { feedback: ' ' }, { feedback: 'x'.repeat(801) }, { feedback: '\u202e反馈' }, { feedback: '\0' },
    { feedback: ['feedback'] }, { origin: { kind: 'private', id: 'other' } },
    { employees: people.slice(0, 2), owner: 'he' }, { goal: '改为直接发送' },
    { source: ' ' + first.source + '\r\n' }, { includeDraft: true }, { includeDraft: false },
    { priorDraft: first.result }, { review: { decision: 'accepted' } }, { reworkSeal: 'fake' },
    { draftRead: { text: '外部提供' } }, { grants: [{}] },
  ]) await assert.rejects(f.request({ ...next, ...change }))
  for (const change of [{ review: null }, { reworkOf: null }, { feedback: '隐式' }, { priorDraft: '自填' }])
    await assert.rejects(f.request({ ...initial, id: 'other', ...change }))
  assert.deepEqual((await f.request()).tasks, [first])
})

test('M78 同稿竞争以首个有效决定为准，丢失回执、单侧清除与重启都不会重复派工', async (t) => {
  const f = fixture(t)
  const [first] = (await deliver(f)).tasks
  const next = rework(first)
  const release = f.gate('lin')
  const outcomes = await Promise.allSettled([
    f.request(next), f.request(accept(first)), f.request({ ...next, id: 'third' }), f.request(next),
  ])
  assert.deepEqual(outcomes.map((q) => q.status), ['fulfilled', 'rejected', 'rejected', 'fulfilled'])
  const receipt = { accepted: true, id: next.id, reworkOf: first.id }
  assert.deepEqual(outcomes[0].value, receipt)
  assert.deepEqual(outcomes[3].value, receipt)
  const [old, queued] = (await f.request()).tasks
  assert.deepEqual(old.review, { decision: 'returned', successor: next.id, at: queued.created })
  assert.deepEqual({ ...old, review: undefined }, { ...first, review: undefined })
  assert.equal(queued.history.length, 1)
  assert.equal(queued.deliveryVersion, undefined)
  await f.request(remove(first.id))
  await release()
  const [second] = (await f.read(done(next.id))).tasks
  assert.equal(second.session, first.session)
  assert.equal(second.feedback, next.feedback)
  assert.match(second.result, /32/)
  assert.notEqual(second.deliveryVersion, first.deliveryVersion)
  assert.doesNotMatch(JSON.stringify(second), /reworkSeal|priorDraft|28 人/)
  f.close()
  f.open()
  assert.deepEqual(await f.request(next), receipt)
  for (const change of [{ feedback: '新意见' }, { deliveryVersion: '0'.repeat(64) }, { limit: 10 }])
    await assert.rejects(f.request({ ...next, ...change }))
  await assert.rejects(f.request({ ...accept(second), deliveryVersion: first.deliveryVersion }))
  const final = { ...rework(second), id: 'last', source: '已确认 31 人。' }
  await f.request(final)
  await f.read(done(final.id))
  await f.request(remove(final.id))
  f.close()
  f.open()
  await assert.rejects(f.request(final))
  await assert.rejects(f.request({ ...final, id: 'reopened' }))
  await assert.rejects(f.request(accept(second)))
  assert.equal((await f.request()).tasks.length, 1)
  assert.equal(f.ledger().totals.used, 0)
})

function database(f, fn) {
  const db = new DatabaseSync(f.path)
  try {
    return fn(db)
  } finally {
    db.close()
  }
}

test('M78 摘要落盘失败回滚新单和决定，损坏的版本链重启即拒绝', async (t) => {
  const f = fixture(t)
  const before = await deliver(f)
  const next = rework(before.tasks[0])
  f.close()
  database(f, (db) => db.exec(`CREATE TRIGGER reject_rework BEFORE INSERT ON employee_work_status
    WHEN NEW.id = 'second' BEGIN SELECT RAISE(ABORT, '拒绝保存返工'); END`))
  f.open()
  await assert.rejects(f.request(next), /拒绝保存返工/)
  assert.deepEqual((await f.request()).tasks, before.tasks)
  f.close()
  database(f, (db) => db.exec('DROP TRIGGER reject_rework'))
  f.open()
  await f.request(next)
  await f.read(done(next.id))
  f.close()
  const original = database(f, (db) => db.prepare('SELECT body FROM m72_state WHERE scope=?').get(key).body)
  const write = (body) => database(f, (db) =>
    db.prepare('UPDATE m72_state SET body=? WHERE scope=?').run(body, key))
  for (const corrupt of [
    (a) => (a.review.successor = 'other'), (a) => (a.review.decision = 'accepted'),
    (a) => (a.phase = 'help'), (a, b) => (b.reworkOf = b.id),
    (a, b) => (b.feedback = '替换内容'), (a, b) => (b.priorDraft = '伪造旧稿'),
    (a, b) => (b.continuedFrom = a.id), (a, b) => (b.goal = '换目标'),
  ]) {
    const state = JSON.parse(original)
    corrupt(...state.tasks)
    write(JSON.stringify(state))
    assert.throws(() => openEmployeeRepository(f.path), /无效/)
  }
  write(original)
  f.open()
  assert.equal((await f.request()).tasks[0].review.successor, next.id)
})
