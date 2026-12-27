import { createContext } from 'react'
import type { Company } from '../../../../shared/domain/office/model'
import type { Command } from '../../../../shared/application/duty'
import type { WorkOrigin } from '../../../../shared/contracts/handoff'
import { validWorkOrigin } from '../../../../shared/contracts/work-status'
import { callHarness, supportsEntryWork } from '../../platform/application/workspace'
import { phaseLabels } from './harnessClient'

export const supportsEntries = supportsEntryWork
export const EntryContext = createContext<{
  canWrite?: () => boolean
  openWork?: (root: string) => void
  // The owner's answers on a confirmation card: remember a company setting,
  // or raise the call allowance. Without them the card still confirms once.
  remember?: (edit: (c: Company) => void) => boolean
  request?: (command: Command) => Promise<boolean>
}>({})

export type EntryResult = {
  id: string
  owner: string
  origin: WorkOrigin
  goal: string
  result: string
  created: number
  updated: number
}
const invitationFields = [
  'waiting',
  'accepted',
  'done',
  'decline',
  'counter',
  'expired',
  'blocked',
] as const
type InvitationCounts = Record<(typeof invitationFields)[number], number>
const dissentFields = ['pending', 'adopt', 'overrule', 'reassign'] as const
type DissentCounts = Record<(typeof dissentFields)[number], number>
function validCounts<K extends string>(value: Record<K, number>, fields: readonly K[]) {
  if (!value || Object.keys(value).length !== fields.length) return false
  if (!fields.every((key) => count(value[key]))) return false
  const total = fields.reduce((sum, key) => sum + value[key], 0)
  return total > 0 && total < 24
}

export const entryWakeKinds = { evidence: '新证据', reply: '同事回信', approval: '工具回执' }
type WakeSource = { owner: string; kind: keyof typeof entryWakeKinds }
type Wake = WakeSource & { expires: number; quiet: boolean; received: boolean; pending: number }
type LastWake = WakeSource & { at: number; delayMs: number }

export type EntryItem = EntryResult & {
  invitations?: InvitationCounts
  dissent?: DissentCounts
  wake?: Wake
  lastWake?: LastWake
  phase: keyof typeof phaseLabels
  next: string
  used: number
  limit: number
  usage: { input: number; output: number; unknown: number }
  open: boolean
  deliveryVersion?: string
  review?: { decision: 'accepted' | 'returned'; at: number; successor?: string }
  continuedBy?: string
  attention?: { id: string; owner: string; phase: 'uncertain' | 'approval' }
  truncated?: true
}
export type EntryPage = {
  projectBudget?: string
  version: 1
  revision: string
  items: EntryItem[]
  more: boolean
  unchanged?: true
}
const invalid = '来源工作回执不匹配，请刷新后核对。'
const identifier = (s: unknown) => typeof s === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(s)
const token = (v: unknown) => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v)
const count = (v: number) => Number.isSafeInteger(v) && v >= 0
const short = (s: unknown, n: number) => typeof s === 'string' && s.length <= n
const timestamp = (n: number) => count(n) && n <= 8640000000000000
const wakeSource = (w: WakeSource) =>
  w && identifier(w.owner) && typeof w.kind === 'string' && Object.hasOwn(entryWakeKinds, w.kind)

function validWake(w: Wake) {
  return (
    wakeSource(w) &&
    Object.keys(w).length === 6 &&
    timestamp(w.expires) &&
    typeof w.quiet === 'boolean' &&
    typeof w.received === 'boolean' &&
    (w.received || w.kind === 'evidence') &&
    count(w.pending) &&
    w.pending > 0 &&
    w.pending <= 24
  )
}

function validLastWake(w: LastWake) {
  return wakeSource(w) && Object.keys(w).length === 4 && timestamp(w.at) && count(w.delayMs)
}

export async function entryDigest(value: string) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
  return Array.from(new Uint8Array(bytes), (n) => n.toString(16).padStart(2, '0')).join('')
}

function project(item: EntryItem, source: WorkOrigin, expected?: string): EntryItem {
  if (!item || !validWorkOrigin(item.origin)) throw Error(invalid)
  const {
    id,
    owner,
    phase,
    origin,
    created,
    updated,
    goal,
    result,
    open,
    used,
    limit,
    next,
    invitations,
    dissent,
    wake,
    lastWake,
    usage,
    attention,
    review,
    deliveryVersion,
    continuedBy,
    truncated,
  } = item
  if (
    !identifier(id) ||
    !identifier(owner) ||
    (expected && id !== expected) ||
    origin.kind !== source.kind ||
    origin.id !== source.id ||
    origin.topic !== source.topic ||
    typeof phase !== 'string' ||
    !Object.hasOwn(phaseLabels, phase) ||
    typeof open !== 'boolean' ||
    ![created, updated, used, limit, usage?.input, usage?.output, usage?.unknown].every(count) ||
    limit > 24 ||
    used > limit ||
    !short(goal, 1200) ||
    !short(result, 30000) ||
    !short(next, 400) ||
    (invitations !== undefined && !validCounts(invitations, invitationFields)) ||
    (dissent !== undefined &&
      (!validCounts(dissent, dissentFields) ||
        dissent.pending + dissent.reassign > (invitations?.blocked ?? 0) ||
        dissent.adopt + dissent.overrule +
          (invitations ? Object.values(invitations).reduce((a, b) => a + b, 0) : 0) >= 24)) ||
    (wake !== undefined && (!open || !validWake(wake))) ||
    (lastWake !== undefined && !validLastWake(lastWake)) ||
    (continuedBy !== undefined && !identifier(continuedBy)) ||
    (truncated !== undefined && truncated !== true) ||
    (review !== undefined &&
      (!review ||
        phase !== 'done' ||
        !count(review.at) ||
        !['accepted', 'returned'].includes(review.decision) ||
        (review.successor !== undefined && !identifier(review.successor)))) ||
    (attention !== undefined &&
      (!attention ||
        !identifier(attention.id) ||
        !identifier(attention.owner) ||
        !['approval', 'uncertain'].includes(attention.phase))) ||
    (deliveryVersion !== undefined &&
      (!token(deliveryVersion) ||
        !origin.version ||
        !result ||
        phase !== 'done' ||
        truncated ||
        open ||
        attention ||
        review?.decision === 'returned'))
  )
    throw Error(invalid)
  return {
    id,
    owner,
    origin,
    phase,
    goal,
    result,
    created,
    updated,
    open,
    used,
    limit,
    next,
    invitations,
    dissent,
    wake,
    lastWake,
    usage: { input: usage.input, output: usage.output, unknown: usage.unknown },
    deliveryVersion,
    continuedBy,
    truncated,
    review: review && { decision: review.decision, at: review.at, successor: review.successor },
    attention: attention && { id: attention.id, phase: attention.phase, owner: attention.owner },
  }
}

// Read by source, including earlier versions, but never apply across versions.
export async function readEntry(
  company: string,
  origin: WorkOrigin,
  options: { signal?: AbortSignal; id?: string; ifRevision?: string } = {},
): Promise<EntryPage> {
  const { signal, id, ifRevision } = options
  const { kind, id: source, topic } = origin
  const timeout = AbortSignal.timeout(10000)
  const lifetime = signal ? AbortSignal.any([signal, timeout]) : timeout
  const page = await callHarness(
    company,
    {
      op: 'entry',
      origin: { kind, id: source, topic },
      id,
      ifRevision,
    },
    lifetime,
  )
  lifetime.throwIfAborted()
  if (page?.version !== 1 || !token(page.revision)) throw Error(invalid)
  const revision = page.revision
  if (page.unchanged === true && ifRevision === revision && !page.items)
    return { version: 1, revision, unchanged: true, items: [], more: false }
  if (
    !Array.isArray(page.items) ||
    page.items.length > (id ? 1 : 8) ||
    page.unchanged !== undefined ||
    typeof page.more !== 'boolean'
  )
    throw Error(invalid)
  const items = page.items.map((item: EntryItem) => project(item, origin, id))
  if (new Set(items.map((item: EntryItem) => item.id)).size !== items.length) throw Error(invalid)
  return { version: 1, revision, items, more: page.more,
    ...(page.projectBudget === source && kind === 'team' ? { projectBudget: source } : {}) }
}

type Outstanding = { id: string; owner: string; state: 'active' | 'review' | 'help' }
export async function checkGoalProject(company: string, id: string, signal: AbortSignal) {
  const result = await callHarness(company, { op: 'entry', origin: { kind: 'team', id }, projectCheck: true },
    AbortSignal.any([signal, AbortSignal.timeout(10000)]))
  signal.throwIfAborted()
  const rows: Outstanding[] = result?.outstanding
  if (result?.version !== 1 || result.projectBudget !== id || !token(result.revision) ||
      !Array.isArray(rows) || rows.length > 32 || !rows.every((row) => row && identifier(row.id) &&
        identifier(row.owner) && ['active', 'review', 'help'].includes(row.state)) ||
      new Set(rows.map((row) => row.id)).size !== rows.length) throw Error(invalid)
  return { rows, revision: String(result.revision) }
}

export async function updateEntry(
  company: string,
  item: EntryItem,
  action: 'accept' | 'stop',
  signal: AbortSignal,
) {
  if (!item.origin.version || (action === 'accept' && (!item.deliveryVersion || item.review)))
    throw Error(invalid)
  const command =
    action === 'accept'
      ? { op: 'acceptDelivery', id: item.id, approved: true, deliveryVersion: item.deliveryVersion }
      : { op: 'stop', id: item.id, origin: item.origin }
  const result = await callHarness(
    company,
    command,
    AbortSignal.any([signal, AbortSignal.timeout(10000)]),
  )
  if (
    result?.accepted !== true ||
    result.id !== item.id ||
    (action === 'accept' && result.deliveryVersion !== item.deliveryVersion)
  )
    throw Error(invalid)
}

export async function verifyAccepted(company: string, item: EntryItem, signal: AbortSignal) {
  const {
    items: [fresh],
  } = await readEntry(company, item.origin, { id: item.id, signal })
  if (
    !item.origin.version ||
    !item.deliveryVersion ||
    fresh?.review?.decision !== 'accepted' ||
    fresh.deliveryVersion !== item.deliveryVersion ||
    fresh.origin.version !== item.origin.version ||
    fresh.owner !== item.owner ||
    fresh.goal !== item.goal ||
    fresh.result !== item.result
  )
    throw Error('交稿或验收记录已变化，请刷新后核对。')
  return fresh
}
