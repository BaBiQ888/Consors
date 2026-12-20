import type { HistoryEntry, WorkState, WorkTask, Usage } from '../domain/types.ts'
import { validWakeJournal } from './wake-journal.ts'
import { validToolAudit } from '../domain/tool-audit.ts'
import { validExperienceRefs, validMemoryRefs } from '../domain/orders.ts'
import { checkDeliveries } from '../domain/delivery-review.ts'
import { checkContinuations } from '../domain/continuation.ts'
import { validPlans } from './plan-journal.ts'
import { validInvitations } from './invitation-journal.ts'
import { goalProjectId, entryBudgetTarget, validWorkOrigin } from '../../../../../shared/contracts/work-status.ts'
import { recover as recoverAction } from '../../runtime/kernel.ts'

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
const id = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0 && !value.includes('\0')
const count = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
const unique = (values: string[]) => values.every(id) && new Set(values).size === values.length

export function check(ok: unknown): asserts ok {
  if (!ok) throw Error('员工运行记录无效。请检查公司、会话与任务回执。')
}

// Receipt IDs are generated locally for each model turn. Persist the deduplication
// key together with the updated counters, across both retries and process restarts.
export function recordTurnUsage(
  task: Pick<WorkTask, 'usage' | 'receipts'>,
  receiptId: string,
  usage?: Usage,
) {
  check(id(receiptId))
  const receipts = task.receipts ?? []
  if (receipts.includes(receiptId)) return false
  const next = { ...task.usage }
  let incomplete = false
  for (const side of ['input', 'output'] as const) {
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

export function validate(
  key: string,
  state: WorkState,
  superseded?: Set<string>,
  wasRemoved?: (id: string) => boolean,
) {
  let scope: unknown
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
    if (t.outcomeVersion !== undefined)
      check(t.outcomeVersion === 1 && !t.parent && t.engine === 'model' &&
        (t.origin?.version || t.continuedFrom || t.reworkOf))
    if (t.session !== undefined) check(owners.get(t.owner) === t.session)
    if (t.origin !== undefined)
      check(
        !t.parent && t.engine === 'model' && validWorkOrigin(t.origin) &&
          (t.origin.topic === undefined || t.origin.version),
      )
    if (t.goalBudget !== undefined) {
      check(goalProjectId(t.goalBudget) && !t.parent && t.engine === 'model' && !t.origin &&
        (t.continuedFrom || t.reworkOf))
      const previous = state.tasks.find((row) => row.id === (t.continuedFrom || t.reworkOf))
      if (previous) check(t.goalBudget === (previous.goalBudget ??
        (previous.origin?.kind === 'team' ? entryBudgetTarget(previous.origin) : undefined)))
    }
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
export function recover(state: WorkState) {
  let changed = false
  const now = Date.now()
  for (const task of state.tasks) {
    if (task.phase !== 'thinking' && task.phase !== 'running') continue
    const model = task.phase === 'thinking' && task.engine === 'model'
    // Losing the external marker alone cannot turn a confirmed MCP request
    // into a retryable local call. Its approval is the last durable event.
    const last = task.history.at(-1)
    const approval = task.phase === 'running' && last?.type === 'approval'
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
        id: approval && id(last.call)
          ? last.call
          : 'interrupted-' + task.attempts,
      }
    }
    if (model) {
      check(task.pending)
      recordTurnUsage(task, task.pending.id)
    }
    task.phase = uncertain ? 'uncertain' : 'queued'
    task.updated = Math.max(now, task.updated ?? 0)
    const event: HistoryEntry = {
      type: 'recovery',
      at: task.updated,
      ...(task.pending?.id ? { call: task.pending.id } : {}),
      text: model
        ? '服务中断，模型请求可能已计费。请核对回执，未自动重发。'
        : uncertain
          ? '服务中断，外部工具可能已经执行。请核对结果，未自动重发。'
          : '服务已恢复，任务重新排队，保留此前的执行记录。',
    }
    task.history.push(event)
    if (uncertain) task.result = event.text
    else delete task.pending
    changed = true
  }
  return changed
}

export { recordTurnUsage as charge72 }
