import { randomUUID } from 'node:crypto'
import { record } from '../../../shared/contracts/agent-runtime.ts'
import type { CommandService } from '../modules/runtime/commands.ts'

interface Focus { company: string; receipts: ReadonlySet<string> }
interface Change {
  source: 'duty' | 'harness'
  root: string
  state: string
  updated: number
  target?: string
}
interface Index {
  revision: string
  running: number
  changes: Change[]
}
const code = (v: unknown): v is string => typeof v === 'string' && /^[\w-]{1,64}$/.test(v)
const identifier = (item: Change) => item.source + '/' + item.root
const version = (item: Change) => [identifier(item), item.state, item.updated].join('/')
const blocked = new Set(['help', 'approval', 'budget', 'uncertain'])

// Read-only projections. The attention query excludes accepted deliveries and
// superseded work. The merged query also covers duty and running work.
export class DesktopActivity {
  private focus?: Focus
  private all?: Index
  private attention?: Index
  private pending = new Map<string, { token: string; item: Change }>()
  private notice: string | null = null
  private reading?: Promise<void>

  constructor(private readonly client: string, private readonly orders: CommandService) {}

  async baseline(focus: Focus) {
    if (this.focus?.company === focus.company) return
    // A commit can switch companies while the previous poll is still paging.
    // Finish that read before resetting the indices, so it cannot become the
    // new baseline or overwrite the new company's notification tokens.
    if (this.reading) await this.reading.catch(() => {})
    this.pending.clear()
    this.notice = null
    this.all = this.attention = undefined
    this.focus = undefined
    // A broken status index must not block opening or saving the workspace.
    await this.read(focus, { op: 'poll' }).catch(() => {})
  }

  private async scan(company: string, attention: boolean, previous?: Index) {
    const changes: Change[] = []
    let running = 0
    let cursor: string | undefined
    let revision: string | undefined
    // Never publish a partial page as the total, including on corrupt cursors.
    for (let page = 0; page < 512; page++) {
      const result = await this.orders.request({
        op: 'workStatus', company, client: this.client, limit: 20,
        ...(attention ? { attention: true } : {}),
        ...(cursor ? { cursor } : { ifRevision: previous?.revision }),
      })
      if (!record(result) || result.version !== 1 || typeof result.revision !== 'string' ||
          (revision && revision !== result.revision)) throw Error()
      if (!cursor && previous && result.unchanged === true && previous.revision === result.revision)
        return previous
      revision = result.revision
      if (!Array.isArray(result.items) || result.items.length > 20) throw Error()
      for (const row of result.items) {
        if (!record(row) || !code(row.root) || !code(row.state) || typeof row.updated !== 'number' ||
            !Number.isSafeInteger(row.updated) || (row.source !== 'harness' && row.source !== 'duty')) throw Error()
        if (row.state === 'running' || row.state === 'queued') running++
        if (attention || blocked.has(row.state) ||
            (row.source === 'duty' && (row.state === 'done' || row.state === 'failed'))) {
          changes.push({ source: row.source, root: row.root, state: row.state, updated: row.updated,
            ...(row.source === 'duty' && code(row.target) ? { target: row.target } : {}) })
        }
      }
      if (result.more === false && result.nextCursor === null) return { running, revision, changes }
      if (!result.more || typeof result.nextCursor !== 'string' || !result.nextCursor ||
          result.nextCursor === cursor || !result.items.length) throw Error()
      cursor = result.nextCursor
    }
    throw Error()
  }

  private async refresh(focus: Focus) {
    const { company, receipts } = focus
    if (company !== this.focus?.company) {
      this.pending.clear()
      this.notice = null
      this.all = this.attention = undefined
    }
    const all = await this.scan(company, false, this.all)
    const attention = await this.scan(company, true, this.attention)
    // Recheck after paging. A changing source will be retried at the next tick.
    if ((all !== this.all || attention !== this.attention) &&
        await this.scan(company, false, all) !== all) throw Error()
    if (all === this.all && attention === this.attention && this.focus?.receipts.size === receipts.size &&
        [...receipts].every(id => this.focus?.receipts.has(id))) return
    const current = new Map<string, { token: string; item: Change }>()
    let newest: string | null = null
    const relevant = all.changes.filter(row => row.source === 'duty' &&
      (blocked.has(row.state) || receipts.has(row.root)))
    for (const item of [...attention.changes, ...relevant].sort((a, b) => b.updated - a.updated)) {
      const id = identifier(item)
      if (current.has(id)) continue
      const old = this.pending.get(id)
      const same = old && version(old.item) === version(item)
      const token = same ? old.token : randomUUID()
      if (!same && this.all && !newest) newest = token
      current.set(id, { token, item })
    }
    this.focus = { company, receipts: new Set(receipts) }
    this.pending = current
    this.all = all
    this.attention = attention
    this.notice = newest ?? ([...current.values()].some(row => row.token === this.notice) ? this.notice : null)
  }

  async read(focus: Focus, input: unknown) {
    if (!record(input) || (input.op !== 'poll' && input.op !== 'resolve')) throw Error()
    if (!this.reading) this.reading = this.refresh(focus).finally(() => { this.reading = undefined })
    await this.reading
    if (focus.company !== this.focus?.company || !this.all) throw Error()
    if (input.op === 'poll') return {
      count: this.pending.size, running: this.all.running, notice: this.notice,
    }
    const entries = [...this.pending.values()]
    const selected = input.token === 'latest' ? entries[0] : entries.find(row => row.token === input.token)
    if (!selected || input.company !== this.focus.company) return { source: 'expired' }
    const { source, root, target, state } = selected.item
    return { source, root, target, state }
  }
}
