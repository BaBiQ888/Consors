import { callHarness } from '../../../infrastructure/transport/employees'
import type { Store } from '../../../../shared/application/dispatch'
import type { PendingSpeech } from '../../../../shared/domain/office/sessions'

type Speech = PendingSpeech & { company: string }

// Invoked by the workspace clock. There is no timer per employee, and no
// speech text, materials or authorization data in the durable retry list.
export class SpeechReceipts {
  private active?: AbortController
  private retry = new Map<string, number>()

  constructor(
    private store: Store,
    private send = callHarness,
  ) {}

  async check(now = Date.now()) {
    if (this.active) return
    const batch: Speech[] = []
    const seen = new Set<string>()
    for (const c of this.store.read().companies) {
      for (const { id, owner } of c.pendingSpeeches ?? []) {
        const key = c.id + '|' + owner
        if (seen.has(key)) continue
        seen.add(key)
        if (batch.length < 8 && now >= (this.retry.get(key) ?? 0))
          batch.push({ company: c.id, owner, id })
      }
    }
    for (const key of this.retry.keys()) if (!seen.has(key)) this.retry.delete(key)
    if (!batch.length || this.store.canWrite?.() === false) return
    const controller = (this.active = new AbortController())
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(10000)])
    const confirmed = new Set<string>()
    try {
      await Promise.all(
        batch.map(async ({ id, company, owner }) => {
          const key = company + '|' + owner
          try {
            const result = await this.send(
              company,
              { op: 'record', kind: 'reply', owner, id },
              signal,
            )
            if (result?.session?.owner !== owner) throw Error('会议发言回执与员工不一致。')
            if (controller.signal.aborted) return
            confirmed.add(company + '|' + id)
            this.retry.delete(key)
          } catch {
            if (controller.signal.aborted) return
            if (!this.retry.size)
              this.store.notify('员工后台未确认会议发言，已保留记录，稍后重试。')
            this.retry.set(key, Date.now() + 30000)
          }
        }),
      )
      if (controller.signal.aborted || !confirmed.size || this.store.canWrite?.() === false) return
      const current = this.store.read()
      const companies = current.companies.map((c) => {
        if (!c.pendingSpeeches?.length) return c
        const remaining = c.pendingSpeeches.filter((row) => !confirmed.has(c.id + '|' + row.id))
        if (remaining.length === c.pendingSpeeches.length) return c
        const copy = { ...c }
        if (remaining.length) copy.pendingSpeeches = remaining
        else delete copy.pendingSpeeches
        return copy
      })
      this.store.save({ ...current, companies }, true)
    } catch {
      if (!controller.signal.aborted) this.store.notify('未保存会议发言回执，请检查本地存档。')
    } finally {
      if (this.active === controller) this.active = undefined
    }
  }

  clear() {
    this.active?.abort()
    this.active = undefined
    this.retry.clear()
  }
}
