import type { HistoryEntry, Plan, WorkTask } from '../domain/types.ts'
import type { TaskTree } from '../domain/communication.ts'
import { planWork, planState } from './plan-work.ts'
import { validBatchLinks } from './batch-journal.ts'

const planned = (t: WorkTask) =>
  t.history.some((e) => e.type === 'plan' || (e.name === planWork && e.type === 'sent'))
const received = (t: WorkTask) => t.history[0]?.name === planWork && t.history[0]?.type === 'received'
const pendingPart = (plan: Plan) => {
  for (const [name, part] of plan.parts) if (part.reply?.outcome !== 'done') return name
}

// Neither free-form model output nor finish() can turn an unresolved latest
// assignment into a delivery. An older successful version is not a fallback.
export function unfinishedPlan(task: WorkTask) {
  if (task.parent || !planned(task)) return
  const plan = planState(task)
  if (!plan?.version) return '分工记录不完整，请核对工作单。'
  const part = pendingPart(plan)
  if (part) return '「' + part + '」仍需核实，无法交稿。请查看最新回信并补充资料或调整分工。'
}

function sameAssignment(root: WorkTask, child: WorkTask, sent: HistoryEntry) {
  const first = child?.history[0]
  return (
    child &&
    received(child) &&
    child.parent === root.id &&
    child.root === root.id &&
    child.owner === sent.peer &&
    child.engine === root.engine &&
    child.limit === root.limit &&
    child.source === root.source &&
    child.history.every((e) => !Object.hasOwn(e, 'readFromRoot')) &&
    child.team?.length === root.team.length &&
    root.team.every((id, i) => id === child.team[i]) &&
    first?.peer === root.owner &&
    first.call === sent.call &&
    first.version === sent.version &&
    first.part === sent.part &&
    first.text === sent.text
  )
}

// Check both directions of every link, including superseded versions.
export function validPlans(state: TaskTree, superseded?: Set<string>) {
  const roots: WorkTask[] = []
  const branches = new Map<string, WorkTask>()
  for (const task of state.tasks) {
    if (received(task)) branches.set(task.id, task)
    if (planned(task)) roots.push(task)
  }
  for (const root of roots) {
    const plan = planState(root)
    if (!plan?.version || (!plan.complete && !['waiting', 'stopped'].includes(root.phase)))
      return false
    if (root.phase === 'done' && pendingPart(plan)) return false
    // The parent may be waiting on a later, ordinary collaboration instead.
    if (
      root.phase === 'waiting' &&
      plan.complete &&
      root.history.findLast((e) => e.type === 'sent')?.name === planWork
    )
      return false
    const linked = validBatchLinks(state, root, plan, branches, {
      protocol: (e) => e.name === planWork && (e.type === 'sent' || e.type === 'reply'),
      requirePeer: true,
      matches: (sent, child) => sameAssignment(root, child, sent),
    }, superseded)
    if (!linked) return false
  }
  return branches.size === 0
}
