import { planWork, planState } from './plan-work.mjs'
import { planChildId, replyText } from './messages.mjs'
import { ended } from '../domain/turns.mjs'

const planned = (t) =>
  t.history.some((e) => e.type === 'plan' || (e.name === planWork && e.type === 'sent'))
const received = (t) => t.history[0]?.name === planWork && t.history[0]?.type === 'received'
const pendingPart = (plan) => {
  for (const [name, part] of plan.parts) if (part.reply?.outcome !== 'done') return name
}

// Neither free-form model output nor finish() can turn an unresolved latest
// assignment into a delivery. An older successful version is not a fallback.
export function unfinishedPlan(task) {
  if (task.parent || !planned(task)) return
  const plan = planState(task)
  if (!plan?.version) return '分工记录不完整，请核对工作单。'
  const part = pendingPart(plan)
  if (part) return '「' + part + '」仍需核实，无法交稿。请查看最新回信并补充资料或调整分工。'
}

function sameAssignment(root, child, sent) {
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
    first.peer === root.owner &&
    first.call === sent.call &&
    first.version === sent.version &&
    first.part === sent.part &&
    first.text === sent.text
  )
}

// Snapshots contain nested records, not relational rows. Check both directions
// of the link, including superseded versions. A stopped tree may lack replies.
export function validPlans(state, superseded) {
  const roots = []
  const branches = new Map()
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
    const pending = new Map()
    for (const e of root.history) {
      if (e.name !== planWork || (e.type !== 'sent' && e.type !== 'reply')) continue
      if (e.type === 'sent') {
        const id = planChildId(state, root, e.call, e.peer)
        const child = branches.get(id)
        if (!sameAssignment(root, child, e)) return false
        // Compare per part. An unchanged first-version assignment may
        // still be current after another part has been reassigned.
        if (plan.parts.get(e.part)?.sent !== e) superseded?.add(id)
        branches.delete(id)
        // planState already matched each reply to its version, peer and call.
        pending.set(e.part, child)
      } else {
        const child = pending.get(e.part)
        const active = e.outcome !== 'withheld'
        if (
          !child ||
          !ended(child) ||
          (active && e.outcome !== child.phase) ||
          e.text !== replyText(child, active)
        )
          return false
        pending.delete(e.part)
      }
    }
    for (const child of pending.values()) {
      if (root.phase === 'stopped' ? !['stopped', 'uncertain'].includes(child.phase) : ended(child))
        return false
    }
  }
  return branches.size === 0
}
