// The caller specifies where nesting can occur. Support Node 22 releases that
// have no isTransaction indicator on DatabaseSync.
export function transaction(db, work, { readOnly = false, savepoint = false } = {}) {
  db.exec(savepoint ? 'SAVEPOINT organization_work' : readOnly ? 'BEGIN' : 'BEGIN IMMEDIATE')
  try {
    const value = work()
    if (typeof value?.then === 'function') throw Error('组织事务只能同步提交。')
    db.exec(savepoint ? 'RELEASE organization_work' : 'COMMIT')
    return value
  } catch (error) {
    db.exec(savepoint ? 'ROLLBACK TO organization_work; RELEASE organization_work' : 'ROLLBACK')
    throw error
  }
}
