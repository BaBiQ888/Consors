import { checkSQLite, markSQLite } from '../../../infrastructure/storage/sqlite-version.ts'
import { initializeSessionSqlite } from './sessions.ts'
import { initializeExperienceSqlite } from './experience.ts'
import { initializeMemorySqlite } from './memory.ts'
import { initializeWorkStatusSqlite } from './work-status.ts'
import { initializePayloads } from './work-payloads.ts'
import { initializeEntryIndex } from './entry-index.ts'
import { employeeRows, type EmployeeRows } from './employee-rows.ts'
import { closeSync, lstatSync, openSync } from 'node:fs'
import { sqliteDatabase } from '../../../infrastructure/storage/database.ts'

function openFile(path: string) {
  if (path === ':memory:') return sqliteDatabase(path)
  try {
    closeSync(openSync(path, 'wx', 0o600))
  } catch (e) {
    if (!(e instanceof Error) || !('code' in e) || e.code !== 'EEXIST') throw e
  }
  for (const suffix of ['', '-wal', '-shm', '-journal']) {
    const stat = lstatSync(path + suffix, { throwIfNoEntry: false })
    if (stat && (!stat.isFile() || stat.nlink !== 1))
      throw Error('员工运行数据库必须使用独立的普通文件。')
  }
  return sqliteDatabase(path)
}

// Start up in a single exclusive transaction. Keep the serialization format
// and all recovery policy in the repository, outside this SQLite adapter.
export function openSqlite<T>(path: string, initialize: (db: EmployeeRows) => T) {
  const db = openFile(path)
  try {
    checkSQLite(db, 3)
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

    function atomic<R>(work: () => R) {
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
    markSQLite(db, 3)
    const repository = initialize(employeeRows(db, atomic))
    db.exec('COMMIT')
    return repository
  } catch (error) {
    db.close()
    throw error
  }
}
