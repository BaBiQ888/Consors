import { syncDuty } from '../../../infrastructure/transport/employees'
import { identity } from '../../../infrastructure/transport/client'
import { settle, type Store } from '../../../../shared/application/dispatch'
import type { Ticket } from '../../../../shared/application/execution'
import { type Company, type Save, storeKey } from '../../../../shared/domain/office/model'
import {
  reconcile,
  activeRef,
  getDuty,
  type Command,
  type Duty,
  type Receipt,
} from '../../../../shared/application/duty'
export * from '../../../../shared/application/duty'
export { identity }
export { hasLocalService as hosted } from '../../../infrastructure/transport/http'
type Ledger = NonNullable<Duty['ledger']>
type Batch = Parameters<typeof reconcile>[1]

// An actual charge, including zero, settles only the cost of this call.
export function uncertainCallCost(receipt: Receipt) {
  if (receipt.status !== 'uncertain' || receipt.called == null) return
  const checked = receipt.actual != null
  return { checked, label: checked ? '费用已核对，执行结果未知' : '费用待核对' }
}

// Only this company receives the delivery. Its old ledger is read-only until
// reconcile replaces it, so neither it nor any sibling company needs copying.
function draftCompany(source: Save, company: string) {
  const index = source.companies.findIndex((c) => c.id === company)
  if (index < 0) return
  const original = source.companies[index]
  const { duty } = original
  const team: Company = structuredClone({
    ...original,
    duty: duty && { ...duty, ledger: undefined },
  })
  if (team.duty && duty?.ledger) team.duty.ledger = duty.ledger
  const next = { ...source, companies: [...source.companies] }
  next.companies[index] = team
  return { next, team }
}

// The server sends every pending delivery, every uncollected cycle and all
// receipts tied at any changed timestamp. Merge sorted groups in one pass.
function mergeJobs(original: Receipt[], changes: Receipt[], replaced: Set<string>) {
  if (!replaced.size) return original
  const jobs: Receipt[] = []
  let at = 0
  for (const old of original) {
    if (replaced.has(old.id)) continue
    while (at < changes.length && changes[at].updated >= old.updated) jobs.push(changes[at++])
    jobs.push(old)
  }
  while (at < changes.length) jobs.push(changes[at++])
  return jobs
}

function reconcileDelta(team: Company, snapshot: Batch, previous: Ledger) {
  const replaced = new Set(snapshot.jobs.map((r) => r.id))
  // Failed schedules can create a visible task without a result. Preserve this
  // behavior even for old receipts after e.g. an employee was reinstated.
  const failed = previous.jobs.filter(
    (r) => r.cycle && r.status === 'failed' && !replaced.has(r.id),
  )
  if (failed.length)
    snapshot.jobs = snapshot.jobs.concat(failed).sort((a, b) => b.updated - a.updated)
  const notes = reconcile(team, snapshot, [])
  const ledger = team.duty!.ledger!
  // Replayed failures keep their original position among same-timestamp rows.
  const changes = failed.length ? ledger.jobs.filter((r) => replaced.has(r.id)) : ledger.jobs
  ledger.jobs = mergeJobs(previous.jobs, changes, replaced)
  return notes
}

export class DutyClient {
  private waiting = new Set<string>()
  private stopping = new Set<string>()
  private last = new Map<string, number>()
  private versions = new WeakMap<Ledger, string>()
  private activity = new WeakMap<Ledger, { running: boolean; blocked: Set<string> }>()
  private seq = 0
  private received = new Map<string, number>()
  constructor(
    private store: Store,
    private status: (error: string) => void,
  ) {}
  submit = (s: Save, ticket: Ticket) => {
    if (!this.writable()) throw Error('当前标签页无法安全写入，请检查本地存档。')
    const c = s.companies.find((c) => c.id === ticket.scope.company)!
    const { id, kind, target } = ticket
    getDuty(c).pending.push({ id, kind, target, sent: Date.now() })
    try {
      identity()
      this.store.save(s, true)
    } catch {
      throw Error('浏览器无法保存执行记录，请先导出存档并释放空间。')
    }
    void this.request(c.id, { action: 'submit', ticket })
  }
  private writable() {
    if (this.store.canWrite?.() !== false) return true
    this.status('当前标签页无法安全写入，请检查本地存档。')
    return false
  }
  // The application replaces the ledger atomically on reconciliation. Reuse
  // its activity flags on the one-second timer until the snapshot changes.
  private running(duty?: Duty) {
    if (!duty?.ledger) return !!duty?.pending.length
    const ledger = duty.ledger
    let state = this.activity.get(ledger)
    if (!state) {
      state = { running: !!ledger.teams?.some((t) => t.status === 'running'), blocked: new Set() }
      for (const job of ledger.jobs) {
        if (job.cycle && (job.status === 'queued' || job.status === 'running')) state.running = true
        if (job.status === 'budget') state.blocked.add(job.id)
      }
      this.activity.set(ledger, state)
    }
    return state.running || duty.pending.some((x) => !state.blocked.has(x.id))
  }
  check = (force = false) => {
    if (!this.writable()) return false
    const { companies, active } = this.store.read()
    const current = new Set(companies.map((c) => c.id))
    for (const id of this.last.keys()) {
      if (current.has(id) || this.waiting.has(id)) continue
      this.last.delete(id)
      this.received.delete(id)
    }
    for (const c of companies) {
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
      const refresh = force || !this.last.has(c.id) || Date.now() - this.last.get(c.id)! >= 30000
      if (this.running(c.duty) || c.duty?.ack.length || (active === c.id && refresh))
        void this.request(c.id, { action: 'sync' })
    }
  }
  request = async (company: string, cmd: Command) => {
    if (!this.writable()) return false
    const c = this.store.read().companies.find((c) => c.id === company)
    if (!c) return false
    const seq = ++this.seq
    const pending = c.duty?.pending.map((x) => x.id) || []
    const ack = c.duty?.ack || []
    this.waiting.add(company)
    try {
      let confirmed: string[] = []
      if (ack.length) {
        const stored = JSON.parse(localStorage.getItem(storeKey) || 'null') as Save | null
        const durable = new Set(stored?.companies.find((x) => x.id === company)?.duty?.ack)
        confirmed = ack.filter((id) => durable.has(id))
      }
      const base = !ack.length ? c.duty?.ledger : undefined
      const since = base && this.versions.get(base)
      let reply = await syncDuty(company, cmd, pending, confirmed, since ?? '')
      if (base && reply.accepted && ('unchanged' in reply || reply.deltaFrom)) {
        if (seq < (this.received.get(company) || 0)) return true
        const current = this.store.read().companies.find((x) => x.id === company)
        if (!current || !this.writable()) return false
        const ids = current.duty?.pending.map((x) => x.id) ?? []
        if (
          current.duty?.ledger !== base ||
          current.duty?.ack.length ||
          ids.length !== pending.length ||
          ids.some((id, i) => id !== pending[i])
        ) {
          // Never replay a write or apply a patch to a restored/edited save.
          reply = await syncDuty(company, { action: 'sync' }, ids, [], '')
          // The original command was already accepted. A failed follow-up
          // read is not a rejected submission and must not drop its pending id.
          if (!reply.accepted) {
            this.status(reply.message)
            return false
          }
        }
      }
      if (!reply.accepted) {
        if (cmd.action === 'submit') {
          const draft = draftCompany(this.store.read(), company)
          if (!draft?.team.duty) return false
          const { team, next } = draft
          settle(team, cmd.ticket, Date.now(), undefined, reply.message)
          team.duty!.pending = team.duty!.pending.filter((x) => x.id !== cmd.ticket.id)
          this.store.save(next)
        }
        this.store.notify(reply.message)
        return false
      }
      if (!this.writable()) return false
      if (seq < (this.received.get(company) || 0)) return true
      this.received.set(company, seq)
      this.status('')
      if ('unchanged' in reply) return true
      const snapshot = reply.snapshot
      const draft = draftCompany(this.store.read(), company)
      if (!draft) return false
      const { next, team } = draft
      const patch = reply.deltaFrom && base
      const before = patch ? undefined : JSON.stringify(team.duty)
      const notes = patch
        ? reconcileDelta(team, snapshot, patch)
        : reconcile(team, snapshot, confirmed)
      const changed = patch
        ? reply.version !== since ||
          notes.length > 0 ||
          !!team.duty?.ack.length ||
          team.duty?.pending.length !== pending.length
        : before !== JSON.stringify(team.duty)
      if (changed) {
        const saved: unknown = this.store.save(next)
        if (saved === false) return false
      }
      // Keep the version tied to the exact reconciled snapshot. A failed write,
      // another workspace or a restored save must fetch a fresh snapshot.
      const ledger = changed
        ? team.duty?.ledger
        : this.store.read().companies.find((x) => x.id === company)?.duty?.ledger
      if (ledger && reply.version) this.versions.set(ledger, reply.version)
      if (notes.length) this.store.notify(team.name + ' · ' + notes[0])
      if (cmd.action === 'limit') this.store.notify('已保存预算，等待中的任务需手动继续')
      if (cmd.action === 'submit' && this.store.read().active === company)
        this.store.notify(
          team.duty?.ledger?.jobs.find((j: Receipt) => j.id === cmd.ticket.id)?.status === 'budget'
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
