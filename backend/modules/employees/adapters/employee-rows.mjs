import { sessionRows } from './sessions.mjs'
import { experienceRows } from './experience.mjs'
import { memoryRows } from './memory.mjs'
import { workPayloads } from './work-payloads.mjs'
import { entryIndex } from './entry-index.mjs'
import { workStatusRows } from './work-status.mjs'

// The database adapter provides transaction nesting and schema initialization.
export function employeeRows(db, atomic) {
  const list = db.prepare('SELECT scope FROM m72_state ORDER BY rowid')
  const get = db.prepare('SELECT body FROM m72_state WHERE scope=?')
  const save = db.prepare(`INSERT INTO m72_state(scope,body) VALUES(?,?)
    ON CONFLICT(scope) DO UPDATE SET body=excluded.body`)
  const del = db.prepare('DELETE FROM m72_state WHERE scope=?')
  let closed = false
  function keys() {
    return list.all().map((row) => row.scope)
  }

  const sessions = sessionRows(db, atomic)
  const removed = db.prepare('SELECT 1 FROM employee_removed WHERE space=? AND id=?')
  const wasRemoved = (space, id) => !!removed.get(space, id)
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
}
