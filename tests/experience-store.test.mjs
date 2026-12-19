import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import { openSqlite } from '../backend/dist/modules/employees/adapters/sqlite.js'

const space = 'a'.repeat(64)
const owner = 'lin'
const method = { source: 'order', kind: 'manual', text: '交稿前逐项标注未解决的问题。' }
const child = { ...method, source: 'msg_' + 'b'.repeat(32), root: 'order', kind: 'proposal' }

function temporary(t) {
  const dir = mkdtempSync(join(tmpdir(), 'consors-experience-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return join(dir, 'test.sqlite')
}
function open(t, file = ':memory:') {
  const db = openSqlite(file, (database) => database)
  t.after(() => db.close())
  return db
}
function inspect(file, work) {
  const db = new DatabaseSync(file, { readOnly: true })
  try {
    work(db)
  } finally {
    db.close()
  }
}

test('M75 experience follows one existing employee session across restarts and orders', (t) => {
  const file = temporary(t)
  const { sessions, experience, close } = open(t, file)
  const session = sessions.advance(space, owner, 'harness')
  const scope = [space, owner, session.id]
  const entry = experience.remember(...scope, method)
  assert.deepEqual(entry, {
    ...method,
    id: entry.id,
    owner,
    session: session.id,
    created: entry.created,
  })
  assert.ok(entry.id && Number.isSafeInteger(entry.created))
  assert.deepEqual(experience.remember(...scope, method), entry)
  for (const change of [{ text: '改写原方法' }, { kind: 'proposal' }, { root: 'other' }]) {
    assert.throws(() => experience.remember(...scope, { ...method, ...change }), /只能确认/)
  }
  const proposal = experience.remember(...scope, child)
  assert.equal(Object.hasOwn(proposal, 'root'), false)
  assert.deepEqual(sessions.list(space), [session])
  close()
  const db = open(t, file)
  assert.equal(db.sessions.advance(space, owner, 'meeting').id, session.id)
  assert.deepEqual(db.experience.list(...scope), [proposal, entry])
  assert.deepEqual(db.experience.get(...scope, entry.id), entry)
  assert.deepEqual(db.experience.remember(...scope, child), proposal)
  db.close()
})

test('M75 bounds confirmed text and count, and never silently evicts a method', (t) => {
  const { sessions, experience } = open(t)
  const scope = [space, owner, sessions.advance(space, owner, 'harness').id]
  for (const text of ['', ' ', ' 改写', '改写 ', '多\n行', '甲\u2028乙', '\0', '😀'.repeat(121)]) {
    assert.throws(() => experience.remember(...scope, { ...method, text }))
  }
  for (const change of [{ kind: 'auto' }, { source: '' }, { root: null }]) {
    assert.throws(() => experience.remember(...scope, { ...method, ...change }))
  }
  const inputs = Array.from({ length: 12 }, (_, i) => ({
    ...method,
    source: 'order-' + i,
    text: '😀'.repeat(120),
  }))
  const saved = inputs.map((input) => experience.remember(...scope, input))
  assert.throws(() => experience.remember(...scope, method), /12/)
  assert.deepEqual(experience.remember(...scope, inputs[0]), saved[0])
  assert.deepEqual(experience.list(...scope), saved.slice().reverse())
  assert.equal(experience.forget(...scope, saved[0].id), true)
  const replacement = experience.remember(...scope, method)
  assert.notEqual(replacement.id, saved[0].id)
  assert.equal(experience.get(...scope, saved[0].id), undefined)
  assert.equal(experience.list(...scope).length, 12)
})

test('M75 rejects stale sessions, scopes ids and cascades only the removed space', (t) => {
  const { sessions, experience } = open(t)
  const scope = [space, owner, sessions.advance(space, owner, 'harness').id]
  const entry = experience.remember(...scope, method)
  for (const [company, employee] of [
    [space, 'jie'],
    ['another', owner],
  ]) {
    const stale = [company, employee, scope[2]]
    assert.throws(() => experience.remember(...stale, method), /会话/)
    assert.equal(sessions.get(company, employee), undefined)
    const other = [company, employee, sessions.advance(company, employee, 'harness').id]
    assert.throws(() => experience.list(...stale), /会话/)
    assert.throws(() => experience.forgotten(...stale), /会话/)
    assert.throws(() => experience.get(...stale, entry.id), /会话/)
    assert.throws(() => experience.forget(...stale, entry.id), /会话/)
    assert.throws(() => experience.remember(...stale, method), /会话/)
    assert.equal(experience.get(...other, entry.id), undefined)
    assert.equal(experience.forget(...other, entry.id), false)
    assert.deepEqual(experience.list(...other), [])
    experience.remember(...other, method)
    const proposal = experience.remember(...other, child)
    experience.forget(...other, proposal.id)
    assert.deepEqual(experience.forgotten(...other), [child.source])
  }
  assert.deepEqual(experience.list(...scope), [entry])
  assert.deepEqual(experience.forgotten(...scope), [])
  const secondary = sessions.get(space, 'jie')
  assert.deepEqual(experience.forgotten(space, 'jie', secondary.id), [child.source])
  sessions.remove(space)
  const fresh = sessions.advance(space, owner, 'harness')
  assert.throws(() => experience.list(...scope), /会话/)
  assert.deepEqual(experience.list(space, owner, fresh.id), [])
  const other = sessions.get('another', owner)
  assert.equal(experience.list('another', owner, other.id).length, 1)
  assert.deepEqual(experience.forgotten('another', owner, other.id), [child.source])
})

test('M75 forget and root deletion share the order transaction and cannot resurrect a child', (t) => {
  const file = temporary(t)
  const db = open(t, file)
  const scope = [space, owner, db.sessions.advance(space, owner, 'harness').id]
  const row = db.experience.remember(...scope, child)
  assert.throws(
    () =>
      db.atomic(() => {
        db.experience.remember(...scope, method)
        db.experience.forget(...scope, row.id)
        db.markRemoved(space, method.source)
        throw Error('rollback')
      }),
    /rollback/,
  )
  assert.deepEqual(db.experience.list(...scope), [row])
  assert.deepEqual(db.experience.forgotten(...scope), [])
  assert.equal(db.wasRemoved(space, method.source), false)
  assert.equal(db.experience.forget(...scope, row.id), true)
  assert.equal(db.experience.forget(...scope, row.id), false)
  db.close()
  inspect(file, (sql) => {
    const record = sql.prepare('SELECT * FROM employee_experience').get()
    assert.deepEqual(
      { ...record },
      {
        space,
        owner,
        source: child.source,
        root: child.root,
        id: null,
        kind: null,
        text: null,
        created: null,
      },
    )
  })
  const next = open(t, file)
  assert.equal(next.experience.get(...scope, row.id), undefined)
  assert.deepEqual(next.experience.list(...scope), [])
  assert.deepEqual(next.experience.forgotten(...scope), [child.source])
  assert.throws(() => next.experience.remember(...scope, child), /遗忘/)
  const kept = next.experience.remember(...scope, method)
  next.markRemoved(space, method.source)
  assert.deepEqual(next.experience.list(...scope), [kept])
  assert.deepEqual(next.experience.forgotten(...scope), [])
  assert.throws(() => next.experience.remember(...scope, child), /清除/)
  assert.equal(next.experience.forget(...scope, kept.id), true)
  next.close()
  inspect(file, (sql) => {
    assert.deepEqual(sql.prepare('PRAGMA foreign_key_check').all(), [])
    assert.deepEqual(sql.prepare('SELECT * FROM employee_experience').all(), [])
  })
})

test('M75 active list, exact lookup and cleanup use scoped partial indexes', (t) => {
  const file = temporary(t)
  const db = open(t, file)
  const session = db.sessions.advance(space, owner, 'harness')
  const row = db.experience.remember(space, owner, session.id, method)
  db.close()
  inspect(file, (sql) => {
    function plan(where, ...values) {
      return sql
        .prepare('EXPLAIN QUERY PLAN SELECT * FROM employee_experience WHERE space=? AND ' + where)
        .all(space, ...values)
        .map((row) => row.detail)
        .join('\n')
    }
    const list = plan(
      'owner=? AND text IS NOT NULL ORDER BY created DESC,rowid DESC LIMIT ?',
      owner,
      12,
    )
    assert.match(list, /employee_experience_recent/)
    assert.doesNotMatch(list, /TEMP B-TREE/)
    assert.match(
      plan('owner=? AND id=? AND text IS NOT NULL', owner, row.id),
      /employee_experience_id/,
    )
    assert.match(plan('root=? AND text IS NULL', method.source), /employee_experience_forgotten/)
  })
})
