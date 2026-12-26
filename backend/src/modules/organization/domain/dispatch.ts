import { object } from './cloud.ts'
import type { Permission } from './membership.ts'
export const dispatchLeaseMs = 15_000
export const hardLimit = 120_000
const attempts = 3
export const credential = (s: unknown): s is string =>
  typeof s === 'string' && /^[a-f0-9]{64}$/.test(s)
export const text = (s: unknown, max: number): s is string =>
  typeof s === 'string' &&
  s.length <= max &&
  !!s.trim() &&
  s.isWellFormed() &&
  !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u202a-\u202e\u2066-\u2069\ufffd]/.test(s)
export const title = (s: unknown, max: number): s is string => text(s, max) && !/[\r\n\t]/.test(s)
export function check(ok: unknown, status = 400, message = '请检查调度操作和参数。'): asserts ok {
  if (!ok) throw Object.assign(Error(message), { name: 'CloudError', status })
}
export function fields(cmd: unknown, keys: string[]) {
  check(object(cmd) && Object.keys(cmd).every((k) => keys.includes(k)))
}

export function dispatchPermission(command: unknown): Exclude<Permission, 'bill'> {
  switch (object(command) && command.op) {
    case 'list':
      return 'read'
    case 'register':
    case 'local':
    case 'revoke':
      return 'manage'
    case 'submit':
    case 'cancel':
      return 'dispatch'
    default:
      check(false, 400, '不支持该调度操作。')
  }
}

// Both the worker and the accepting station run the same bounded pure rules.
// The station verifies outputs before recording a billable completion.
export function executeDispatch({
  text: source,
  kind = 'seats',
  goal,
}: {
  text: unknown
  kind?: unknown
  goal: unknown
}) {
  check(text(source, 12000) && text(goal, 500), 400, '请填写任务目标和原文。')
  const rows = source
    .split(/\r\n?|\n/)
    .map((line) => line.trim())
    .filter(Boolean)
  if (kind === 'seats') {
    const lines = []
    let total = 0
    for (const hall of ['东厅', '西厅']) {
      const matches = rows.filter((row) => row.includes(hall))
      const parts =
        matches.length === 1 &&
        matches[0]?.match(/^(东厅|西厅)\s*可预约\s*([0-9]{1,7})\s*席[。.!！]?$/)
      check(parts && parts[1] === hall, 400, '需要东厅和西厅各一条明确的预约名额，格式见市集示例。')
      lines.push(matches[0])
      total += Number(parts[2])
    }
    return [...lines, '可预约合计 ' + total + ' 席。'].join('\n')
  }
  check(kind === 'summary')
  const pairs = (s: string) =>
    new Set(Array.from(s.toLowerCase().matchAll(/(?=([\p{L}\p{N}]{2}))/gu), (m) => m[1]))
  const words = pairs(goal)
  const picks = rows
    .map((row, index) => ({
      row,
      index,
      score: [...pairs(row)].filter((word) => words.has(word)).length,
    }))
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, 8)
    .sort((a, b) => a.index - b.index)
  check(picks.length, 400, '目标与原文没有连续两个字的匹配，请核对关键词。')
  return picks.map((p) => p.row).join('\n')
}

export function leaseDecision(
  job: UnfinishedJob,
  now: number,
  canDispatch: boolean,
): { status: 'cancelled' | 'failed' | 'queued'; reason: string } | undefined {
  if (!canDispatch) return { status: 'cancelled', reason: '派单权限已撤销' }
  if (job.status !== 'running' || (job.until !== null && job.until > now && !job.revoked)) return
  if (job.attempts >= attempts) return { status: 'failed', reason: '三次领取后仍未能按时交付' }
  return { status: 'queued', reason: job.revoked ? '节点已撤销，等待接管' : '租约到期，等待接管' }
}

export interface DispatchUsage {
  tenant: string
  job: string
  units: number
  user: string
}
export type RecordCompletion = (usage: DispatchUsage) => unknown
export type AuthorizeDispatch = (user: string, tenant: string, permission: Permission) => unknown
export interface NodeInfo {
  id: string
  name: string
  seen: number | null
  revoked: number
}
export interface ActiveNode {
  id: string
  issuer: string
  name: string
}
export interface JobInfo {
  id: string
  name: string
  kind: 'seats' | 'summary'
  status: 'queued' | 'running' | 'done' | 'failed' | 'cancelled'
  created: number
  updated: number
  attempts: number
  node: string | null
  until: number | null
  reason: string | null
  output: string | null
}
export interface StoredJob extends JobInfo {
  sender: string
  signature: string
  lease: string | null
  deadline: number | null
  goal: string | null
  input: string | null
}
export interface UnfinishedJob
  extends Pick<StoredJob, 'id' | 'sender' | 'status' | 'until' | 'attempts'> {
  revoked: number | null
}
export interface ClaimedJob extends Pick<JobInfo, 'id' | 'name' | 'kind' | 'attempts'> {
  goal: string
  input: string
  until: number
}
export interface Submission extends Pick<JobInfo, 'id' | 'name' | 'kind'> {
  goal: string
  input: string
  tenant: string
  user: string
  requestId: string
  signature: string
  now: number
}
type Changes = number | bigint
export interface QueueRepository {
  write<T>(work: () => T): T
  terminate(
    status: 'failed' | 'cancelled',
    now: number,
    reason: string,
    tenant: string,
    job: string,
  ): Changes
  release(now: number, reason: string, tenant: string, job: string): Changes
  invalidate(tenant: string, node: string): Changes
  next(tenant: string): string | null
  lookup(tenant: string, id: string): StoredJob | undefined
  activeNodes(tenant: string): ActiveNode[]
  unfinished(tenant: string): UnfinishedJob[]
  nodes(tenant: string): NodeInfo[]
  jobs(tenant: string): JobInfo[]
  addNode(id: string, tenant: string, user: string, name: string, hash: string): NodeInfo
  retireLocal(tenant: string, job: string, machine: string): void
  prior(tenant: string, user: string, requestId: string): StoredJob | undefined
  usage(tenant: string, now: number): { pending: number; daily: number }
  submit(data: Submission): JobInfo
  node(hash: string): { id: string; tenant: string } | undefined
  touch(now: number, tenant: string, id: string): Changes
  busy(tenant: string, node: string): boolean
  claim(
    tenant: string,
    node: string,
    hash: string,
    until: number,
    deadline: number,
    now: number,
  ): ClaimedJob | undefined
  renew(tenant: string, id: string, now: number, until: number): void
  complete(tenant: string, id: string, text: string, now: number): void
}
