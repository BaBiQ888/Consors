import type { Database } from '../../../infrastructure/storage/database.ts'
import { sessionRows } from './sessions.ts'
import { experienceRows } from './experience.ts'
import { memoryRows } from './memory.ts'
import { workPayloads } from './work-payloads.ts'
import { entryIndex } from './entry-index.ts'
import { workStatusRows } from './work-status.ts'

export type Atomic = <T>(work: () => T) => T
export type EmployeeRows = ReturnType<typeof employeeRows>

// The database adapter provides transaction nesting and schema initialization.
export function employeeRows(db: Database, atomic: Atomic) {
  const list = db.prepare<{scope: string}>('SELECT scope FROM m72_state ORDER BY rowid')
  const get = db.prepare<{body: string}>('SELECT body FROM m72_state WHERE scope=?')
  const save = db.prepare(`INSERT INTO m72_state(scope,body) VALUES(?,?)
    ON CONFLICT(scope) DO UPDATE SET body=excluded.body`)
  const del = db.prepare('DELETE FROM m72_state WHERE scope=?')
  let closed = false
  function keys() {
    return list.all().map((row) => row.scope)
  }

  const sessions = sessionRows(db, atomic)
  const removed = db.prepare('SELECT 1 FROM employee_removed WHERE space=? AND id=?')
  const wasRemoved = (space: string, id: string) => !!removed.get(space, id)
  const remember = db.prepare(`INSERT INTO employee_removed(space,id) VALUES(?,?)
    ON CONFLICT(space,id) DO NOTHING`)
  return {
    atomic,
    sessions,
    experience: experienceRows(db, atomic, wasRemoved),
    memory: memoryRows(db, atomic),
    workStatus: workStatusRows(db),
    payloads: workPayloads(db),
    entryIndex: entryIndex(db),
    wasRemoved,
    markRemoved: (space: string, id: string) => remember.run(space, id),
    keys,
    read: (key: string) => get.get(key)?.body,
    write: (key: string, payload: string) => save.run(key, payload),
    remove: (key: string) => del.run(key),
    close() {
      if (!closed) db.close()
      closed = true
    },
  }
}
