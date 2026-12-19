import { validWakeJournal } from './wake-journal.mjs'
import { validToolAudit } from '../domain/tool-audit.mjs'
import { code, pruneRoster, validExperienceRefs, validMemoryRefs } from '../domain/orders.mjs'
import { checkDeliveries } from '../domain/delivery-review.mjs'
import { checkContinuations } from '../domain/continuation.mjs'
import { entryCards } from './entry.mjs'
import { spaceOf } from './sessions.mjs'
import { validPlans } from './plan-journal.mjs'
import { validInvitations } from './invitation-journal.mjs'
import { openSqlite } from '../adapters/sqlite.mjs'
import { openEmployeePostgres } from '../adapters/postgres.mjs'
import { needsPayloadSplit } from '../adapters/work-payloads.mjs'
import { compactReviews, restoreReviews } from '../adapters/review-sources.mjs'
import { validWorkOrigin } from '../../../../shared/contracts/work-status.mjs'
import { recover as recoverAction } from '../../runtime/kernel.mjs'

const phases = new Set([
  'queued',
  'thinking',
  'running',
  'waiting',
  'listening',
  'approval',
  'uncertain',
  'help',
  'done',
  'stopped',
])
const id = (value) => typeof value === 'string' && value.length > 0 && !value.includes('\0')
const count = (value) => Number.isSafeInteger(value) && value >= 0
const unique = (values) => values.every(id) && new Set(values).size === values.length

function check(ok) {
  if (!ok) throw Error('员工运行记录无效。请检查公司、会话与任务回执。')
}

// Receipt IDs are generated locally for each model turn. Persist the deduplication
// key together with the updated counters, across both retries and process restarts.
export function charge72(task, receiptId, usage) {
  check(id(receiptId))
  const receipts = task.receipts ?? []
  if (receipts.includes(receiptId)) return false
  const next = { ...task.usage }
  let incomplete = false
  for (const side of ['input', 'output']) {
    const n = usage?.[side]
    if (count(n) && count(next[side] + n)) next[side] += n
    else incomplete = true
  }
  if (incomplete) next.unknown++
  check(count(next.input) && count(next.output) && count(next.unknown))
  task.usage = next
  task.receipts = [...receipts, receiptId]
  return true
}

function validate(key, state, superseded, wasRemoved) {
  let scope
  try {
    scope = JSON.parse(key)
  } catch {
    check(false)
  }
  check(
    Array.isArray(scope) &&
      scope.length === 2 &&
      scope.every(id) &&
      key === JSON.stringify(scope) &&
      state?.company === scope[1],
  )
  check(Array.isArray(state.sessions) && Array.isArray(state.tasks))
  check(unique(state.sessions.map((s) => s.owner)) && unique(state.sessions.map((s) => s.id)))
  check(unique(state.tasks.map((t) => t.id)))
  const owners = new Map(state.sessions.map((s) => [s.owner, s.id]))
  for (const t of state.tasks) {
    check(phases.has(t.phase) && ['model', 'local'].includes(t.engine) && Array.isArray(t.history))
    check(t.history.every(validToolAudit) && validWakeJournal(t))
    if (t.session !== undefined) check(owners.get(t.owner) === t.session)
    if (t.origin !== undefined)
      check(
        !t.parent && t.engine === 'model' && validWorkOrigin(t.origin) &&
          (t.origin.topic === undefined || t.origin.version),
      )
    if (t.memories !== undefined)
      check(!t.parent && t.id === t.root && validMemoryRefs(state, t.team, t.engine, t.memories))
    if (t.experience !== undefined)
      check(!t.parent && validExperienceRefs(state, t.team, t.engine, t.experience))
    if (t.receipts !== undefined) check(Array.isArray(t.receipts) && unique(t.receipts))
    check(count(t.usage?.input) && count(t.usage.output) && count(t.usage.unknown))
  }
  checkContinuations(state.tasks, wasRemoved)
  checkDeliveries(state.tasks, key, wasRemoved)
  check(validPlans(state, superseded))
  check(validInvitations(state, superseded))
  return state
}

// A model may already have charged us. A confirmed MCP call may already have
// changed external state. Neither can be inferred from a missing response.
function recover(state) {
  let changed = false
  const now = Date.now()
  for (const task of state.tasks) {
    if (task.phase !== 'thinking' && task.phase !== 'running') continue
    const model = task.phase === 'thinking' && task.engine === 'model'
    // Losing the external marker alone cannot turn a confirmed MCP request
    // into a retryable local call. Its approval is the last durable event.
    const approval = task.phase === 'running' && task.history.at(-1)?.type === 'approval'
    const external = task.pending?.external === true || approval
    // The only resumable action here is re-queuing a local decision, never
    // resending a tool. The scheduler reacquires the lane and checks grants.
    const policy = recoverAction({
      sent: model || external,
      settled: false,
      approved: !model && !external,
    })
    const uncertain = policy === 'reconcile'

    // Even incomplete descriptors need a stable identifier for the operator
    // to close this task. Never invent an authorization or retry the call.
    if (uncertain && !id(task.pending?.id)) {
      task.pending = {
        name: model ? 'model' : 'mcp',
        args: {},
        ...task.pending,
        id: approval && id(task.history.at(-1).call)
          ? task.history.at(-1).call
          : 'interrupted-' + task.attempts,
      }
    }
    if (model) charge72(task, task.pending.id)
    task.phase = uncertain ? 'uncertain' : 'queued'
    task.updated = Math.max(now, task.updated ?? 0)
    task.history.push({
      type: 'recovery',
      at: task.updated,
      ...(task.pending?.id ? { call: task.pending.id } : {}),
      text: model
        ? '服务中断，模型请求可能已计费。请核对回执，未自动重发。'
        : uncertain
          ? '服务中断，外部工具可能已经执行。请核对结果，未自动重发。'
          : '服务已恢复，任务重新排队，保留此前的执行记录。',
    })
    if (uncertain) task.result = task.history.at(-1).text
    else delete task.pending
    changed = true
  }
  return changed
}

// One local service owns the queue. An entire scope is replaced atomically so
// a child reply, the parent's wakeup and the receipt can't be torn apart.
export function open72(path, database) {
  if (database === undefined) return openSqlite(path, initialize)
  return openEmployeePostgres(database, initialize)

  function initialize(db) {
    const { keys, close, sessions, atomic } = db
    const originals = new WeakMap()
    const legacyText = new WeakSet()
    function read(key, superseded) {
      check(id(key))
      const body = db.read(key)
      try {
        const space = spaceOf(key)
        if (body === undefined) {
          const people = sessions.list(space)
          if (!people.length) return
          return {
            company: JSON.parse(key)[1],
            sessions: people,
            employees: [],
            tasks: [],
            grants: [],
          }
        }
        const state = JSON.parse(body)
        if (state.sessions === null && state.sessionSchema === 1) {
          delete state.sessionSchema
          state.sessions = sessions.list(space)
          originals.set(state, new Map(state.sessions.map((s) => [s.owner, JSON.stringify(s)])))
        }
        // Restore order-local fields before resolving shared review sources.
        // Startup alone may migrate large inline text from an older snapshot.
        if (superseded && state.payloads === undefined && needsPayloadSplit(state.tasks))
          legacyText.add(state)
        db.payloads.restore(space, state, !!superseded)
        restoreReviews(state.tasks)
        return validate(
          key,
          state,
          superseded,
          superseded ? (id) => db.wasRemoved(space, id) : undefined,
        )
      } catch {
        throw Error('员工运行记录无效。请核对本机数据库或恢复备份。')
      }
    }
    function commit(key, state, migrating, startup = false) {
      const superseded = new Set()
      validate(key, state, superseded)
      const { removed = [], ...snapshot } = state
      check(Array.isArray(removed) && removed.every(code))
      const space = spaceOf(key)
      check(!Object.hasOwn(snapshot, 'payloads'))
      const tasks = compactReviews(snapshot.tasks)
      atomic(() => {
        sessions.save(space, state.sessions, originals.get(state), migrating)
        for (const id of removed) db.markRemoved(space, id)
        // Payload changes, reference removal, the hot snapshot and both
        // projections commit together. Never mutate the caller's task graph.
        const parts = db.payloads.save(space, tasks)
        db.write(key, JSON.stringify({ ...snapshot, ...parts, sessions: null, sessionSchema: 1 }))
        db.workStatus.save(space, state.tasks, superseded)
        db.entryIndex.save(space, entryCards(key, state.tasks, superseded), startup)
      })
      originals.delete(state)
    }
    function write(key, state) {
      commit(key, state, false)
    }
    // Exclude the session-only suffix. A scripted reply or a preference edit
    // cannot invalidate a stable page of work orders.
    function workStatusRevision(key) {
      const revision = sessions.revision(spaceOf(key))
      return revision.slice(0, revision.lastIndexOf('.'))
    }
    function workStatus(key, query) {
      const revision = workStatusRevision(key)
      return { revision, items: db.workStatus.list(spaceOf(key), query) }
    }
    function remove(key) {
      check(id(key))
      atomic(() => {
        db.remove(key)
        sessions.remove(spaceOf(key))
      })
    }
    for (const key of keys()) {
      const superseded = new Set()
      const state = read(key, superseded)
      // Old stores retained every removed order in the hot snapshot. Upgrade
      // both old inline sessions and 0.74 split sessions atomically.
      const inline = !originals.has(state)
      if (state.removed !== undefined) pruneRoster(state)
      if (recover(state) || inline || state.removed !== undefined || legacyText.has(state))
        commit(key, state, inline, true)
      else {
        const space = spaceOf(key)
        db.workStatus.save(space, state.tasks, superseded)
        db.entryIndex.save(space, entryCards(key, state.tasks, superseded), true)
      }
    }
    return {
      keys,
      read: (key) => read(key),
      write,
      workStatus,
      workStatusRevision,
      entryPage: (key, origin, order) => db.entryIndex.list(spaceOf(key), origin, order),
      hasEntry: (key, origin, order) => db.workStatus.hasEntry(spaceOf(key), origin, order),
      remove,
      close,
      sessionStore: sessions,
      experience: db.experience,
      memory: db.memory,
      wasRemoved: (key, id) => db.wasRemoved(spaceOf(key), id),
      revision: (key) => sessions.revision(spaceOf(key)),
    }
  }
}
