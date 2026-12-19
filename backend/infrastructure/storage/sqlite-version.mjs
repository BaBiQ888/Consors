// Version 0 is the unmarked local format through M79. Its per-domain
// installers remain idempotent. Never run an older binary on a future schema.
export function checkSQLite(db) {
  if (![0, 1].includes(db.prepare('PRAGMA user_version').get().user_version))
    throw Error('SQLite 数据库版本较新，请升级 Consors。')
}
export function markSQLite(db) {
  if (db.prepare('PRAGMA user_version').get().user_version === 0) db.exec('PRAGMA user_version=1')
}
