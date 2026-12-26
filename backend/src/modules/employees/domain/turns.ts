import type {
  Employee, Engine, HistoryEntry, ToolCall, ToolDefinition, Usage, WorkState, WorkTask,
} from './types.ts'
// A decision occupies one employee only while thinking. A tool, message
// or approval has its own durable correlation id and releases that slot.
import { createHash, randomUUID } from 'node:crypto'
export { sessionCapacity, sessionIssue } from './session.ts'
export const sessionOf = (s: WorkState, id: string) => s.sessions.find((a) => a.owner === id)
export const rootOf = (s: WorkState, t: Pick<WorkTask, 'root'>) =>
  find(s, t.root)
export { orderEnded as ended } from '../../../../../shared/contracts/work-order.ts'
import { acceptsAutonomousWork, maxWorkTurns } from '../../../../../shared/contracts/work-order.ts'
export { maxWorkTurns }
export const treeTurnLimit = (limit: number) => Math.min(limit, maxWorkTurns)
export const treeAttempts = (tasks: readonly Pick<WorkTask, 'root' | 'attempts'>[], root: string) =>
  tasks.reduce((n, t) => n + (t.root === root ? t.attempts : 0), 0)
export function enabled(employee: Employee | undefined, engine: Engine) {
  const profile = employee?.profile
  if (!Array.isArray(profile?.tools)) return false
  return engine === 'local'
    ? profile.tools.includes('build_brief')
    : engine === 'model' && acceptsAutonomousWork(profile)
}
export const granted = (state: WorkState, task: Pick<WorkTask, 'team' | 'owner' | 'engine'>) =>
  task.team.includes(task.owner) && enabled(current(state, task), task.engine)
export const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex')
export const find = (state: WorkState | undefined, id: string | undefined) => state?.tasks.find((t) => t.id === id)
export const current = (state: WorkState, task: Pick<WorkTask, 'owner'>) => state.employees.find((e) => e.id === task.owner)
export function authorized(state: WorkState, task: WorkTask) {
  const root = rootOf(state, task)
  return hash([
    state.company,
    current(state, task),
    task.id,
    task.root,
    task.session,
    task.team,
    task.engine,
    task.goal,
    task.source,
    ...(root?.experience ?? []),
    ...(root?.memories ? [{ memories: root.memories }] : []),
    ...(root?.origin ? [{ origin: root.origin }] : []),
    ...(root?.goalBudget ? [{ goalBudget: root.goalBudget }] : []),
    ...(root?.outcomeVersion ? [{ outcomeVersion: root.outcomeVersion }] : []),
    ...(root?.continuedFrom ? [{ continuedFrom: root.continuedFrom }] : []),
    ...(root?.reworkOf
      ? [{ reworkOf: root.reworkOf, feedback: root.feedback, includeDraft: root.includeDraft,
          priorDraft: root.priorDraft }]
      : []),
  ])
}
export const signature = (state: WorkState, task: WorkTask, tool: ToolDefinition, { id, name, args }: ToolCall) =>
  hash([authorized(state, task), tool, id, name, args])
const active = new Set(['queued', 'thinking', 'running', 'waiting', 'listening', 'approval'])
const unknown = '调用结果不明，已暂停。请先核对服务回执，再决定如何处理。'
export function event(
  task: WorkTask,
  type: HistoryEntry['type'],
  text: string,
  extra: Omit<HistoryEntry, 'type' | 'text' | 'at'> = {},
) {
  task.updated = Math.max(task.updated, Date.now())
  task.history.push({ type, at: task.updated, text, ...extra })
}
function pendingCall(task: WorkTask) {
  if (!task.pending) throw Error('缺少调用记录。')
  return task.pending
}

export function uncertain(task: WorkTask, hint = '') {
  const call = pendingCall(task)
  task.phase = 'uncertain'
  task.result = hint + unknown
  event(task, 'uncertain', task.result, { call: call.id, name: call.name })
}
export function withinBudget(state: WorkState, task: WorkTask, additional = 0) {
  const root = find(state, task.root)
  return !!root && Number.isSafeInteger(root.limit) && treeAttempts(state.tasks, task.root) + additional <= treeTurnLimit(root.limit)
}
export function consume(state: WorkState, task: WorkTask) {
  if (!withinBudget(state, task, 1)) return false
  const at = Date.now()
  let session = sessionOf(state, task.owner)
  if (!session) {
    session = { id: randomUUID(), owner: task.owner, turns: 0, created: at, updated: at }
    state.sessions.push(session)
  }
  session.turns++
  session.lastKind = 'harness'
  task.attempts++
  task.session = session.id
  session.updated = task.updated = Math.max(session.updated, task.updated, at)
  task.phase = 'thinking'
  task.pending = { id: randomUUID(), name: task.engine, args: {} }
  return true
}

export function stopTree(
  state: WorkState,
  roots: ReadonlySet<string>,
  charge: (task: WorkTask, id: string, usage?: Usage) => void,
) {
  for (const task of state.tasks) {
    if (!roots.has(task.root) || !active.has(task.phase)) continue
    if (task.phase === 'thinking' && task.engine === 'model') {
      charge(task, pendingCall(task).id, undefined)
      uncertain(task)
    } else if (task.phase === 'running' && pendingCall(task).external) uncertain(task)
    else {
      const approval = task.phase === 'approval' && task.pending
        ? { name: task.pending.name, call: task.pending.id }
        : {}
      task.phase = 'stopped'
      task.result = '已停止本次任务。'
      delete task.pending
      delete task.wake
      event(task, 'stopped', task.result, approval)
    }
  }
}

export function selectReady(state: WorkState, occupied: Set<string>, readyToRun: (task: WorkTask) => boolean = () => true) {
  for (const task of state.tasks) if (task.phase === 'thinking') occupied.add(task.owner)
  const ready = state.tasks
    .filter((t) => t.phase === 'queued' && readyToRun(t))
    .sort((a, b) => a.attempts - b.attempts || a.updated - b.updated)
  return ready.filter(({ owner }) => {
    if (occupied.has(owner)) return false
    occupied.add(owner)
    return true
  })
}

// A reply blocked at delivery must not reappear through the child's journal.
// Resolve descendants only when a blocked branch exists.
export function withheldBranches(tasks: WorkTask[]) {
  const blocked = new Set<string>()
  const key = (parent: string, call: string | undefined, peer: string | undefined) => JSON.stringify([parent, call, peer])
  for (const t of tasks) {
    for (const e of t.history ?? []) {
      if (e.type === 'reply' && e.outcome === 'withheld') blocked.add(key(t.id, e.call, e.peer))
    }
  }
  if (!blocked.size) return
  const hidden = new Set<string>()
  const children = new Map<string, string[]>()
  for (const t of tasks) {
    if (!t.parent) continue
    if (blocked.has(key(t.parent, t.history?.[0]?.call, t.owner))) hidden.add(t.id)
    let group = children.get(t.parent)
    if (!group) children.set(t.parent, group = [])
    group.push(t.id)
  }
  for (const id of hidden) for (const child of children.get(id) ?? []) hidden.add(child)
  return hidden
}
