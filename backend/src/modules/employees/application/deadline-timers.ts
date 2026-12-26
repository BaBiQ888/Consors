// One timer per space, re-armed only when the earliest deadline moves. The
// timer keeps no snapshot or evidence: it only signals the scheduler, which
// re-reads the current version, permissions and deadline before acting.
export class DeadlineTimers {
  readonly #timers = new Map<string, { next: number; timer: NodeJS.Timeout }>()
  readonly #kick: (key: string) => void
  readonly #delay: (next: number, now: number) => number
  #closed = false

  constructor(kick: (key: string) => void, delay: (next: number, now: number) => number) {
    this.#kick = kick
    this.#delay = delay
  }

  get closed() {
    return this.#closed
  }

  arm(key: string, next: number, now: number) {
    if (this.#closed) return
    const previous = this.#timers.get(key)
    if (previous?.next === next) return
    if (previous) {
      clearTimeout(previous.timer)
      this.#timers.delete(key)
    }
    if (!Number.isFinite(next)) return
    const timer = setTimeout(() => {
      // A replaced timer may already be queued. Only the current one may kick.
      if (this.#timers.get(key)?.timer !== timer) return
      this.#timers.delete(key)
      this.#kick(key)
    }, this.#delay(next, now)).unref()
    this.#timers.set(key, { next, timer })
  }

  close() {
    this.#closed = true
    for (const { timer } of this.#timers.values()) clearTimeout(timer)
    this.#timers.clear()
  }
}
