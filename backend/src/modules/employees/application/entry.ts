import { dissentStatus } from '../domain/dissent-status.ts'
import type { EmployeeStore } from './employee-store.ts'
import type { WorkTask, WorkOrigin } from '../domain/types.ts'
import type { EmployeeCommand } from './ports.ts'
import { goalProjectId, validWorkOrigin } from '../../../../../shared/contracts/work-status.ts'
import { openDeliveryRoots } from '../../../../../shared/contracts/work-order.ts'
import { deliveryVersion } from '../domain/delivery-review.ts'
import { check, code } from '../domain/orders.ts'
import { exact } from '../domain/schema.ts'
import { ended, hash } from '../domain/turns.ts'
import { visibleWork } from './team-discovery.ts'
import { describeWork, displayStatus } from '../domain/work-status.ts'

const allowed = new Set(['op', 'client', 'company', 'origin', 'id', 'ifRevision', 'projectCheck'])
type EntryRoot = WorkTask & { origin: WorkOrigin }
type EntryStore = Pick<EmployeeStore, 'read'> & Partial<Pick<EmployeeStore,
  'workStatusRevision' | 'revision' | 'entryPage' | 'hasEntry'>>
const sameEntry = (task: WorkTask, { kind, id, topic }: WorkOrigin): task is EntryRoot =>
  !task.parent &&
  task.root === task.id &&
  task.engine === 'model' &&
  task.origin?.kind === kind &&
  task.origin.id === id &&
  task.origin.topic === topic

// The source is a navigation key within the authenticated company. A version
// also fences a stale action in the source UI, but never grants tool access.
export function checkEntryStop(task: WorkTask, d: EmployeeCommand) {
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
function invitationSummary(visible: WorkTask[]) {
  const counts = {
    waiting: 0,
    accepted: 0,
    done: 0,
    decline: 0,
    counter: 0,
    expired: 0,
    blocked: 0,
  }
  const dissent = { pending: 0, adopt: 0, overrule: 0, reassign: 0 }
  const dispositions = dissentStatus(visible)
  let total = 0
  for (const task of visible) {
    const first = task.history[0]
    if (first?.type !== 'received' || first.name !== 'invite_work') continue
    const status = dispositions.get(task.id)
    if (status) dissent[status]++
    // A resolved objection is neither a colleague's delivery nor a blocker.
    if (status === 'adopt' || status === 'overrule') continue
    total++
    const decision = task.history.find((e) => e.type === 'answer')?.decision
    if (task.phase === 'done') counts.done++
    else if (decision === 'decline' || decision === 'counter' || decision === 'expired') counts[decision]++
    else if (ended(task) || task.phase === 'uncertain') counts.blocked++
    else if (decision === 'accept') counts.accepted++
    else counts.waiting++
  }
  return {
    ...(total ? { invitations: counts } : {}),
    ...(dispositions.size ? { dissent } : {}),
  }
}

// Keep one actionable deadline and one past observation for the entire
// order. Never copy the ticket, model-written reason or raw evidence.
function wakeSummary(visible: WorkTask[]) {
  let first: WorkTask | undefined
  let lastWake: (WorkTask['lastWake'] & { owner: string }) | undefined
  let pending = 0
  for (const task of visible) {
    if (task.wake && ['listening', 'queued'].includes(task.phase)) {
      pending++
      if (!first?.wake || task.wake.expires < first.wake.expires) first = task
    }
    if (task.lastWake && (!lastWake || task.lastWake.at > lastWake.at)) {
      const { kind, at, delayMs } = task.lastWake
      lastWake = { owner: task.owner, kind, at, delayMs }
    }
  }
  if (!first?.wake) return { lastWake }
  const { kind, quiet, expires, receivedAt } = first.wake
  return {
    first,
    wake: { owner: first.owner, kind, expires, quiet, received: receivedAt !== undefined, pending },
    lastWake,
  }
}

function summary(
  key: string, root: EntryRoot, group: WorkTask[], open: boolean, company: string, superseded?: Set<string>,
) {
  const visible = group.some((t) => t.wake || t.lastWake || t.history?.[0]?.name === 'invite_work')
    ? visibleWork(company, group, superseded)
    : []
  const collaboration = invitationSummary(visible)
  const { first, wake, lastWake } = wakeSummary(visible)
  const { id, owner, phase, goal, created, origin, limit, continuedBy, review } = root
  let used = 0
  let updated = review?.at ?? 0
  const usage = { input: 0, output: 0, unknown: 0 }
  for (const task of group) {
    used += task.attempts ?? 0
    updated = Math.max(updated, task.updated ?? task.created ?? 0)
    for (const field of ['input', 'output', 'unknown'] as const) {
      const n = task.usage[field]
      check(Number.isSafeInteger(n) && n >= 0, '请核对工作用量。')
      // Individually valid receipts in old work can overflow only in sum.
      // Keep their source unreadable without preventing other work or startup.
      if (usage[field] > Number.MAX_SAFE_INTEGER - n) return { id, origin, usageOverflow: true }
      usage[field] += n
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
    ...collaboration,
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

// Build the same public cards at commit as in the legacy snapshot reader.
// Work and branches stay in admission order even if their timestamps tie.
export type EntryCard = ReturnType<typeof summary>

export function* entryCards(key: string, tasks: WorkTask[], superseded?: Set<string>): Generator<EntryCard> {
  const roots = tasks.filter((task): task is EntryRoot => !!task.origin && sameEntry(task, task.origin))
  if (!roots.length) return
  const scope: unknown = JSON.parse(key)
  check(Array.isArray(scope) && typeof scope[1] === 'string')
  const company: string = scope[1]
  const groups = new Map<string, WorkTask[]>(roots.map((root) => [root.id, []]))
  for (const task of tasks) groups.get(task.root)?.push(task)
  const open = openDeliveryRoots(tasks)
  for (const root of roots)
    yield summary(key, root, groups.get(root.id) ?? [], open.has(root.id), company, superseded)
}

export function readEntry(store: EntryStore, key: string, d: EmployeeCommand) {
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
  const header = { version: 1, revision,
    ...(origin.kind === 'team' && goalProjectId(origin.id) ? { projectBudget: origin.id } : {}) }
  if (d.projectCheck !== undefined) {
    check(d.projectCheck === true && header.projectBudget && !id && !ifRevision,
      '请核对交接项目。')
    // Only an explicit handover check needs roots older than the eight
    // visible cards and their unresolved children. No bodies leave the store.
    const tasks = store.read(key)?.tasks ?? []
    const open = openDeliveryRoots(tasks)
    const outstanding = tasks.flatMap((task) => {
      if (task.parent || !(sameEntry(task, origin) || task.goalBudget === origin.id)) return []
      const state = open.has(task.id) ? 'active'
        : task.phase === 'done' && !task.review ? 'review'
        : task.phase === 'help' && !task.continuedBy ? 'help' : undefined
      return state ? [{ id: task.id, owner: task.owner, state }] : []
    })
    // Unrelated employee activity must not invalidate this project's review.
    return { ...header, revision: hash(['projectCheck', key, origin.id, outstanding]), outstanding }
  }
  if (revision === ifRevision) return { ...header, unchanged: true }
  function render({ items, more }: { items: EntryCard[]; more: boolean }) {
    check(!items.some((item) => item.usageOverflow), '请核对工作用量。')
    return { ...header, items, more }
  }
  if (store.entryPage) return render(store.entryPage(key, origin, id))

  // Compatibility for repositories without an indexed projection.
  if (store.hasEntry?.(key, origin, id) === false) return { ...header, items: [], more: false }

  // Roots append in admission order. Only hydrate a changed company with a
  // matching source. No full-board render or approval preview runs here.
  const tasks = store.read(key)?.tasks ?? []
  const roots = tasks.filter((t): t is EntryRoot => (!id || t.id === id) && sameEntry(t, origin))
  const page = roots.slice(-8).reverse()
  const groups = new Map<string, WorkTask[]>(page.map((root) => [root.id, []]))
  for (const task of tasks) groups.get(task.root)?.push(task)
  const open = openDeliveryRoots(tasks)
  const items = page.map((root) =>
    summary(key, root, groups.get(root.id) ?? [], open.has(root.id), d.company),
  )
  return render({ items, more: roots.length > page.length })
}
