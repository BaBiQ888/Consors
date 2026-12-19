import { performance } from 'node:perf_hooks'

export interface SessionLimits {
  maxActive: number
  maxWaiting: number
  perOwner: number
  perSpace: number
  waitMs: number
}

export function sessionLimits({
  maxActive = 8, maxWaiting = 256, perOwner = 32, perSpace = 128, waitMs = 120000,
}: Partial<SessionLimits> = {}): SessionLimits {
  const bounded = (n: number, max: number) => Number.isSafeInteger(n) && n >= 1 && n <= max
  if (!bounded(maxActive, 64) || !bounded(maxWaiting, 4096) || !bounded(perOwner, 512) ||
      !bounded(perSpace, 4096) || !bounded(waitMs, 3600000))
    throw Error('会话队列限额必须是范围内的正整数。')
  return { maxActive, maxWaiting, perOwner, perSpace, waitMs }
}

interface Turn {
  key: string
  owner: string
  space: string
  signal?: AbortSignal
  start(): Promise<void>
  reject(reason: unknown): void
}
interface Waiting extends Turn {
  deadline: number
  abort(): void
}

// The ready ring contains only idle employees. A large backlog for one busy
// employee does not require scanning or retaining a chain of promises.
export class SessionQueue {
  readonly #ready = new Map<string, Set<string>>()
  readonly #owners = new Map<string, Set<Waiting>>()
  readonly #spaces = new Map<string, number>()
  readonly #waiting = new Set<Waiting>()
  #alarm?: { at: number; timer: NodeJS.Timeout }
  #blocked = 0
  #expired = 0
  #cancelled = 0

  constructor(private readonly limits: SessionLimits) {}

  get size() { return this.#waiting.size }
  has(key: string) { return this.#owners.has(key) }
  diagnostics() {
    return {
      spaces: this.#spaces.size, blocked: this.#blocked,
      expired: this.#expired, cancelled: this.#cancelled,
    }
  }

  // The caller releases this key only once its active work actually settles.
  release(space: string, key: string) {
    if (!this.#owners.has(key)) return
    let ready = this.#ready.get(space)
    if (!ready) this.#ready.set(space, ready = new Set())
    ready.add(key)
  }

  enqueue(turn: Turn, occupied: boolean, capacity: boolean) {
    this.#expire()
    const { space, key, signal } = turn
    const local = this.#spaces.get(space) ?? 0
    let lane = this.#owners.get(key)
    // A free employee that can start immediately needs no waiting capacity.
    if ((occupied || !capacity || this.#ready.size) &&
        (this.size >= this.limits.maxWaiting || local >= this.limits.perSpace ||
         (lane?.size ?? 0) >= this.limits.perOwner)) {
      this.#blocked++
      throw Object.assign(Error('员工等待队列已满，请稍后重试。'), { code: 'LANE_BUSY' })
    }
    const item: Waiting = {
      ...turn,
      deadline: performance.now() + this.limits.waitMs,
      abort: () => {
        if (!this.#waiting.has(item)) return
        this.#drop(item)
        this.#cancelled++
        this.schedule()
        item.reject(signal?.reason)
      },
    }
    if (!lane) this.#owners.set(key, lane = new Set())
    lane.add(item)
    this.#spaces.set(space, local + 1)
    this.#waiting.add(item)
    signal?.addEventListener('abort', item.abort, { once: true })
    if (!occupied) this.release(space, key)
  }

  take(): Turn | undefined {
    // Also check at dispatch: a delayed timer cannot revive an expired lease.
    this.#expire()
    const first = this.#ready.entries().next().value
    if (!first) return
    const [space, owners] = first
    const key = owners.values().next().value
    const item = key === undefined ? undefined : this.#owners.get(key)?.values().next().value
    if (!item) throw Error('会话队列索引不一致。')
    this.#ready.delete(space)
    owners.delete(item.key)
    if (owners.size) this.#ready.set(space, owners)
    this.#drop(item)
    return item
  }

  #drop(item: Waiting) {
    const { space, key } = item
    this.#waiting.delete(item)
    item.signal?.removeEventListener('abort', item.abort)
    const lane = this.#owners.get(key)
    lane?.delete(item)
    if (!lane?.size) {
      this.#owners.delete(key)
      const ready = this.#ready.get(space)
      ready?.delete(key)
      if (!ready?.size) this.#ready.delete(space)
    }
    const local = this.#spaces.get(space) ?? 0
    if (local > 1) this.#spaces.set(space, local - 1)
    else this.#spaces.delete(space)
  }

  #expire() {
    // One fixed duration and a monotonic clock keep insertion order identical
    // to expiration order, independent of scheduling order.
    const now = performance.now()
    for (const item of this.#waiting) {
      if (item.deadline > now) break
      this.#drop(item)
      this.#expired++
      item.reject(Object.assign(Error('员工排队已超时，请稍后重试。'), { code: 'LANE_BUSY', expired: true }))
    }
  }

  schedule() {
    const at = this.#waiting.values().next().value?.deadline
    if (at === this.#alarm?.at) return
    clearTimeout(this.#alarm?.timer)
    this.#alarm = undefined
    if (at === undefined) return
    const timer = setTimeout(() => {
      this.#alarm = undefined
      this.#expire()
      this.schedule()
    }, Math.max(1, Math.ceil(at - performance.now()))).unref()
    this.#alarm = { at, timer }
  }

  close(reason: Error) {
    clearTimeout(this.#alarm?.timer)
    this.#alarm = undefined
    for (const item of this.#waiting) {
      this.#drop(item)
      item.reject(reason)
    }
  }
}
