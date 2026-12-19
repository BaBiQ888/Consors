import { validWorkOrigin } from '../../../../shared/contracts/work-status.mjs'
import { openDeliveryRoots } from '../../../../shared/contracts/work-order.mjs'
import { deliveryVersion } from '../domain/delivery-review.mjs'
import { check, code } from '../domain/orders.mjs'
import { exact } from '../domain/schema.mjs'
import { ended, hash } from '../domain/turns.mjs'
import { visibleWork } from './team-discovery.mjs'
import { describeWork, displayStatus } from '../domain/work-status.mjs'

const allowed = new Set(['op', 'client', 'company', 'origin', 'id', 'ifRevision'])
const sameEntry = (task, { kind, id, topic }) =>
  !task.parent &&
  task.root === task.id &&
  task.engine === 'model' &&
  task.origin?.kind === kind &&
  task.origin.id === id &&
  task.origin.topic === topic

// The source is a navigation key within the authenticated company. A version
// also fences a stale action in the source UI, but never grants tool access.
export function checkEntryStop(task, d) {
  check(
    exact(d, ['op', 'client', 'company', 'id', 'origin']) &&
      validWorkOrigin(d.origin) &&
      d.origin.version &&
      sameEntry(task, d.origin) &&
      task.origin.version === d.origin.version,
    '工作来源或版本已变化，请刷新后核对。',
  )
}

// Aggregate only the current, visible branches. No request, answer,
// material or colleague configuration belongs in the source card.
function invitationSummary(visible) {
  const counts = {
    waiting: 0,
    accepted: 0,
    done: 0,
    decline: 0,
    counter: 0,
    expired: 0,
    blocked: 0,
  }
  let total = 0
  for (const task of visible) {
    const first = task.history[0]
    if (first?.type !== 'received' || first.name !== 'invite_work') continue
    total++
    const decision = task.history.find((e) => e.type === 'answer')?.decision
    if (task.phase === 'done') counts.done++
    else if (['decline', 'counter', 'expired'].includes(decision)) counts[decision]++
    else if (ended(task) || task.phase === 'uncertain') counts.blocked++
    else if (decision === 'accept') counts.accepted++
    else counts.waiting++
  }
  if (total) return counts
}

// Keep one actionable deadline and one past observation for the entire
// order. Never copy the ticket, model-written reason or raw evidence.
function wakeSummary(visible) {
  let first
  let lastWake
  let pending = 0
  for (const task of visible) {
    if (task.wake && ['listening', 'queued'].includes(task.phase)) {
      pending++
      if (!first || task.wake.expires < first.wake.expires) first = task
    }
    if (task.lastWake && (!lastWake || task.lastWake.at > lastWake.at)) {
      const { kind, at, delayMs } = task.lastWake
      lastWake = { owner: task.owner, kind, at, delayMs }
    }
  }
  if (!first) return { lastWake }
  const { kind, quiet, expires, receivedAt } = first.wake
  return {
    first,
    wake: { owner: first.owner, kind, expires, quiet, received: receivedAt !== undefined, pending },
    lastWake,
  }
}

function summary(key, root, group, open, company) {
  const visible = group.some((t) => t.wake || t.lastWake || t.history?.[0]?.name === 'invite_work')
    ? visibleWork(company, group)
    : []
  const invitations = invitationSummary(visible)
  const { first, wake, lastWake } = wakeSummary(visible)
  const { id, owner, phase, goal, created, origin, limit, continuedBy, review } = root
  let used = 0
  let updated = Math.max(root.updated, review?.at ?? 0)
  const usage = { input: 0, output: 0, unknown: 0 }
  for (const task of group) {
    used += task.attempts
    updated = Math.max(updated, task.updated)
    for (const field of Object.keys(usage)) {
      usage[field] += task.usage[field]
      check(Number.isSafeInteger(usage[field]), '请核对工作用量。')
    }
  }

  // A child can need reconciliation even after its parent has stopped.
  // Do not disclose that child's goal, result or tool parameters.
  const pending =
    group.find((task) => task.phase === 'uncertain') ??
    group.find((task) => task.phase === 'approval')
  const action = pending ?? first ?? root
  const status = continuedBy && !pending ? 'reported' : displayStatus(action)
  const truncated = typeof root.result !== 'string' || root.result.length > 30000
  const result = !truncated && (ended(root) || phase === 'uncertain') ? root.result : ''
  // A transfer created before M81 does not bind a version of the source.
  // Its delivery can still be reviewed in the original employee desk.
  const token =
    !open && origin.version && result && review?.decision !== 'returned'
      ? deliveryVersion(key, root)
      : undefined
  const delivery = review?.decision ?? (token ? 'pending' : undefined)
  const { next } = describeWork('harness', {
    id: action.id,
    root: root.id,
    owner: action.owner,
    kind: 'harness',
    updated,
    status,
    delivery,
  })
  return {
    id,
    owner,
    origin: { ...origin },
    phase,
    goal,
    created,
    updated,
    result,
    usage,
    used,
    limit,
    open,
    next: token && !review ? '核对交稿后验收，或到员工后台退回返工' : next,
    ...(invitations ? { invitations } : {}),
    ...(wake ? { wake } : {}),
    ...(lastWake ? { lastWake } : {}),
    ...(truncated ? { truncated: true } : {}),
    ...(pending
      ? { attention: { id: pending.id, owner: pending.owner, phase: pending.phase } }
      : {}),
    ...(token ? { deliveryVersion: token } : {}),
    ...(review ? { review: { ...review } } : {}),
    ...(continuedBy ? { continuedBy } : {}),
  }
}

export function readEntry(store, key, d) {
  const { origin, id, ifRevision } = d
  check(
    Object.keys(d).every((field) => allowed.has(field)) &&
      validWorkOrigin(origin) &&
      origin.version === undefined &&
      (id === undefined || code(id)) &&
      (ifRevision === undefined ||
        (typeof ifRevision === 'string' && /^[a-f0-9]{64}$/.test(ifRevision))),
    '请核对工作来源、工作编号和查询版本。',
  )
  const stamp = store.workStatusRevision?.(key) ?? store.revision?.(key)
  check(stamp, '当前服务暂不支持按来源查询工作。')
  const revision = hash(['entry', 1, key, origin.kind, origin.id, origin.topic, id, stamp])
  const header = { version: 1, revision }
  if (revision === ifRevision) return { ...header, unchanged: true }
  if (store.hasEntry?.(key, origin, id) === false) return { ...header, items: [], more: false }

  // Roots append in admission order. Only hydrate a changed company with a
  // matching source. No full-board render or approval preview runs here.
  const tasks = store.read(key)?.tasks ?? []
  const roots = tasks.filter((t) => (!id || t.id === id) && sameEntry(t, origin))
  const page = roots.slice(-8).reverse()
  const groups = new Map(page.map((root) => [root.id, []]))
  for (const task of tasks) groups.get(task.root)?.push(task)
  const open = openDeliveryRoots(tasks)
  const items = page.map((root) =>
    summary(key, root, groups.get(root.id), open.has(root.id), d.company),
  )
  return { ...header, items, more: roots.length > page.length }
}
