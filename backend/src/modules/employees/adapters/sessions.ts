import { randomUUID } from 'node:crypto'
import {
  sessionCapacity, sessionIssue, type EmployeeSession, type SessionRepository,
} from '../domain/session.ts'

type Value = string | number | null
type Row = Omit<EmployeeSession, 'preference' | 'lastKind'> & {
  preference: string | null
  lastKind: string | null
}
interface Statement<T> {
  get(...values: Value[]): T | undefined
  all(...values: Value[]): T[]
  run(...values: Value[]): { changes: number | bigint }
}
interface Database {
  prepare<T = unknown>(sql: string): Statement<T>
  exec(sql: string): void
}
type Atomic = <T>(operation: () => T) => T
interface StoredSessions extends SessionRepository {
  list(space: string, owners?: string[]): EmployeeSession[]
  save(space: string, sessions: EmployeeSession[], original?: ReadonlyMap<string, string>, migrating?: boolean): void
  remove(space: string): unknown
  updatePreference(space: string, session: EmployeeSession): void
  revision(space: string): string
}


// One connection and transaction with the work orders. SQL stores only the
// public session projection. No task, meeting transcript or provider input.
export function initializeSessionSqlite(db: Database) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS employee_spaces(
      space TEXT PRIMARY KEY, revision TEXT NOT NULL, work TEXT NOT NULL
    ) STRICT, WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS employee_sessions(
      space TEXT NOT NULL REFERENCES employee_spaces(space) ON DELETE CASCADE,
      owner TEXT NOT NULL CHECK(length(owner) BETWEEN 1 AND 128),
      id TEXT NOT NULL CHECK(length(id) BETWEEN 1 AND 128),
      turns INTEGER NOT NULL CHECK(turns BETWEEN 0 AND 9007199254740991),
      created INTEGER NOT NULL CHECK(created >= 0),
      updated INTEGER NOT NULL CHECK(updated >= 0),
      preference TEXT CHECK(length(preference)<=400),
      lastKind TEXT CHECK(length(lastKind) BETWEEN 1 AND 32),
      PRIMARY KEY(space,owner), UNIQUE(space,id)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS employee_events(
      space TEXT NOT NULL, owner TEXT NOT NULL, event TEXT NOT NULL,
      turn INTEGER NOT NULL CHECK(turn>0),
      PRIMARY KEY(space,owner,event),
      FOREIGN KEY(space,owner) REFERENCES employee_sessions(space,owner) ON DELETE CASCADE
    ) STRICT, WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS employee_event_tail ON employee_events(space,owner,turn DESC);
  `)
}

export function sessionRows(db: Database, atomic: Atomic): StoredSessions {
  const version = db.prepare<{ revision: string; work: string }>('SELECT revision,work FROM employee_spaces WHERE space=?')
  const bump = db.prepare(`INSERT INTO employee_spaces VALUES(?,?,?)
    ON CONFLICT(space) DO UPDATE SET revision=excluded.revision,work=CASE WHEN excluded.work='empty' THEN employee_spaces.work ELSE excluded.work END`)
  const remove = db.prepare('DELETE FROM employee_spaces WHERE space=?')
  const select =
    'SELECT id,owner,turns,created,updated,preference,lastKind AS "lastKind" FROM employee_sessions WHERE space=?'
  const byOwner = db.prepare<Row>(select + ' AND owner=?')
  const all = db.prepare<Row>(select + ' ORDER BY rowid')
  const count = db.prepare<{ n: number }>('SELECT COUNT(*) AS n FROM employee_sessions WHERE space=?')
  const upsert =
    db.prepare(`INSERT INTO employee_sessions(space,owner,id,turns,created,updated,preference,lastKind)
    VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(space,owner) DO UPDATE SET
    turns=excluded.turns,updated=excluded.updated,preference=excluded.preference,lastKind=excluded.lastKind
    WHERE employee_sessions.id=excluded.id AND employee_sessions.created=excluded.created
      AND employee_sessions.turns<=excluded.turns AND employee_sessions.updated<=excluded.updated`)
  const seen = db.prepare('SELECT 1 FROM employee_events WHERE space=? AND owner=? AND event=?')
  const log = db.prepare('INSERT INTO employee_events VALUES(?,?,?,?)')
  const prune = db.prepare(`DELETE FROM employee_events WHERE space=? AND owner=? AND turn<=(
    SELECT turn FROM employee_events WHERE space=? AND owner=? ORDER BY turn DESC LIMIT 1 OFFSET 128)`)
  const epoch = randomUUID()
  function size(space: string) {
    const row = count.get(space)
    if (!row) throw Error('员工会话计数不可用。')
    return row.n
  }
  function project(row: Row): EmployeeSession {
    const { preference, lastKind, ...fields } = row
    const data: EmployeeSession = fields
    if (preference !== null) data.preference = preference
    if (lastKind !== null) data.lastKind = lastKind
    return data
  }
  function get(space: string, owner: string) {
    const row = byOwner.get(space, owner)
    return row && project(row)
  }
  function list(space: string, owners?: string[]) {
    return owners ? owners.map((o) => get(space, o)).filter((row) => row !== undefined) : all.all(space).map(project)
  }
  function put(space: string, s: EmployeeSession) {
    if (
      !upsert.run(
        space,
        s.owner,
        s.id,
        s.turns,
        s.created,
        s.updated,
        s.preference ?? null,
        s.lastKind ?? null,
      ).changes
    )
      throw Error('员工会话已变化，请刷新后重试。')
  }
  function touch(space: string, work = false) {
    bump.run(space, randomUUID(), work ? randomUUID() : 'empty')
  }
  function advance(space: string, owner: string, kind: string, event?: string) {
    return atomic(() => {
      const current = get(space, owner)
      if (event && current && seen.get(space, owner, event)) return current
      const issue = sessionIssue(current, current ? 0 : size(space))
      if (issue) throw Error(issue)
      const now = Date.now()
      const s: EmployeeSession = current ?? { id: randomUUID(), owner, created: now, turns: 0, updated: now }
      s.updated = Math.max(now, s.updated ?? 0)
      s.turns++
      s.lastKind = kind
      touch(space)
      put(space, s)
      if (event) {
        log.run(space, owner, event, s.turns)
        prune.run(space, owner, space, owner)
      }
      return s
    })
  }
  // A task completion changes no session in most cases. Compare to the
  // original projection and never rewrite unrelated rows on that path.
  function save(space: string, sessions: EmployeeSession[], original?: ReadonlyMap<string, string>, migrating = false) {
    touch(space, true)
    // Keep old identities even if a historic archive exceeded today's limit.
    // New writes can maintain those sessions but cannot grow their number.
    if (!migrating && sessions.length > sessionCapacity && sessions.length > size(space))
      throw Error('公司员工会话数已达上限。')
    for (const s of sessions) {
      if (original?.get(s.owner) === JSON.stringify(s)) continue
      put(space, s)
    }
    if (size(space) !== sessions.length) throw Error('员工会话已变化，请刷新后重试。')
  }
  return {
    get,
    list,
    advance,
    save,
    remove: (space) => remove.run(space),
    updatePreference: (space, s) =>
      atomic(() => {
        touch(space)
        put(space, s)
      }),
    revision(space) {
      const row = version.get(space)
      return [epoch, space.slice(0, 24), row?.work ?? 'empty', row?.revision ?? 'empty'].join('.')
    },
  }
}
