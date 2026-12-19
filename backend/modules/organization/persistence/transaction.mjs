// A worker claim can stand alone, run inside an audit transaction or be
// called recursively by local dispatch. SQLite permits a top-level SAVEPOINT.
// PostgreSQL needs a BEGIN before the first one. Track only synchronous scopes.
const active = new WeakSet()
export function transaction(db, work, { readOnly = false, savepoint = false } = {}) {
  const postgres = db.dialect === 'postgres'
  const nested = savepoint && (!postgres || active.has(db))
  const read = postgres ? 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY' : 'BEGIN'
  const begin = readOnly ? read : postgres ? 'BEGIN' : 'BEGIN IMMEDIATE'
  db.exec(nested ? 'SAVEPOINT organization_work' : begin)
  if (!nested) active.add(db)
  try {
    const value = work()
    if (typeof value?.then === 'function') throw Error('组织事务只能同步提交。')
    db.exec(nested ? 'RELEASE organization_work' : 'COMMIT')
    return value
  } catch (error) {
    db.exec(nested ? 'ROLLBACK TO organization_work; RELEASE organization_work' : 'ROLLBACK')
    throw error
  } finally {
    if (!nested) active.delete(db)
  }
}
