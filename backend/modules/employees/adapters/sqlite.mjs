import { checkSQLite, markSQLite } from '../../../infrastructure/storage/sqlite-version.mjs'
import { initializeSessionSqlite } from './sessions.mjs'
import { initializeExperienceSqlite } from './experience.mjs'
import { initializeMemorySqlite } from './memory.mjs'
import { initializeWorkStatusSqlite } from './work-status.mjs'
import { initializePayloads } from './work-payloads.mjs'
import { initializeEntryIndex } from './entry-index.mjs'
import { employeeRows } from './employee-rows.mjs'
import { closeSync, lstatSync, openSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'

function openFile(path) {
  if (path === ':memory:') return new DatabaseSync(path)
  try {
    closeSync(openSync(path, 'wx', 0o600))
  } catch (e) {
    if (e.code !== 'EEXIST') throw e
  }
  for (const suffix of ['', '-wal', '-shm', '-journal']) {
    const stat = lstatSync(path + suffix, { throwIfNoEntry: false })
    if (stat && (!stat.isFile() || stat.nlink !== 1))
      throw Error('员工运行数据库必须使用独立的普通文件。')
  }
  return new DatabaseSync(path)
}

// Start up in a single exclusive transaction. Keep the serialization format
// and all recovery policy in the repository, outside this SQLite adapter.
export function openSqlite(path, initialize) {
  const db = openFile(path)
  try {
    checkSQLite(db, 2)
    db.exec(`PRAGMA trusted_schema=OFF;
      PRAGMA foreign_keys=ON;
      PRAGMA locking_mode=EXCLUSIVE;
      PRAGMA journal_mode=WAL;
      PRAGMA synchronous=FULL;
      PRAGMA secure_delete=ON;
      BEGIN EXCLUSIVE;
      CREATE TABLE IF NOT EXISTS m72_state(scope TEXT PRIMARY KEY, body TEXT NOT NULL) STRICT;`)
    initializeSessionSqlite(db)
    db.exec(`CREATE TABLE IF NOT EXISTS employee_removed(
      space TEXT NOT NULL REFERENCES employee_spaces(space) ON DELETE CASCADE,
      id TEXT NOT NULL CHECK(length(id) BETWEEN 1 AND 64),
      PRIMARY KEY(space,id)
    ) STRICT, WITHOUT ROWID`)
    initializeExperienceSqlite(db)
    initializeMemorySqlite(db)
    initializeWorkStatusSqlite(db)
    initializePayloads(db)
    initializeEntryIndex(db)

    function atomic(work) {
      db.exec('SAVEPOINT employee_update')
      try {
        const result = work()
        db.exec('RELEASE employee_update')
        return result
      } catch (error) {
        db.exec('ROLLBACK TO employee_update; RELEASE employee_update')
        throw error
      }
    }
    markSQLite(db, 2)
    const repository = initialize(employeeRows(db, atomic))
    db.exec('COMMIT')
    return repository
  } catch (error) {
    db.close()
    throw error
  }
}
