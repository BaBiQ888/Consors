import type { CommandServices, EmployeeCommand } from './ports.ts'
import type { WorkState, WorkTask } from '../domain/types.ts'
import { deliveryVersion } from '../domain/delivery-review.ts'
import { describeWork, displayStatus } from '../domain/work-status.ts'
import { find, hash, withheldBranches } from '../domain/turns.ts'
import { check, code } from '../domain/validation.ts'
import { pendingEvidence, wakeCommand } from './wake-queue.ts'

const shareable = (task: WorkTask) =>
  !task.parent && task.root === task.id && task.openVersion === undefined && !!task.fingerprint
const binding = (key: string, task: WorkTask) =>
  hash(['handoff', key, task.id, task.created, task.owner, task.fingerprint])

export type CardVersions = Map<string, { stamp: string; revision: string; expires?: number }>

export function deviceWork(
  { store, snapshot, runtime }: CommandServices,
  persist: (key: string, state: WorkState) => void,
  versions: CardVersions, key: string, d: EmployeeCommand,
) {
  // A poll may bypass the company snapshot only when the same bound card,
  // work revision and time-limited evidence window are still current.
  const stamp = d.op === 'deviceCard' ? store.revision?.(key) : undefined
  const scope = stamp ? hash([key, d.id, d.binding]) : ''
  const saved = stamp && versions.get(scope)
  if (saved && saved.stamp === stamp && saved.revision === d.ifRevision &&
    (saved.expires === undefined || Date.now() < saved.expires)) return { unchanged: true }
  const s = store.read(key)
  if (d.op === 'deviceCandidates') {
    const items = (s?.tasks ?? []).filter(shareable).sort((a, b) => b.updated - a.updated)
      .slice(0, 32).map((t) => ({
        id: t.id, owner: t.owner, goal: t.goal.slice(0, 120), binding: binding(key, t),
      }))
    return { items }
  }
  const root = code(d.id) && find(s, d.id)
  check(s && root && shareable(root) && binding(key, root) === d.binding, '请重新核对原单。')
  if (d.op === 'deviceCheck') return { checked: true }
  const group = s.tasks.filter((t) => t.root === root.id)
  const hidden = withheldBranches(group)
  const pending = group.find((t) => t.phase === 'approval' && t.pending && !hidden?.has(t.id))
  const wake = pendingEvidence(s, root)
  // A change to another work order must not invalidate an offline draft.
  const revision = hash([d.binding, group.map((t) => [
    t.id, t.phase, t.attempts, t.updated, t.pending?.id, t.pending?.signature, t.review,
  ]), wake?.version, wake?.revision])
  if (d.op === 'deviceEvidence') {
    check(d.approved === true && d.revision === revision && wake)
    const ack = wakeCommand(s, {
      client: d.client, company: d.company, id: root.id, op: 'wake', mode: 'evidence', approved: true,
      version: wake.version, revision: wake.revision, text: d.text, eventId: d.eventId,
    })
    if (!ack.duplicate) persist(key, s)
    return { accepted: true }
  }
  if (d.op === 'deviceConfirm') {
    check(d.approved === true && d.revision === revision && pending && pending.pending &&
      pending.pending.id === d.call && typeof d.allow === 'boolean')
    runtime.confirm(key, pending.id, pending.pending.id, d.allow)
    return { accepted: true }
  }
  check(d.op === 'deviceCard')
  if (stamp) {
    if (!versions.has(scope) && versions.size >= 32) {
      const first = versions.keys().next().value
      if (first) versions.delete(first)
    }
    versions.set(scope, { stamp, revision, expires: wake?.expires })
  }
  if (d.ifRevision === revision) return { unchanged: true }
  const used = group.reduce((n, t) => n + t.attempts, 0)
  const { state, step, reason, next, progress, label } = describeWork('harness', {
    ...root, kind: 'harness', status: displayStatus(root), used,
    delivery: root.review?.decision ?? (deliveryVersion(key, root) ? 'pending' : undefined),
  })
  const card = {
    revision, state, step, reason, next, progress, label, owner: root.owner, goal: root.goal,
    result: root.result, updated: root.updated, quiet: root.wake?.quiet === true,
    ...(wake ? { wait: { reason: wake.reason, expires: wake.expires, quiet: wake.quiet } } : {}),
  }
  if (!pending) return card
  // Only the first actionable call gets a destination preview. The original
  // scheduler still verifies the complete grant, route and signature at use.
  return Promise.resolve(snapshot({ ...s, tasks: pending === root ? [root] : [root, pending] }, key))
    .then(({ tasks }) => {
      const call = tasks.find((t) => t.id === pending.id)?.pending
      check(call)
      return { ...card, approval: { ...call, owner: pending.owner } }
    })
}
