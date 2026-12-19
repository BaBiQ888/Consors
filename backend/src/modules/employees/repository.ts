import { record } from '../../../../shared/contracts/agent-runtime.ts'
import type { PostgresDatabase } from '../../infrastructure/storage/database.ts'
import type { WorkOrigin, WorkState } from './domain/types.ts'
import { code, pruneRoster } from './domain/orders.ts'
import type { EmployeeStore, StatusFilter } from './application/employee-store.ts'
import { entryCards } from './application/entry.ts'
import { spaceOf } from './application/sessions.ts'
import { check, recover, validate } from './application/recovery-policy.ts'
import type { EmployeeRows } from './adapters/employee-rows.ts'
import { openSqlite } from './adapters/sqlite.ts'
import { openEmployeePostgres } from './adapters/postgres.ts'
import { needsPayloadSplit, type PayloadSnapshot } from './adapters/work-payloads.ts'
import { compactReviews, restoreReviews } from './adapters/review-sources.ts'

type Snapshot = Omit<WorkState, 'sessions' | 'tasks'> & PayloadSnapshot & {
  sessionSchema?: 1
  sessions: WorkState['sessions'] | null
}

// Decode just the persisted envelope here. Inline sessions and early tasks can
// lack current projection fields. Journal and relationship checks run after the
// order-local and shared text references have been resolved.
function snapshotEnvelope(value: unknown): value is Snapshot {
  return record(value) && typeof value.company === 'string' &&
    ((value.sessions === null && value.sessionSchema === 1) ||
      (Array.isArray(value.sessions) && value.sessions.every(record))) &&
    Array.isArray(value.tasks) && value.tasks.every((task: unknown) =>
      record(task) && typeof task.id === 'string' && typeof task.owner === 'string' &&
      record(task.usage) && Array.isArray(task.history) && task.history.every(record))
}

function hydrated(snapshot: Snapshot): snapshot is Snapshot & WorkState {
  return snapshot.sessions !== null && snapshot.payloads === undefined &&
    snapshot.tasks.every((task) =>
      task.sourceFromRoot === undefined &&
      [task.source, task.priorDraft, task.result].every((field) => field == null || typeof field === 'string') &&
      task.history.every((entry) => entry.readFromRoot === undefined &&
        (entry.text == null || typeof entry.text === 'string')))
}

// One local service owns the queue. An entire scope is replaced atomically so
// a child reply, the parent's wakeup and the receipt cannot be torn apart.
class EmployeeRepository implements EmployeeStore {
  readonly #db: EmployeeRows
  readonly #originals = new WeakMap<Snapshot, Map<string, string>>()
  readonly #legacyText = new WeakSet<Snapshot>()

  readonly keys: EmployeeRows['keys']
  readonly close: EmployeeRows['close']
  readonly sessionStore: EmployeeRows['sessions']
  readonly experience: EmployeeRows['experience']
  readonly memory: EmployeeRows['memory']

  constructor(db: EmployeeRows) {
    this.#db = db
    this.keys = db.keys
    this.close = db.close
    this.sessionStore = db.sessions
    this.experience = db.experience
    this.memory = db.memory
    for (const key of db.keys()) {
      const superseded = new Set<string>()
      const state = this.#read(key, superseded)
      check(state)
      // Upgrade both old inline sessions and 0.74 split sessions atomically.
      const inline = !this.#originals.has(state)
      if (state.removed !== undefined) pruneRoster(state)
      if (recover(state) || inline || state.removed !== undefined || this.#legacyText.has(state))
        this.#commit(key, state, inline, true)
      else {
        const space = spaceOf(key)
        db.workStatus.save(space, state.tasks, superseded)
        db.entryIndex.save(space, entryCards(key, state.tasks, superseded), true)
      }
    }
  }

  #read(key: string, superseded?: Set<string>): WorkState | undefined {
    check(typeof key === 'string' && key.length > 0 && !key.includes('\0'))
    const db = this.#db
    const body = db.read(key)
    try {
      const space = spaceOf(key)
      if (body === undefined) {
        const sessions = db.sessions.list(space)
        if (!sessions.length) return
        const scope: unknown = JSON.parse(key)
        check(Array.isArray(scope) && typeof scope[1] === 'string')
        return { company: scope[1], sessions, employees: [], tasks: [], grants: [] }
      }
      const state: unknown = JSON.parse(body)
      check(snapshotEnvelope(state))
      if (state.sessions === null && state.sessionSchema === 1) {
        delete state.sessionSchema
        state.sessions = db.sessions.list(space)
        this.#originals.set(state, new Map(state.sessions.map((s) => [s.owner, JSON.stringify(s)])))
      }
      // Startup alone may migrate large inline text from an older snapshot.
      if (superseded && state.payloads === undefined && needsPayloadSplit(state.tasks))
        this.#legacyText.add(state)
      db.payloads.restore(space, state, !!superseded)
      restoreReviews(state.tasks)
      check(hydrated(state))
      return validate(key, state, superseded, superseded ? (id) => db.wasRemoved(space, id) : undefined)
    } catch {
      throw Error('员工运行记录无效。请核对本机数据库或恢复备份。')
    }
  }

  #commit(key: string, state: WorkState, migrating: boolean, startup = false) {
    const db = this.#db
    const superseded = new Set<string>()
    validate(key, state, superseded)
    const { removed = [], ...snapshot } = state
    check(Array.isArray(removed) && removed.every(code))
    const space = spaceOf(key)
    check(!Object.hasOwn(snapshot, 'payloads'))
    const tasks = compactReviews(snapshot.tasks)
    db.atomic(() => {
      db.sessions.save(space, state.sessions, this.#originals.get(state), migrating)
      for (const id of removed) db.markRemoved(space, id)
      // Payload changes, reference removal, the hot snapshot and both
      // projections commit together. Never mutate the caller's task graph.
      const parts = db.payloads.save(space, tasks)
      db.write(key, JSON.stringify({ ...snapshot, ...parts, sessions: null, sessionSchema: 1 }))
      db.workStatus.save(space, state.tasks, superseded)
      db.entryIndex.save(space, entryCards(key, state.tasks, superseded), startup)
    })
    this.#originals.delete(state)
  }

  readonly read = (key: string) => this.#read(key)
  readonly write = (key: string, state: WorkState) => this.#commit(key, state, false)
  readonly revision = (key: string) => this.sessionStore.revision(spaceOf(key))

  // A scripted reply or preference edit cannot invalidate a stable work page.
  readonly workStatusRevision = (key: string) => {
    const revision = this.revision(key)
    return revision.slice(0, revision.lastIndexOf('.'))
  }

  readonly workStatus = (key: string, query: StatusFilter) => ({
    revision: this.workStatusRevision(key),
    items: this.#db.workStatus.list(spaceOf(key), query),
  })

  readonly entryPage = (key: string, origin: WorkOrigin, order?: string) =>
    this.#db.entryIndex.list(spaceOf(key), origin, order)
  readonly hasEntry = (key: string, origin: WorkOrigin, order?: string) =>
    this.#db.workStatus.hasEntry(spaceOf(key), origin, order)
  readonly wasRemoved = (key: string, id: string) => this.#db.wasRemoved(spaceOf(key), id)

  readonly remove = (key: string) => {
    check(typeof key === 'string' && key.length > 0 && !key.includes('\0'))
    this.#db.atomic(() => {
      this.#db.remove(key)
      this.sessionStore.remove(spaceOf(key))
    })
  }
}

export type { EmployeeStore }
export function openEmployeeRepository(
  path: string | undefined,
  database?: PostgresDatabase,
): EmployeeStore {
  const initialize = (db: EmployeeRows) => new EmployeeRepository(db)
  if (database !== undefined) return openEmployeePostgres(database, initialize)
  check(path !== undefined)
  return openSqlite(path, initialize)
}

export { openEmployeeRepository as open72 }
