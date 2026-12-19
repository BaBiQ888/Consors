// Version 0 is the unmarked local format through M79. Its per-domain
// installers remain idempotent. Never run an older binary on a future schema.
export function checkSQLite(db, latest = 1) {
  const version = db.prepare('PRAGMA user_version').get().user_version
  if (version < 0 || version > latest)
    throw Error('SQLite 数据库版本较新，请升级 Consors。')
}
export function markSQLite(db, latest = 1) {
  if (latest !== 1 && latest !== 2) throw Error('未知的 SQLite 版本。')
  if (db.prepare('PRAGMA user_version').get().user_version < latest)
    db.exec('PRAGMA user_version=' + latest)
}
