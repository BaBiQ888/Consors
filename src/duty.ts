import { settle, type Ref, type Store } from './dispatch'
import type { Checkpoint, Delivery, Ticket } from './execution'
import { type Save, type Company, storeKey } from './model'
import type { Usage } from './work'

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
  | { action: 'sync' }
  | { action: 'submit'; ticket: Ticket }
  | { action: 'limit'; target: string; calls: number; usd: number | null }
  | { action: 'resume' | 'stop'; id: string }
  | { action: 'bill'; id: string; usd: number }

const token = () =>
  typeof document === 'undefined'
    ? undefined
    : document.querySelector<HTMLMetaElement>('meta[name=consors-duty]')?.dataset.token
export const hosted = () => !!token()
function identity() {
  const key = 'consors:duty:v1'
  let id = localStorage.getItem(key)
  if (!id) {
    id = Array.from(crypto.getRandomValues(new Uint8Array(24)), (x) =>
      x.toString(16).padStart(2, '0'),
    ).join('')
    localStorage.setItem(key, id)
  }
  return id
}
function getDuty(c: Company): Duty {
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
export function activeRef(c: Company, ref: Ref) {
  if (
    ref.kind === 'delegate' ||
    ref.kind === 'agent' ||
    ref.kind === 'mission' ||
    ref.kind === 'private' ||
    ref.kind === 'audit'
  )
    return c.tasks.some((t) => t.state === 'doing' && t.id === ref.target && t.work?.attempt === ref.id)
  const p = c.projects?.find((p) => p.id === ref.target)
  return p && (p.attempt === ref.id || p.reply?.id === ref.id || p.review?.pending?.id === ref.id)
}
// Apply the receipt and the domain change in a single browser save. An
// acknowledgement is sent only after this save is readable from localStorage.
export function reconcile(
  c: Company,
  snapshot: Omit<Snapshot, 'jobs'> & { jobs: ResponseJob[] },
  ack: string[],
) {
  const duty = getDuty(c)
  duty.ack = duty.ack.filter((id) => !ack.includes(id))
  const notes: string[] = []
  const jobs: Receipt[] = []
  for (const { result, written, ...r } of snapshot.jobs) {
    const ref = duty.pending.find((x) => x.id === r.id)
    if (r.target) jobs.push(r)
    if (!ref || !['done', 'needsInput', 'failed', 'uncertain', 'cancelled'].includes(r.status)) continue
    if (r.target && (ref.kind !== r.kind || ref.target !== r.target)) continue
    if ((r.status === 'done' || r.status === 'needsInput') && !result) continue
    const task =
      ref.kind === 'private' && c.tasks.find((t) => t.id === ref.target && t.work?.attempt === r.id)
    if (task && task.work && task.state === 'doing' && result) {
      task.work.trace.push('读取资料', r.called ? '请求模型' : '整理要点', '生成文件')
    }
    const note = settle(c, ref, r.updated, result, r.message || '已停止本次执行', written)
    if (note) notes.push(note)
    duty.pending = duty.pending.filter((x) => x.id !== ref.id)
    if (result || written) duty.ack.push(r.id)
  }
  duty.ledger = { ...snapshot, jobs }
  return notes
}
export class DutyClient {
  private waiting = new Set<string>()
  private stopping = new Set<string>()
  private last = new Map<string, number>()
  private seq = 0
  private received = new Map<string, number>()
  constructor(
    private store: Store,
    private status: (error: string) => void,
  ) {}
  submit = (s: Save, ticket: Ticket) => {
    const c = s.companies.find((c) => c.id === ticket.scope.company)!
    const { id, kind, target } = ticket
    getDuty(c).pending.push({ id, kind, target, sent: Date.now() })
    try {
      identity()
      localStorage.setItem(storeKey, JSON.stringify(s))
    } catch {
      throw Error('浏览器无法保存执行记录，请先导出存档并释放空间。')
    }
    this.store.save(s)
    void this.request(c.id, { action: 'submit', ticket })
  }
  check = (force = false) => {
    for (const c of this.store.read().companies) {
      const pending = c.duty?.pending || []
      const cancelled = pending.find((ref) => !activeRef(c, ref))
      if (cancelled && !this.stopping.has(cancelled.id)) {
        this.stopping.add(cancelled.id)
        void this.request(c.id, { action: 'stop', id: cancelled.id }).finally(() =>
          this.stopping.delete(cancelled.id),
        )
        continue
      }
      if (this.waiting.has(c.id)) continue
      const running = pending.some(
        (x) => c.duty?.ledger?.jobs.find((r) => r.id === x.id)?.status !== 'budget',
      )
      const refresh = force || !this.last.has(c.id) || Date.now() - this.last.get(c.id)! >= 30000
      if (running || c.duty?.ack.length || (this.store.read().active === c.id && refresh))
        void this.request(c.id, { action: 'sync' })
    }
  }
  request = async (company: string, cmd: Command) => {
    const c = this.store.read().companies.find((c) => c.id === company)
    if (!c) return false
    const seq = ++this.seq
    const pending = c.duty?.pending.map((x) => x.id) || []
    const ack = c.duty?.ack || []
    this.waiting.add(company)
    try {
      const stored = JSON.parse(localStorage.getItem(storeKey) || 'null') as Save | null
      const durable = stored?.companies.find((x) => x.id === company)?.duty?.ack || []
      const confirmed = ack.filter((id) => durable.includes(id))
      const res = await fetch('/api/duty', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Consors': token()! },
        body: JSON.stringify({ ...cmd, company, client: identity(), pending, ack: confirmed }),
        credentials: 'omit',
        redirect: 'error',
        signal: AbortSignal.timeout(10000),
      })
      const snapshot = res.status === 413 ? { error: '资料过长，请精简后再提交。' } : await res.json()
      if (!res.ok) {
        if ([400, 413].includes(res.status) && cmd.action === 'submit') {
          const next = structuredClone(this.store.read())
          const team = next.companies.find((x) => x.id === company)!
          settle(team, cmd.ticket, Date.now(), undefined, snapshot.error)
          team.duty!.pending = team.duty!.pending.filter((x) => x.id !== cmd.ticket.id)
          this.store.save(next)
        }
        if ([400, 413].includes(res.status)) {
          this.store.notify(snapshot.error)
          return false
        }
        throw Error(res.status === 403 ? '请刷新页面，重新连接本机服务' : '本机服务异常，请检查服务窗口')
      }
      if (seq < (this.received.get(company) || 0)) return true
      this.received.set(company, seq)
      this.status('')
      const next = structuredClone(this.store.read())
      const team = next.companies.find((x) => x.id === company)!
      const before = JSON.stringify(team.duty)
      const notes = reconcile(team, snapshot, confirmed)
      if (before !== JSON.stringify(team.duty)) this.store.save(next)
      if (notes.length) this.store.notify(team.name + ' · ' + notes[0])
      if (cmd.action === 'limit') this.store.notify('已保存预算，等待中的任务需手动继续')
      if (cmd.action === 'submit' && this.store.read().active === company)
        this.store.notify(
          snapshot.jobs.find((j: Receipt) => j.id === cmd.ticket.id)?.status === 'budget'
            ? '额度不足，请在秘书简报中调整预算'
            : '本机已接单，可以关闭页面',
        )
      return true
    } catch (e) {
      this.status(
        e instanceof Error && /^请刷新|^本机服务/.test(e.message)
          ? e.message
          : '暂未连接本机服务，恢复后请刷新核对',
      )
      return false
    } finally {
      this.last.set(company, Date.now())
      this.waiting.delete(company)
    }
  }
}
