import { sessionRows } from './sessions.mjs'
import { experienceRows } from './experience.mjs'
import { memoryRows } from './memory.mjs'
import { workStatusRows } from './work-status.mjs'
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
    db.exec(`PRAGMA trusted_schema=OFF;
      PRAGMA foreign_keys=ON;
      PRAGMA locking_mode=EXCLUSIVE;
      PRAGMA journal_mode=WAL;
      PRAGMA synchronous=FULL;
      PRAGMA secure_delete=ON;
      BEGIN EXCLUSIVE;
      CREATE TABLE IF NOT EXISTS m72_state(scope TEXT PRIMARY KEY, body TEXT NOT NULL) STRICT;`)
    const list = db.prepare('SELECT scope FROM m72_state ORDER BY rowid')
    const get = db.prepare('SELECT body FROM m72_state WHERE scope=?')
    const save = db.prepare(`INSERT INTO m72_state(scope,body) VALUES(?,?)
      ON CONFLICT(scope) DO UPDATE SET body=excluded.body`)
    const del = db.prepare('DELETE FROM m72_state WHERE scope=?')
    let closed = false
    function keys() {
      return list.all().map((row) => row.scope)
    }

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
    const sessions = sessionRows(db, atomic)
    db.exec(`CREATE TABLE IF NOT EXISTS employee_removed(
      space TEXT NOT NULL REFERENCES employee_spaces(space) ON DELETE CASCADE,
      id TEXT NOT NULL CHECK(length(id) BETWEEN 1 AND 64),
      PRIMARY KEY(space,id)
    ) STRICT, WITHOUT ROWID`)
    const removed = db.prepare('SELECT 1 FROM employee_removed WHERE space=? AND id=?')
    const wasRemoved = (space, id) => !!removed.get(space, id)
    const remember = db.prepare(`INSERT INTO employee_removed(space,id) VALUES(?,?)
      ON CONFLICT(space,id) DO NOTHING`)
    const database = {
      atomic,
      sessions,
      experience: experienceRows(db, atomic, wasRemoved),
      memory: memoryRows(db, atomic),
      workStatus: workStatusRows(db),
      wasRemoved,
      markRemoved: (space, id) => remember.run(space, id),
      keys,
      read: (key) => get.get(key)?.body,
      write: (key, payload) => save.run(key, payload),
      remove: (key) => del.run(key),
      close() {
        if (!closed) db.close()
        closed = true
      },
    }
    const repository = initialize(database)
    db.exec('COMMIT')
    return repository
  } catch (error) {
    db.close()
    throw error
  }
}
