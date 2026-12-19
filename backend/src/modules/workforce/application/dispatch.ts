import type { PendingRow } from '../contracts.ts'
import type { Receipt } from '../domain/receipt.ts'
import type { Ledger, Sessions } from '../ports.ts'

interface Claim {
  space: string
  id: string
  owner?: string
  phased?: boolean
}
interface Phase extends Claim {
  owner: string
  row: PendingRow
  r: Receipt
}
type Active<T extends Claim> = Pick<T, 'space' | 'id' | 'owner' | 'phased'> & { controller: AbortController }
type ClaimNext<T extends Claim> = (active: Active<T>[]) => T | undefined
type Execute<T extends Claim> = (item: T, signal: AbortSignal) => Promise<void>
type Fatal = (error: unknown) => void

// Each dispatcher keeps queued payloads on disk. Only the currently claimed
// phases own controllers. The shared employee service bounds both pools together.
const capacity = 4
const key = (space: string, id: string) => space + ':' + id

export class DispatchPool<T extends Claim> {
  readonly #active = new Map<string, Active<T>>()
  #pending?: NodeJS.Immediate
  #closed = false

  constructor(
    private readonly claim: ClaimNext<T>,
    private readonly execute: Execute<T>,
    private readonly fatal: Fatal,
  ) {}

  readonly wake = () => {
    if (this.#pending || this.#closed || this.#active.size >= capacity) return
    this.#pending = setImmediate(this.#drain)
  }

  readonly #drain = () => {
    this.#pending = undefined
    try {
      while (!this.#closed && this.#active.size < capacity) {
        const item = this.claim([...this.#active.values()])
        if (!item) break
        const { space, id, owner } = item
        const index = key(space, id)
        const controller = new AbortController()
        this.#active.set(index, { space, id, owner, controller, phased: item.phased })
        void this.execute(item, controller.signal)
          .catch(this.fatal)
          .finally(() => {
            this.#active.delete(index)
            this.wake()
          })
      }
    } catch (error) {
      this.fatal(error)
    }
  }

  readonly cancel = (space: string, id: string) => {
    this.#active.get(key(space, id))?.controller.abort()
  }

  readonly close = () => {
    this.#closed = true
    clearImmediate(this.#pending)
    for (const item of this.#active.values()) item.controller.abort()
    this.#active.clear()
  }
}

export function openPool<T extends Claim>(claim: ClaimNext<T>, execute: Execute<T>, fatal: Fatal) {
  const { wake, cancel, close } = new DispatchPool(claim, execute, fatal)
  return { wake, cancel, close }
}

type ExecutePhase = (row: PendingRow, receipt: Receipt, owner: string, signal: AbortSignal) => Promise<void>
export function openDispatch(
  ledger: Pick<Ledger, 'next' | 'save'>,
  execute: ExecutePhase,
  fatal: Fatal,
  sessions?: Sessions,
) {
  let waitingForRelease = false
  function claim(active: Active<Phase>[]): Phase | undefined {
    // Work already owned by another entry point must stay on disk. It cannot
    // occupy one of the four slots before the employee can actually start.
    const occupied = sessions?.occupied?.() ?? []
    // Multi-person work owns its lead only during the lead's actual steps.
    // The session service tracks those steps, including a return to the lead.
    const reserved = active.filter((item) => !item.phased)
    const row = ledger.next(occupied.length ? [...reserved, ...occupied] : reserved)
    waitingForRelease = !row && occupied.length > 0
    if (!row) return
    const r: Receipt = JSON.parse(row.receipt)
    const owner = row.checkpoint ? r.designer : r.owner
    if (!owner) throw Error('原始授权缺少执行员工，请重新提交。')
    r.started ??= Date.now()
    r.status = row.checkpoint ? 'designing' : 'running'
    ledger.save(row.space, r)
    const phased = !!sessions?.occupied && (r.kind === 'mission' || r.kind === 'delegate')
    return { space: row.space, id: r.id, owner, row, r, phased }
  }
  const pool = openPool(claim, ({ row, r, owner }, signal) => execute(row, r, owner, signal), fatal)
  const detach = sessions?.onRelease?.(() => {
    if (waitingForRelease) pool.wake()
  })
  return {
    ...pool,
    close() {
      detach?.()
      pool.close()
    },
  }
}
