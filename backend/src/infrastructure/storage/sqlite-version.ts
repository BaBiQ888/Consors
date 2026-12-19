import type { Database } from './database.ts'

function sqliteVersion(db: Database) {
  const row = db.prepare<{ user_version: number }>('PRAGMA user_version').get()
  if (!row) throw Error('无法读取 SQLite 版本。')
  return row.user_version
}

// Version 0 is the unmarked local format through M79. Its per-domain
// installers remain idempotent. Never run an older binary on a future schema.
export function checkSQLite(db: Database, latest = 1) {
  const version = sqliteVersion(db)
  if (version < 0 || version > latest)
    throw Error('SQLite 数据库版本较新，请升级 Consors。')
}
export function markSQLite(db: Database, latest = 1) {
  if (latest !== 1 && latest !== 2 && latest !== 3) throw Error('未知的 SQLite 版本。')
  if (sqliteVersion(db) < latest)
    db.exec('PRAGMA user_version=' + latest)
}
