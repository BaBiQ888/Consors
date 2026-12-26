import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { importStorage } from '../scripts/storage-import.mjs'
import { options, services } from '../backend/dist/bootstrap/services.js'
import { openEmployeeRepository } from '../backend/dist/modules/employees/application/recovery.js'
import { spaceOf } from '../backend/dist/modules/employees/application/sessions.js'

export async function verifyTransfer(db, prefix, serviceDatabase) {
  const directory = mkdtempSync(join(tmpdir(), 'consors-transfer-'))
  const target = prefix + 'consors_'
  try {
    const local = await services(options([], {}), {}, directory)
    try {
      const { session } = await local.cloud.request({
        action: 'register',
        username: 'demo-team',
        password: 'demo-password-for-tests',
      })
      await local.cloud.request({
        action: 'enterprise',
        module: 59,
        session,
        command: { op: 'create', name: '样本团队' },
      })
    } finally {
      await local.close()
    }

    const employeeFile = join(directory, 'harness.sqlite')
    const office = openEmployeeRepository(employeeFile)
    const key = JSON.stringify(['testclient', 'sample'])
    const space = spaceOf(key)
    const text = '冷藏样本文字。'.repeat(500)
    const origin = { kind: 'meeting', id: 'weekly', version: 'a'.repeat(64) }
    try {
      const { id } = office.sessionStore.advance(space, 'author', 'chat', 'turn1')
      office.memory.save(space, 'author', id, {
        revision: '0'.repeat(32),
        title: '小标题',
        text: '日期放在首行',
      })
    } finally {
      office.close()
    }

    // Exercise a v1 backup first. Failure at the *last* domain demonstrates
    // that the old employee tables were accepted and rolled back with it.
    const legacy = new DatabaseSync(employeeFile)
    try {
      legacy.exec(`DROP TABLE employee_entry_index; DROP TABLE employee_work_payloads;
        ALTER TABLE employee_memory DROP COLUMN layer; PRAGMA user_version=1`)
      const session = legacy.prepare('SELECT id FROM employee_sessions WHERE space=?').get(space)
      const task = {
        id: 'notice', root: 'notice', phase: 'done', owner: 'author', engine: 'model',
        attempts: 1, created: 12, updated: 13, session: session.id, origin, limit: 4,
        goal: '查证通知', source: text, result: text, usage: { input: 4, output: 5, unknown: 0 },
        history: [{ type: 'finish', at: 13, text }],
      }
      legacy.prepare('INSERT INTO m72_state(scope,body) VALUES(?,?)').run(key, JSON.stringify({
        company: 'sample', sessions: null, sessionSchema: 1, tasks: [task], employees: [],
      }))
    } finally {
      legacy.close()
    }

    const file = join(directory, 'duty.sqlite')
    const source = new DatabaseSync(file)
    source.exec(`INSERT INTO schedules(space,id,plan,source,next,rowid) VALUES('team','retired',NULL,NULL,NULL,43);
      INSERT INTO limits VALUES('team','project','{}');
      INSERT INTO watch_checks VALUES('stale','missing','check');`)
    source.close()
    assert.throws(() => importStorage(db, directory, false, prefix), { code: '23503' })
    assert.equal(db.prepare("SELECT to_regclass('cloud_users') AS name").get().name, null)
    const fresh = new DatabaseSync(file)
    fresh.exec('DELETE FROM watch_checks')
    fresh.close()
    // Upgrade the same isolated backup and corrupt a compressed body without
    // changing any row count. The target must remain empty after rejection.
    const upgraded = openEmployeeRepository(employeeFile)
    try {
      const state = upgraded.read(key)
      assert.equal(state.tasks[0].result, text)
      const scope = [space, 'author', state.sessions[0].id]
      const { entries, revision } = upgraded.memory.list(...scope)
      const [{ id, title, text: summary, layer }] = entries
      assert.equal(layer, undefined)
      upgraded.memory.save(...scope, { id, revision, title, text: summary, layer: 'preference' })
    } finally {
      upgraded.close()
    }
    const saved = new DatabaseSync(employeeFile)
    let bytes
    try {
      const rows = saved.prepare('SELECT codec,body FROM employee_work_payloads').all()
      assert.equal(rows.length, 1)
      assert.equal(rows[0].codec, 'deflate')
      bytes = rows[0].body
      saved.exec('UPDATE employee_work_payloads SET body=zeroblob(length(body))')
    } finally {
      saved.close()
    }
    assert.throws(() => importStorage(db, directory, false, prefix), /正文或引用/)
    assert.equal(db.prepare("SELECT to_regclass('cloud_users') AS name").get().name, null)
    const repaired = new DatabaseSync(employeeFile)
    try {
      repaired.prepare('UPDATE employee_work_payloads SET body=?').run(bytes)
    } finally {
      repaired.close()
    }
    const report = importStorage(db, directory, false, prefix)
    assert.deepEqual(
      report.map((s) => s.tables),
      [25, 10, 5],
    )
    assert.equal(db.prepare('SELECT count(*) AS n FROM org59_members').get().n, 1)
    assert.equal(
      db.prepare('SELECT text FROM ' + target + 'employees.employee_memory').get().text,
      '日期放在首行',
    )
    assert.equal(db.prepare('SELECT layer FROM ' + target + 'employees.employee_memory').get().layer, 'preference')
    assert.equal(db.prepare('SELECT target FROM ' + target + 'duty.limits').get().target, 'project')
    const imported = db.prepare(
      'SELECT body FROM ' + target + 'employees.employee_work_payloads WHERE space=?',
    ).get(space)
    assert.deepEqual(Buffer.from(imported.body), Buffer.from(bytes))
    const entries = 'SELECT count(*) AS n FROM ' + target + 'employees.employee_entry_index'
    assert.equal(db.prepare(entries).get().n, 0)
    const inserted = db
      .prepare(
        'INSERT INTO ' + target + "duty.schedules(space,id) VALUES('team','new') RETURNING rowid",
      )
      .get()
    assert.equal(inserted.rowid, 44)
    assert.throws(() => importStorage(db, directory, false, prefix), /空/)
    assert.equal(db.prepare('SELECT count(*) AS n FROM cloud_users').get().n, 1)
    const check = new DatabaseSync(file, { readOnly: true })
    assert.equal(check.prepare('SELECT count(*) AS n FROM limits').get().n, 1)
    check.close()

    // Reconstruct the derived index via normal startup without launching
    // a model, reissuing an action or allocating another session.
    db.exec('SET search_path TO ' + target + 'employees')
    const restored = openEmployeeRepository(undefined, serviceDatabase())
    try {
      const current = restored.read(key)
      assert.equal(current.sessions.length, 1)
      assert.equal(current.sessions[0].turns, 1)
      assert.equal(current.tasks[0].source, text)
      assert.equal(current.tasks[0].history[0].text, text)
      assert.equal(db.prepare(entries).get().n, 1)
      const page = restored.entryPage(key, { kind: origin.kind, id: origin.id })
      assert.equal(page.items[0].result, text)
    } finally {
      restored.close()
    }
  } finally {
    rmSync(directory, { force: true, recursive: true })
  }
}
