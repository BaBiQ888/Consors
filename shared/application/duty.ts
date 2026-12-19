import type { TeamTicket, TeamStatus, TeamDelivery } from '../domain/platform/backgroundTeams'
import { saveRun } from '../domain/collaboration/teamwork'
import { attachRoutine } from '../domain/projects/procedures'
import { receiveCycle, type Cycle, type Schedule, type ScheduleCommand } from '../domain/employees/operations'
import { settle } from './dispatch'
import { currentOwner } from '../contracts/runtime/references'
export { activeRef } from '../contracts/runtime/references'
import type { Checkpoint, Delivery, Ticket, Ref } from '../contracts/runtime/contracts'
import type { Company } from '../domain/office/model'
import type { Usage } from '../domain/platform/work'

export const phases = {
  budget: '等待额度',
  queued: '已排队',
  running: '执行中',
  calling: '模型响应中',
  designing: '封面排版中',
  done: '已交付',
  needsInput: '待补资料',
  failed: '未完成',
  uncertain: '待核对',
  cancelled: '已停止',
}
export const kinds = {
  agent: '自主处理',
  mission: '目标派工',
  delegate: '主管托管',
  private: '私聊交付',
  audit: '资料核查',
  reply: '会议发言',
  article: '正文与封面',
  cover: '重做封面',
  revision: '批注返工',
}
export type Receipt = Ref & {
  cycle?: Cycle
  teamRun?: string
  owner: string
  team?: string[]
  designer?: string
  name: string
  engine: 'extract' | 'model'
  status: keyof typeof phases
  created: number
  updated: number
  started?: number
  message?: string
  reserved?: boolean
  called?: number
  usage?: Usage
  reserveUSD?: number | null
  estimate?: number | null
  actual?: number
}
type ResponseJob = Receipt & { result?: Delivery; written?: Checkpoint }
export type Limit = { calls: number; usd: number | null }
type Snapshot = {
  teams?: TeamStatus[]
  schedules?: Schedule[]
  limits: Record<string, Limit>
  totals: { used: number; held: number; amount: number; unknown: number }
  prices: [number, number] | null
  jobs: Receipt[]
}
export type Duty = {
  pending: (Ref & { sent: number })[]
  ack: string[]
  ledger?: Snapshot
  seen?: number
}
export type Command =
  | ScheduleCommand
  | { action: 'sync' }
  | { action: 'team'; operation: 'create'; ticket: TeamTicket }
  | { action: 'team'; operation: 'resume' | 'stop'; id: string; confirmation?: string }
  | { action: 'submit'; ticket: Ticket }
  | { action: 'limit'; target: string; calls: number; usd: number | null }
  | { action: 'resume' | 'stop'; id: string }
  | { action: 'bill'; id: string; usd: number }

export function getDuty(c: Company): Duty {
  return (c.duty ??= { pending: [], ack: [] })
}
export function remaining(c: Company, target?: string) {
  const ledger = c.duty?.ledger
  if (!ledger) return 0
  const { limits, totals, jobs } = ledger
  const company = limits[''].calls - totals.used - totals.held
  const available =
    target && limits[target]
      ? Math.min(
          company,
          limits[target].calls -
            jobs.filter((r) => r.target === target && (r.reserved || r.called)).length,
        )
      : company
  return Math.max(0, available)
}
export function runStatus(c: Company, id?: string) {
  if (!id || !c.duty?.pending.some((ref) => ref.id === id)) return
  const job = c.duty.ledger?.jobs.find((r) => r.id === id)
  if (!job) return { label: '确认接单中', text: '请保持页面打开，等待本机服务确认。' }
  return {
    label: phases[job.status],
    text:
      job.status === 'budget'
        ? '尚未调用模型，请在秘书简报中调整额度并确认继续。'
        : '本机已接单。可以关闭页面，请保持电脑唤醒和服务运行。',
  }
}
// Apply the receipt and the domain change in a single browser save. An
// acknowledgement is sent only after this save is readable from localStorage.
export function reconcile(
  c: Company,
  snapshot: Omit<Snapshot, 'jobs'> & { jobs: ResponseJob[]; teamDeliveries?: TeamDelivery[] },
  ack: string[],
) {
  const duty = getDuty(c)
  duty.ack = duty.ack.filter((id) => !ack.includes(id))
  const notes: string[] = []
  const jobs: Receipt[] = []
  for (const { result, written, ...r } of snapshot.jobs) {
    const ref = duty.pending.find((x) => x.id === r.id)
    if (r.target) jobs.push(r)
    if (r.cycle) {
      const note = receiveCycle(c, r, result)
      if (note) notes.push(note)
      if (result && !duty.ack.includes(r.id) && c.tasks.some((t) => t.id === r.target))
        duty.ack.push(r.id)
      continue
    }
    if (!ref || !['done', 'needsInput', 'failed', 'uncertain', 'cancelled'].includes(r.status))
      continue
    // A stop that overtook submit is stored as an id-only cancellation.
    // No other receipt can omit its kind, target or employee.
    const tombstone = !r.target && !r.kind && r.status === 'cancelled' && !result && !written
    const owner = currentOwner(c, ref)
    if (
      !tombstone &&
      (ref.kind !== r.kind || ref.target !== r.target || (owner !== undefined && owner !== r.owner))
    )
      continue
    if (
      owner &&
      ref.kind === 'article' &&
      r.designer !== c.projects?.find((p) => p.id === ref.target)?.members.designer.id
    )
      continue
    const completed = r.status === 'done' || r.status === 'needsInput'
    if (
      completed &&
      (!result?.output || Boolean(result.output.need) !== (r.status === 'needsInput'))
    )
      continue
    const delivery = completed ? result : undefined
    const checkpoint =
      ref.kind === 'article' && (completed || r.status === 'failed') ? written : undefined
    const task =
      ref.kind === 'private' && c.tasks.find((t) => t.id === ref.target && t.work?.attempt === r.id)
    if (task && task.work && task.state === 'doing' && owner && delivery) {
      task.work.trace.push('读取资料', r.called ? '请求模型' : '整理要点', '生成文件')
    }
    const note = settle(c, ref, r.updated, delivery, r.message || '已停止本次执行', checkpoint)
    if (note) notes.push(note)
    duty.pending = duty.pending.filter((x) => x.id !== ref.id)
    if (result || written) duty.ack.push(r.id)
  }
  const { teamDeliveries, ...ledger } = snapshot
  for (const result of teamDeliveries || []) {
    const id = result.run.id
    if (result.company !== c.id || duty.ack.includes(id)) continue
    if (!c.m13?.runs.some((r) => r.id === id) && !c.tasks.some((t) => t.id === id)) {
      saveRun(c, result)
      if (result.task && result.routine) attachRoutine(c, result.routine, id, true)
      notes.push(result.task ? '团队协作已交付，等待验收。' : '团队协作 · ' + result.run.message)
    }
    duty.ack.push(id)
  }
  duty.ledger = { ...ledger, jobs }
  return notes
}
