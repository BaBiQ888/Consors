import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { importStorage } from '../scripts/storage-import.mjs'
import { options, services } from '../backend/bootstrap/services.mjs'
import { open72 } from '../backend/modules/employees/application/recovery.mjs'
import { spaceOf } from '../backend/modules/employees/application/sessions.mjs'

export async function verifyTransfer(db, prefix) {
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

    const office = open72(join(directory, 'harness.sqlite'))
    const space = spaceOf(JSON.stringify(['testclient', 'sample']))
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
    const report = importStorage(db, directory, false, prefix)
    assert.deepEqual(
      report.map((s) => s.tables),
      [25, 9, 5],
    )
    assert.equal(db.prepare('SELECT count(*) AS n FROM org59_members').get().n, 1)
    assert.equal(
      db.prepare('SELECT text FROM ' + target + 'employees.employee_memory').get().text,
      '日期放在首行',
    )
    assert.equal(db.prepare('SELECT target FROM ' + target + 'duty.limits').get().target, 'project')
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
  } finally {
    rmSync(directory, { force: true, recursive: true })
  }
}
