// A decision occupies one employee only while thinking. A tool, message
// or approval has its own durable correlation id and releases that slot.
import { createHash, randomUUID } from 'node:crypto'
// Match the maximum valid M17 company snapshot, including former employees.
export const sessionCapacity = 64 + 512
export function sessionIssue(session, size) {
  if (!session && size >= sessionCapacity) return '公司员工会话数已达上限，无法建立新会话。'
  if (session?.turns === Number.MAX_SAFE_INTEGER) return '员工会话轮次已达上限。'
}
export const sessionOf = (s, id) => s.sessions.find((a) => a.owner === id)
export const rootOf = (s, t) => find(s, t.root)
export { orderEnded as ended } from '../../../../shared/contracts/work-order.mjs'
export function enabled(employee, engine) {
  const profile = employee?.profile
  if (!Array.isArray(profile?.tools)) return false
  return engine === 'local'
    ? profile.tools.includes('build_brief')
    : engine === 'model' && profile.model !== null && profile.tools.includes('draft_markdown')
}
export const granted = (state, task) =>
  task.team.includes(task.owner) && enabled(current(state, task), task.engine)
export const hash = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex')
export const find = (state, id) => state?.tasks.find((t) => t.id === id)
export const current = (state, task) => state.employees.find((e) => e.id === task.owner)
export function authorized(state, task) {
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
    ...(root?.continuedFrom ? [{ continuedFrom: root.continuedFrom }] : []),
    ...(root?.reworkOf
      ? [{ reworkOf: root.reworkOf, feedback: root.feedback, includeDraft: root.includeDraft,
          priorDraft: root.priorDraft }]
      : []),
  ])
}
export const signature = (state, task, tool, { id, name, args }) =>
  hash([authorized(state, task), tool, id, name, args])
const active = new Set(['queued', 'thinking', 'running', 'waiting', 'listening', 'approval'])
const unknown = '调用结果不明，已暂停。请先核对服务回执，再决定如何处理。'
export function event(task, type, text, extra = {}) {
  task.updated = Math.max(task.updated, Date.now())
  task.history.push({ type, at: task.updated, text, ...extra })
}
export function uncertain(task) {
  task.phase = 'uncertain'
  task.result = unknown
  event(task, 'uncertain', unknown, { call: task.pending.id, name: task.pending.name })
}
export function withinBudget(state, task, additional = 0) {
  const root = find(state, task.root)
  const used = state.tasks.reduce((n, t) => n + (t.root === task.root ? t.attempts : 0), 0)
  return Number.isSafeInteger(root?.limit) && used + additional <= Math.min(root.limit, 24)
}
export function consume(state, task) {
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

export function stopTree(state, roots, charge) {
  for (const task of state.tasks) {
    if (!roots.has(task.root) || !active.has(task.phase)) continue
    if (task.phase === 'thinking' && task.engine === 'model') {
      charge(task, task.pending.id, undefined)
      uncertain(task)
    } else if (task.phase === 'running' && task.pending.external) uncertain(task)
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

export function selectReady(state, occupied, readyToRun = () => true) {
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
export function withheldBranches(tasks) {
  const blocked = new Set()
  const key = (parent, call, peer) => JSON.stringify([parent, call, peer])
  for (const t of tasks) {
    for (const e of t.history ?? []) {
      if (e.type === 'reply' && e.outcome === 'withheld') blocked.add(key(t.id, e.call, e.peer))
    }
  }
  if (!blocked.size) return
  const hidden = new Set()
  const children = new Map()
  for (const t of tasks) {
    if (!t.parent) continue
    if (blocked.has(key(t.parent, t.history?.[0]?.call, t.owner))) hidden.add(t.id)
    if (!children.has(t.parent)) children.set(t.parent, [])
    children.get(t.parent).push(t.id)
  }
  for (const id of hidden) for (const child of children.get(id) ?? []) hidden.add(child)
  return hidden
}
