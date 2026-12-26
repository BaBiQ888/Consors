import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import { openEmployeeRepository } from '../backend/dist/modules/employees/application/recovery.js'

const scope = (company) => JSON.stringify(['client', company])
const origin = { kind: 'private', id: 'brief' }
const longText = '本次排期沿用已确认的开放日期。'.repeat(240)

function data(company, content = longText) {
  const id = 'old-session'
  const owner = 'author'
  const task = {
    id: 'draft', root: 'draft', engine: 'model', owner, session: id,
    phase: 'done', created: 1, updated: 2, attempts: 1, limit: 4,
    origin: { ...origin, version: 'a'.repeat(64) }, goal: '校对通知',
    source: content, result: content, history: [{ type: 'finish', at: 2, text: content }],
    usage: { input: 3, output: 4, unknown: 0 },
  }
  return { company, employees: [], sessions: [{ owner, id, turns: 1, created: 1, updated: 2 }], tasks: [task] }
}

function paths(t) {
  const dir = mkdtempSync(join(tmpdir(), 'consors-restore-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return [join(dir, 'harness.sqlite'), join(dir, 'backup.sqlite')]
}

function inspect(file, work) {
  const db = new DatabaseSync(file)
  try {
    return work(db)
  } finally {
    db.close()
  }
}

function stored(file, work) {
  const store = openEmployeeRepository(file)
  try {
    return work(store)
  } finally {
    store.close()
  }
}

function restore(file, company = 'notice') {
  const key = scope(company)
  stored(file, (store) => {
    const state = store.read(key)
    assert.deepEqual(state.sessions, data(company).sessions)
    assert.deepEqual(state.tasks, data(company).tasks)
    assert.equal(store.entryPage(key, origin).items[0].result, longText)
    assert.equal(store.workStatus(key, { limit: 5 }).items[0].status, 'done')
  })
}

test('M85 SQLite 旧库迁移中止后保留原文和版本，排除故障再启动只拆分一次', (t) => {
  const [file] = paths(t)
  inspect(file, (db) => {
    db.exec(`CREATE TABLE m72_state(scope TEXT PRIMARY KEY, body TEXT NOT NULL) STRICT;
      CREATE TRIGGER fail_second BEFORE UPDATE ON m72_state WHEN old.rowid=2
      BEGIN SELECT RAISE(ABORT,'模拟迁移中断'); END;`)
    const add = db.prepare('INSERT INTO m72_state VALUES(?,?)')
    for (const company of ['first', 'second'])
      add.run(scope(company), JSON.stringify(data(company)))
  })
  assert.throws(() => openEmployeeRepository(file), /模拟迁移中断/)
  inspect(file, (db) => {
    assert.equal(db.prepare('PRAGMA user_version').get().user_version, 0)
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sqlite_schema WHERE name LIKE 'employee_%'").get().n, 0)
    const old = db.prepare('SELECT body FROM m72_state ORDER BY rowid').all()
    assert.deepEqual(old.map((row) => JSON.parse(row.body)), [data('first'), data('second')])
    db.exec('DROP TRIGGER fail_second')
  })
  restore(file, 'first')
  restore(file, 'second')
  inspect(file, (db) => {
    assert.equal(db.prepare('PRAGMA user_version').get().user_version, 3)
    const sizes = db.prepare('SELECT count(*) AS n, count(DISTINCT space) AS spaces FROM employee_work_payloads').get()
    assert.equal(sizes.n, 2)
    assert.equal(sizes.spaces, 2)
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), [])
  })
})

test('M85 SQLite 停服备份独立恢复，损坏的正文不能启动，完整副本保留历史及索引', (t) => {
  const [file, backup] = paths(t)
  const key = scope('notice')
  stored(file, (store) => store.write(key, data('notice')))
  inspect(file, (db) => {
    db.prepare('VACUUM INTO ?').run(backup)
    db.exec('UPDATE employee_work_payloads SET body=zeroblob(length(body))')
  })
  assert.throws(() => openEmployeeRepository(file), /恢复备份/)
  inspect(backup, (db) => {
    assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok')
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), [])
    assert.equal(db.prepare('SELECT count(*) AS n FROM employee_work_payloads').get().n, 1)
    // A projection may be rebuilt. The content row and manifest are required.
    db.exec('DELETE FROM employee_entry_index')
  })
  restore(backup)
  restore(backup)
  stored(backup, (store) => store.remove(key))
  inspect(backup, (db) => {
    for (const table of ['m72_state', 'employee_work_payloads', 'employee_entry_index', 'employee_work_status'])
      assert.equal(db.prepare('SELECT count(*) AS n FROM ' + table).get().n, 0)
  })
})
