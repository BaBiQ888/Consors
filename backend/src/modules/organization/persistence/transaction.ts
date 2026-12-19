import type { Database } from '../../../infrastructure/storage/database.ts'
// A worker claim can stand alone, run inside an audit transaction or be
// called recursively by local dispatch. SQLite permits a top-level SAVEPOINT.
// PostgreSQL needs a BEGIN before the first one. Track only synchronous scopes.
const active = new WeakSet<Database>()
export function transaction<T>(
  db: Database,
  work: () => T,
  { readOnly = false, savepoint = false } = {},
) {
  const postgres = db.dialect === 'postgres'
  const nested = savepoint && (!postgres || active.has(db))
  const read = postgres ? 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY' : 'BEGIN'
  const begin = readOnly ? read : postgres ? 'BEGIN' : 'BEGIN IMMEDIATE'
  db.exec(nested ? 'SAVEPOINT organization_work' : begin)
  if (!nested) active.add(db)
  try {
    const value = work()
    if (
      value !== null &&
      (typeof value === 'object' || typeof value === 'function') &&
      'then' in value &&
      typeof value.then === 'function'
    )
      throw Error('组织事务只能同步提交。')
    db.exec(nested ? 'RELEASE organization_work' : 'COMMIT')
    return value
  } catch (error) {
    db.exec(nested ? 'ROLLBACK TO organization_work; RELEASE organization_work' : 'ROLLBACK')
    throw error
  } finally {
    if (!nested) active.delete(db)
  }
}

// Aggregates without GROUP BY and rows guaranteed by foreign keys must exist.
export function required<Row>(row: Row | undefined): Row {
  if (row === undefined) throw Error('缺少必要的组织存储记录。')
  return row
}
