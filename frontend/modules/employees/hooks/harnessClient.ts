import { useEffect, useRef, useState } from 'react'
import {
  continuationBlocker,
  deliveryBlocker,
  feedbackIssue,
  materialIssue,
  orderEnded,
} from '../../../../shared/contracts/work-order'
import { profileOf } from '../../../../shared/domain/employees/agent'
import { allowsTextTool, staffTextCatalog } from '../../../../shared/domain/tools/skills'
import { sandboxConnector, sandboxItems } from '../../../../shared/contracts/sandbox'
import { orderPhaseLabels } from '../../../../shared/contracts/work-status'
import type { EmployeeSession } from '../../../../shared/domain/office/sessions'
import { type Company } from '../../../../shared/domain/office/model'
import { activeStaff } from '../../../../shared/domain/office/journal'
import { pluginStoreKey, openPluginCenter } from '../../tools/application/plugins'
import { callHarness } from '../../platform/application/workspace'
import { hosted } from '../../platform/application/duty'

export const phaseLabels = orderPhaseLabels
export type SessionView = Omit<EmployeeSession, 'lastKind'> & { lastKind?: string }
export type WorkEvent = {
  audit?: {
    family: string
    version: string
    risk: string
    approval: string
    code: string
    bytes: number
    truncated: boolean
  }
  at: number
  call?: string
  type: string
  name?: string
  text: string
  peer?: string
  version?: number
  part?: string
  outcome?: 'done' | 'help' | 'stopped' | 'withheld'
  decision?: 'accept' | 'decline' | 'counter' | 'expired' | 'object' | 'adopt' | 'overrule' | 'reassign'
  expires?: number
  args?: object
}
type WakeKind = 'evidence' | 'reply' | 'approval'
export type WakeTicket = {
  kind: WakeKind
  version: string
  revision: number
  reason: string
  since: number
  expires: number
  quiet: boolean
  receivedAt?: number
}
export type WorkJob = {
  wake?: WakeTicket
  lastWake?: { kind: WakeKind; at: number; delayMs: number }
  origin?: import('../../../../shared/contracts/handoff').WorkOrigin
  continuedFrom?: string
  continuedBy?: string
  deliveryVersion?: string
  review?: { decision: 'accepted' | 'returned'; at: number; successor?: string }
  reworkOf?: string
  feedback?: string
  includeDraft?: true
  id: string
  owner: string
  root: string
  parent?: string
  goal: string
  source?: string
  team: string[]
  engine: 'model' | 'local'
  parallelReviews?: true
  negotiation?: true
  limit: number
  phase: keyof typeof phaseLabels
  attempts: number
  usage: { input: number; output: number; unknown: number }
  history: WorkEvent[]
  created: number
  updated: number
  result: string
  session?: string
  experienceOwners?: string[]
  memoryOwners?: string[]
  tools?: { id: string; name: string; kind: string; owners: string[]; tool: string }[]
  pending?: {
    id: string
    name: string
    args: object
    destination?: { origin: string; label: string; tool: string }
    error?: string
  }
}
// A reply can share a millisecond with its request and the entire child run.
// Visit that child's journal first so the stable time sort preserves causality.
export function workTimeline(group: WorkJob[]) {
  const rows: (WorkEvent & { owner: string; taskId: string; index: number })[] = []
  // Parallel children share one call. Their owner disambiguates each reply.
  const children = new Map<string, WorkJob>()
  for (const child of group) {
    const first = child.history[0]
    if (child.parent && first?.type === 'received' && first.call)
      children.set(JSON.stringify([child.parent, first.call, child.owner]), child)
  }
  const seen = new Set<string>()
  // A withheld reply must not reappear in the child log or its descendants.
  function hide(task: WorkJob) {
    if (seen.has(task.id)) return
    seen.add(task.id)
    for (const child of group) if (child.parent === task.id) hide(child)
  }
  for (const task of group) {
    for (const e of task.history) {
      if (e.type !== 'reply' || e.outcome !== 'withheld') continue
      const child = children.get(JSON.stringify([task.id, e.call, e.peer]))
      if (child) hide(child)
    }
  }
  function visit(task: WorkJob) {
    if (seen.has(task.id)) return
    seen.add(task.id)
    const response = task.history[0]?.name === 'invite_work'
      ? task.history.find((e) => e.type === 'answer')
      : undefined
    const objected = response?.decision === 'accept' && task.history.some((e) => e.type === 'objection')
    for (const [index, event] of task.history.entries()) {
      // The terminal help event enforces the delivery gate. A decline,
      // counterproposal or expiry already has its own visible response.
      if (event.type === 'help' && response && (response.decision !== 'accept' || objected)) continue
      if (event.type === 'reply' && event.call) {
        const child = children.get(JSON.stringify([task.id, event.call, event.peer]))
        if (child) visit(child)
      }
      const visible =
        event.outcome === 'withheld'
          ? { ...event, text: '', args: undefined, decision: undefined }
          : event
      rows.push({ ...visible, owner: task.owner, taskId: task.id, index })
    }
  }
  for (const root of group) if (!root.parent) visit(root)
  group.forEach(visit) // Also include children still awaiting a result.
  return rows.sort((a, b) => a.at - b.at)
}
type ReviewRequest = { peer: string; question: string; answer?: WorkEvent }
type ReviewGroup = { key: string; owner: string; requests: ReviewRequest[] }

// Render only forwarded replies. A child result may have been withheld on
// revocation, and cannot be substituted for the parent's confirmed message.
export function reviewGroups(rows: ReturnType<typeof workTimeline>) {
  const groups = new Map<string, ReviewGroup>()
  for (const event of rows) {
    if (event.name !== 'request_reviews' || !event.call || !event.peer) continue
    const key = JSON.stringify([event.taskId, event.call])
    if (event.type === 'sent' && !groups.has(key))
      groups.set(key, { key, owner: event.owner, requests: [] })
    const group = groups.get(key)
    if (!group) continue
    const request = group.requests.find((r) => r.peer === event.peer)
    if (event.type === 'sent' && !request)
      group.requests.push({ peer: event.peer, question: event.text })
    if (event.type === 'reply' && request && !request.answer) request.answer = event
  }
  return Array.from(groups.values())
}

type Assignment = {
  part: string
  version: number
  peer: string
  previous?: string
  question: string
  answer?: Pick<WorkEvent, 'text' | 'outcome'>
}
type Plan = { version: number; call: string; reason: string; changes: Assignment[] }

// Replacing a part invalidates its old answer immediately. Unchanged parts
// keep the exact assignment that produced their last confirmed reply.
export function workPlan(history: WorkEvent[]) {
  const versions: Plan[] = []
  const current = new Map<string, Assignment>()
  for (const e of history) {
    if (e.name !== 'plan_work' || !e.call || !e.version) continue
    if (e.type === 'plan') {
      if (e.version === versions.length + 1 && e.version <= 3)
        versions.push({ version: e.version, call: e.call, reason: e.text, changes: [] })
      continue
    }
    const plan = versions.at(-1)
    if (!plan || plan.version !== e.version || plan.call !== e.call || !e.part || !e.peer) continue
    const prior = current.get(e.part)
    if (e.type === 'sent' && prior?.version !== e.version) {
      const assignment = {
        part: e.part,
        version: e.version,
        peer: e.peer,
        previous: prior?.peer,
        question: e.text,
      }
      current.set(e.part, assignment)
      plan.changes.push(assignment)
    } else if (
      e.type === 'reply' &&
      e.outcome &&
      prior?.version === e.version &&
      prior.peer === e.peer &&
      !prior.answer
    ) {
      prior.answer = { outcome: e.outcome, text: e.outcome === 'withheld' ? '' : e.text }
    }
  }
  return { versions, current }
}

export type WorkBoard = {
  wakeStats?: {
    waiting: number
    queued: number
    quiet: number
    oldestMs: number
    lastDelayMs: number
  }
  revision?: string
  tasks: WorkJob[]
  employees: { id: string; name: string; role: string }[]
  sessions: SessionView[]
}
export const workEnded = (t: WorkJob) => orderEnded(t)

// Never let a waiting branch hide a sibling's unresolved external receipt.
// The order picker and the detail card must show the same priority.
export function workAttention(tasks: WorkJob[]) {
  const byRoot = new Map<string, WorkJob>()
  function priority(job: WorkJob) {
    if (job.phase === 'uncertain') return 3
    if (job.phase === 'approval') return 2
    if (job.phase === 'listening' || job.wake?.quiet) return 1
    if (job.id === job.root && ((job.phase === 'done' && job.deliveryVersion && !job.review) ||
      (job.phase === 'help' && !job.continuedBy))) return 1
    return 0
  }
  let count = 0
  for (const task of tasks) {
    const rank = priority(task)
    if (!rank) continue
    count++
    const prev = byRoot.get(task.root)
    if (!prev || priority(prev) < rank) byRoot.set(task.root, task)
  }
  return { count, byRoot }
}

export function workLabel(job: Pick<WorkJob, 'phase' | 'continuedBy'> & {
  review?: { decision: string }
  wake?: { quiet: boolean }
}) {
  if (job.continuedBy && job.phase === 'help') return '已补料续办'
  if (job.phase === 'done' && job.review?.decision === 'accepted') return '已验收'
  if (job.phase === 'done' && job.review?.decision === 'returned') return '已退回返工'
  if (job.phase === 'listening' && job.wake?.quiet) return phaseLabels.listening + ' · 已静默'
  if (job.phase === 'queued' && job.wake) return job.wake.quiet ? '静默中 · 已收事件' : '等待唤醒'
  return phaseLabels[job.phase]
}

export type ReworkDraft = {
  reworkOf: string
  deliveryVersion: string
  feedback: string
  includeDraft?: true
}

export function deliveryIssue(previous: WorkJob | undefined, tasks: WorkJob[], version?: string) {
  if (!previous) return '原交稿单已清除或当前不可见，请取消返工。'
  if (version && version !== previous.deliveryVersion) return '原交稿版本已变更，请重新核对。'
  return (
    deliveryBlocker(previous, tasks) ||
    (typeof previous.deliveryVersion === 'string' && /^[0-9a-f]{64}$/.test(previous.deliveryVersion)
      ? ''
      : '无法核对交稿版本，请更新本机服务并刷新。')
  )
}

export function reworkIssue(
  draft: ReworkDraft,
  previous: WorkJob | undefined,
  source: string,
) {
  return (
    feedbackIssue(draft.feedback) ||
    (previous?.engine === 'local' ? materialIssue(previous, source) : '')
  )
}

// These commands acknowledge only the identified operation. Never install
// their responses as a board, even if a different server returns extra fields.
export function receiptFor(command: Record<string, unknown>) {
  const { op } = command
  if (op === 'wake')
    return (receipt: Record<string, unknown> | null) => {
      if (
        receipt?.accepted !== true ||
        receipt.id !== command.id ||
        receipt.mode !== command.mode ||
        !command.version ||
        receipt.version !== command.version ||
        typeof command.revision !== 'number' ||
        receipt.revision !== command.revision + 1 ||
        typeof receipt.duplicate !== 'boolean'
      )
        throw Error('无法核对唤醒操作回执。')
    }
  if (op !== 'continue' && op !== 'rework' && op !== 'acceptDelivery') return
  const key = { continue: 'continuedFrom', rework: 'reworkOf', acceptDelivery: 'deliveryVersion' }[op]
  return (receipt: Record<string, unknown> | null) => {
    if (
      receipt?.accepted !== true ||
      receipt.id !== command.id ||
      !command[key] ||
      receipt[key] !== command[key]
    ) {
      const name = { continue: '续办', rework: '返工', acceptDelivery: '验收' }[op]
      throw Error('无法核对' + name + '回执。')
    }
  }
}

// Entry pages and the company assistant receive an acceptance receipt for a
// new order, not a board. Follow-ups use the same checks as the desk.
export function acceptedOrder(command: Record<string, unknown>, receipt: Record<string, unknown> | null) {
  const check = receiptFor(command)
  if (check) return check(receipt)
  if (receipt?.accepted !== true || receipt.id !== command.id) throw Error('无法核对接单回执。')
}

export const canContinue = (root: WorkJob, tasks: WorkJob[]) => !continuationBlocker(root, tasks)

export function continuationIssue(previous: WorkJob | undefined, tasks: WorkJob[], source: string) {
  if (!previous) return '原工作单已清除或当前不可见，请取消续办。'
  return continuationBlocker(previous, tasks) || materialIssue(previous, source)
}
export { activeStaff }
export function orderPerson(s: Company['staff'][number]) {
  return { id: s.id, name: s.name, role: s.role, profile: profileOf(s) }
}
export function importedGrants(c: Company, sandbox = false) {
  const eligible = new Map(activeStaff(c).map((s) => [s.id, s]))
  const staff = [...eligible.keys()]
  const m14 = (c.m14?.installed ?? []).flatMap((g) => {
    const kind = g.item.type
    if (g.issuer !== c.id || !(kind === 'mcp' || kind === 'skill' || kind === 'local')) return []
    if (g.item.type === 'mcp' && g.item.connector === sandboxConnector) return []
    if (kind === 'local' && !staffTextCatalog.some((item) =>
      item.id === g.item.id && item.name === g.item.name && item.about === g.item.about,
    )) return []
    return [
      {
        kind,
        id: kind + ':' + g.item.id,
        owners: g.owners.filter((id) => {
          const person = eligible.get(id)
          return person && (kind !== 'local' || allowsTextTool(g.item.id, profileOf(person).tools))
        }),
        automatic: g.automatic ?? [],
        item: g.item,
        about: g.item.about,
      },
    ]
  })
  const local = sandbox ? sandboxItems.map((item) => ({
    kind: item.type,
    id: 'mcp:' + item.id,
    owners: staff,
    automatic: [] as string[],
    item,
    about: item.about,
  })) : []
  let center: ReturnType<typeof openPluginCenter>
  try {
    center = openPluginCenter(c.id)
  } catch {
    // An unreadable local plugin shelf must not suppress unrelated grants.
    return [...m14, ...local]
  }
  const principal = (id: string) => eligible.get(id)?.pluginIdentity ?? id
  const available = new Map(staff.map((id) => [id, center.availableFor(principal(id), !eligible.get(id)?.pluginIdentity)]))
  const standing = new Map(staff.map(id => [id, center.automaticFor(principal(id))]))
  const plugins = center.entries
    .filter((e) => e.status === 'enabled' && !e.blocked && e.plugin.permissions.includes('result.transfer'))
    .map(({ plugin }) => ({
      automatic: staff.filter(id => standing.get(id)?.has(plugin.id)),
      kind: 'plugin' as const,
      id: 'plugin:' + plugin.id,
      item: plugin,
      owners: staff.filter((id) => available.get(id)?.has(plugin.id)),
      about: 'v' + plugin.version + ' · 对本单原文执行本地文本处理，结果交给员工。' +
        (plugin.api === 2 && plugin.dependencies.length
          ? '请为该员工一并勾选依赖 ' + plugin.dependencies.map((d) => d.id + ' v' + d.version).join('、')
          : ''),
    }))
  return [...m14, ...plugins.filter((g) => g.owners.length > 0), ...local]
}
// Only for in-memory comparison. Definition text never enters a DOM key.
export function toolSelectionKey(tools: ReturnType<typeof importedGrants>) {
  return JSON.stringify(tools.map(({ id, owners, item, automatic }) => [id, owners, item, automatic]))
}

export function useToolRevision(company: string) {
  const [revision, update] = useState(0)
  useEffect(() => {
    const changed = () => update((n) => n + 1)
    const storage = (e: StorageEvent) => {
      if (!e.key || e.key === pluginStoreKey(company)) changed()
    }
    window.addEventListener('storage', storage)
    window.addEventListener('consors:plugin-change', changed)
    return () => {
      window.removeEventListener('storage', storage)
      window.removeEventListener('consors:plugin-change', changed)
    }
  }, [company])
  return revision
}
export const workMarker = (company: string) => 'consors:harness:v1:' + company
async function hash(value: unknown) {
  const bytes = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(JSON.stringify(value)),
  )
  return Array.from(new Uint8Array(bytes), (n) => n.toString(16).padStart(2, '0')).join('')
}
// Only a current installation AND a current owner can supply a standing grant.
export function automaticPairs(tools: ReturnType<typeof importedGrants>) {
  return tools.flatMap(g => g.owners.filter(owner => g.automatic?.includes(owner))
    .map(owner => JSON.stringify([g.id, owner])))
}

export async function restrictWork(c: Company, permits = importedGrants(c, true), current = () => true) {
  const people = activeStaff(c).map(orderPerson)
  const command = {
    op: 'restrict', receiptOnly: true,
    people: await Promise.all(people.map(async p => ({ id: p.id, hash: await hash(p) }))),
    permits: await Promise.all(permits.map(async g => ({
      id: g.id, hash: await hash(g.item), owners: g.owners,
    }))),
  }
  if (!current()) return
  const ack = await callHarness(c.id, command, AbortSignal.timeout(10000))
  if (ack?.restricted !== true) throw Error('后台未确认权限同步。')
}

// Changes in staff permissions, tool ownership or plugin versions may only
// narrow already-approved work. Never copy unselected documents to the service.
export function useHarnessRestrictions(c: Company, notify: (s: string) => void) {
  const prev = useRef('')
  useEffect(() => {
    if (!hosted()) return
    const sync = async () => {
      if (!localStorage.getItem(workMarker(c.id))) return
      const people = activeStaff(c).map(orderPerson)
      let permits: ReturnType<typeof importedGrants> = []
      try {
        permits = importedGrants(c, true)
      } catch {
        /* A damaged directory can no longer authorize calls. */
      }
      const current = JSON.stringify([c.id, people, permits])
      if (prev.current === current) return
      prev.current = current
      await restrictWork(c, permits, () => prev.current === current)
    }
    const run = () =>
      void sync().catch(() => {
        prev.current = ''
        notify('未能同步员工权限，请到员工后台检查并停止相关工作单。')
      })
    run()
    const change = (e: StorageEvent) => {
      if (e.key === pluginStoreKey(c.id) || !e.key) run()
    }
    window.addEventListener('storage', change)
    window.addEventListener('consors:plugin-change', run)
    window.addEventListener('online', run)
    return () => {
      window.removeEventListener('storage', change)
      window.removeEventListener('consors:plugin-change', run)
      window.removeEventListener('online', run)
    }
  }, [c])
}
