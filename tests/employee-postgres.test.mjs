import assert from 'node:assert/strict'
import { migrateEmployees } from '../backend/modules/employees/adapters/postgres.mjs'
import { open72 } from '../backend/modules/employees/application/recovery.mjs'
import { spaceOf } from '../backend/modules/employees/application/sessions.mjs'

const key = JSON.stringify(['sample', 'workshop'])
const space = spaceOf(key)
const at = 1_800_000_000_000
const initial = { owner: 'editor', id: 'original', turns: 4, created: at, updated: at }
const task = (id, fields = {}) => ({
  id,
  root: id,
  owner: initial.owner,
  phase: 'queued',
  engine: 'model',
  attempts: 1,
  updated: at,
  usage: { input: 0, output: 0, unknown: 0 },
  history: [],
  ...fields,
})

// The integration runner injects an isolated PostgreSQL database in a worker.
export async function verifyEmployee(database) {
  migrateEmployees(database)
  // Reopening the schema must retain the old inline snapshot. Startup must
  // reconcile interrupted model calls without submitting the request again.
  database.prepare('INSERT INTO m72_state(scope,body) VALUES(?,?)').run(
    key,
    JSON.stringify({
      company: 'workshop',
      sessions: [initial],
      tasks: [task('interrupted', { phase: 'thinking', session: initial.id })],
    }),
  )
  const store = open72(undefined, database)
  try {
    assert.deepEqual(store.keys(), [key])
    const first = store.read(key)
    assert.deepEqual(first.sessions, [initial])
    assert.equal(first.tasks[0].phase, 'uncertain')
    assert.equal(first.tasks[0].usage.unknown, 1)
    assert.equal(store.workStatus(key, { limit: 1 }).items[0].status, 'uncertain')

    const { sessionStore: sessions, memory, experience } = store
    const scope = [space, initial.owner, initial.id]
    const next = sessions.advance(space, initial.owner, 'meeting', 'event')
    assert.deepEqual(next, { ...initial, turns: 5, lastKind: 'meeting', updated: next.updated })
    assert.deepEqual(sessions.advance(space, initial.owner, 'meeting', 'event'), next)
    const colleague = sessions.advance(space, 'assistant', 'chat')
    assert.deepEqual(sessions.list(space), [next, colleague])
    const beforeError = store.revision(key)
    assert.throws(() => sessions.advance(space, initial.owner, 'x'.repeat(33)))
    assert.equal(store.revision(key), beforeError)
    assert.deepEqual(sessions.get(space, initial.owner), next)

    const note = { title: '人数', text: '核对邀请函。', revision: '0'.repeat(32) }
    const saved = memory.save(...scope, note)
    assert.deepEqual(memory.index(...scope).titles, [note.title])
    assert.equal(memory.get(...scope, saved.revision, 1).text, note.text)
    assert.throws(() => memory.save(...scope, note), /变化/)
    assert.throws(() => memory.index(space, colleague.owner, next.id), /会话/)
    assert.deepEqual(memory.index(space, colleague.owner, colleague.id).titles, [])
    const forgotten = memory.forget(...scope, { revision: saved.revision, id: saved.entries[0].id })
    assert.deepEqual(forgotten.entries, [])
    assert.throws(() => memory.get(...scope, saved.revision, 1), /变化/)

    const method = experience.remember(...scope, {
      source: 'draft',
      root: 'interrupted',
      text: '写出日期。',
      kind: 'manual',
    })
    assert.deepEqual(experience.list(...scope), [method])
    assert.equal(experience.forget(...scope, method.id), true)
    assert.deepEqual(experience.forgotten(...scope), ['draft'])

    // A failed deferred FK check must undo the removal trigger and restore
    // both the receipt and the previous projection, even after COMMIT fails.
    const update = store.read(key)
    update.removed = ['interrupted']
    const part = task('A', { owner: colleague.owner, parent: 'root', root: 'root' })
    update.tasks = [part]
    assert.throws(() => store.write(key, update))
    assert.deepEqual(experience.forgotten(...scope), ['draft'])
    assert.equal(store.wasRemoved(key, 'interrupted'), false)
    assert.equal(store.read(key).tasks[0].id, 'interrupted')
    assert.equal(store.workStatus(key, { limit: 1 }).items[0].id, 'interrupted')

    const origin = { kind: 'meeting', id: 'weekly', topic: 1, version: 'a'.repeat(64) }
    update.tasks.push(task('root', { origin }))
    store.write(key, update)
    assert.ok(store.hasEntry(key, origin))
    assert.ok(store.hasEntry(key, origin, 'root'))
    assert.equal(store.hasEntry(key, origin, 'A'), false)
    assert.equal(store.hasEntry(key, { ...origin, id: 'elsewhere' }), false)
    assert.deepEqual(experience.forgotten(...scope), [])
    assert.equal(store.wasRemoved(key, 'interrupted'), true)
    const page = store.workStatus(key, { limit: 1 }).items
    assert.deepEqual(
      page.map((row) => row.id),
      ['A'],
    )
    const before = { active: 1, updated: at, id: 'A' }
    const tail = store.workStatus(key, { limit: 1, before, owner: initial.owner })
    assert.deepEqual(
      tail.items.map((row) => row.id),
      ['root'],
    )
    assert.equal(tail.items[0].used, 2)

    store.remove(key)
    assert.equal(store.read(key), undefined)
    assert.deepEqual(sessions.list(space), [])
    assert.deepEqual(store.workStatus(key, { limit: 1 }).items, [])
    assert.equal(store.wasRemoved(key, 'interrupted'), false)
    const versions = database.prepare(
      'SELECT COUNT(*) AS n FROM employee_memory_versions WHERE space=?',
    )
    assert.equal(versions.get(space).n, 0)
  } finally {
    store.close()
  }
}
