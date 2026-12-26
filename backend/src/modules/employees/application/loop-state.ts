import type { DecisionTask, HistoryEntry, Plan, WorkState } from '../domain/types.ts'
import type { invitationState } from './invitation-journal.ts'
import { maxWorkTurns, treeAttempts, treeTurnLimit } from '../domain/turns.ts'

type Counts = ReturnType<typeof counts>
interface LoopState {
  version: 1
  turn: number
  remaining: number
  last: string
  invitations?: Counts & { version: number; resolved?: number }
  revisedSource?: boolean
  plan?: Counts & { version: number }
  reviews?: Counts
}

// Computed after consume(), for the decision copy only. Siblings can spend the
// shared balance while the model is thinking. Dispatch still checks capacity.
export function remainingTurns(state: WorkState, task: Pick<DecisionTask, 'root'>) {
  const limit = state.tasks.find((item) => item.id === task.root)?.limit
  if (typeof limit === 'number' && Number.isSafeInteger(limit))
    return Math.max(0, treeTurnLimit(limit) - treeAttempts(state.tasks, task.root))
}

const observations = new Set(['tool', 'error', 'received', 'reply', 'recovery', 'wake', 'resolution'])
function counts(replies: (HistoryEntry | undefined)[]) {
  const totals = { waiting: 0, blocked: 0, done: 0 }
  for (const reply of replies) {
    if (!reply) totals.waiting++
    else if (reply.outcome === 'done') totals.done++
    else totals.blocked++
  }
  return totals
}

// Construct from known fields alone. A whole task, a peer transcript, an
// origin, and a model-supplied observation must never become control data.
export function workState(task: DecisionTask, plan?: Plan, invitations?: ReturnType<typeof invitationState>) {
  const { remaining, attempts, history } = task
  if (
    remaining === undefined || !Number.isSafeInteger(remaining) ||
    remaining < 0 ||
    !Number.isSafeInteger(attempts) ||
    attempts < 1 ||
    attempts + remaining > maxWorkTurns
  )
    return
  const type = history.at(-1)?.type
  const state: LoopState = {
    version: 1,
    turn: attempts,
    remaining,
    last: type && observations.has(type) ? type : 'start',
  }
  // An invited colleague can open their own round. Count its current
  // assignments only, never the parent invitation or a sibling's replies.
  if (invitations?.version) {
    const parts = Array.from(invitations.parts.values())
    const open = parts.filter(({ resolution }) =>
      resolution?.decision !== 'adopt' && resolution?.decision !== 'overrule')
    const resolved = parts.length - open.length
    state.invitations = {
      version: invitations.version,
      ...counts(open.map((item) => item.reply)),
      ...(resolved ? { resolved } : {}),
    }
  }
  if (task.parent) return state
  if (task.revisedSource === true) state.revisedSource = true
  if (plan?.version) {
    state.plan = {
      version: plan.version,
      ...counts(Array.from(plan.parts.values(), (item) => item.reply)),
    }
  }
  const latest = history.findLast((e) => e.type === 'sent' && e.name === 'request_reviews')
  if (latest?.call) {
    const group = history.filter((e) => e.name === latest.name && e.call === latest.call)
    const replies = new Map(group.filter((e) => e.type === 'reply').map((e) => [e.peer, e]))
    state.reviews = counts(group.filter((e) => e.type === 'sent').map((e) => replies.get(e.peer)))
  }
  return state
}

const sameError = (a: HistoryEntry | undefined, b: HistoryEntry | undefined) =>
  a?.type === 'error' && b?.type === 'error' && a.name === b.name && a.text === b.text
const internalErrors = new Set([
  'unavailable',
  'find',
  'read_source',
  'sum_lines',
  'read_previous_draft',
  'recall_memory',
  'search_knowledge',
  'list_employees',
  'inspect_team',
  'wait_for_event',
  'invite_work',
  'respond_invite',
  'raise_objection',
  'resolve_objection',
  'request_review',
  'request_reviews',
  'delegate_task',
  'send_message',
  'plan_work',
])

function sameRead(a: HistoryEntry | undefined, b: HistoryEntry | undefined) {
  if (
    a?.type !== 'tool' ||
    b?.type !== 'tool' ||
    a.name !== b.name ||
    a.text !== b.text ||
    !a.args ||
    !b.args
  )
    return false
  // Only the known read-only schemas qualify. No comparison of
  // arbitrary plugin arguments, role names, model output phrases or credentials.
  if (a.name === 'sum_lines')
    return (
      Array.isArray(a.args.lines) &&
      Array.isArray(b.args.lines) &&
      a.args.lines.join(',') === b.args.lines.join(',') &&
      Object.keys(a.args).length === 1 &&
      Object.keys(b.args).length === 1
    )
  if (a.name === 'find')
    return (
      typeof a.args.query === 'string' &&
      a.args.query === b.args.query &&
      Object.keys(a.args).length === 1 &&
      Object.keys(b.args).length === 1
    )
  return (
    (a.name === 'read_source' || a.name === 'list_employees' || a.name === 'inspect_team') &&
    !Object.keys(a.args).length &&
    !Object.keys(b.args).length
  )
}

// Read the uninterrupted tail of the durable journal. New evidence, replies,
// approvals and recovery events break the sequence without a separate cache.
export function loopIssue(task: DecisionTask) {
  if (task.engine !== 'model' || task.history.length < 3) return
  const h = task.history
  const a = h.at(-1),
    b = h.at(-2),
    c = h.at(-3)
  if (!a || !b || !c) return
  if (sameError(a, b) && sameError(a, c))
    return '连续三次遇到相同的工具错误，请核对授权或调整工作要求。'
  if (
    sameError(a, c) &&
    sameError(b, h.at(-4)) &&
    !!a.name && internalErrors.has(a.name) &&
    !!b.name && internalErrors.has(b.name)
  )
    return '连续四次出现交替的工具错误，请核对授权、协作对象或工作要求。'
  if (sameRead(a, b) && sameRead(a, c))
    return '连续三次重复同一查询并得到相同结果，请补充证据或调整工作要求。'
  // A real invitation appends a sent event and wakes only after replies.
  // Consecutive identical receipts without either event made no progress.
  if ([a, b, c].every((e) => e.type === 'tool' && e.name === 'invite_work' && e.text === a.text))
    return '连续三次邀请都未新增工作，请核对原回复或调整分工。'
}
