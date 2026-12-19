import { createHash } from 'node:crypto'
import type { EmployeeSession, SessionRepository } from '../domain/session.ts'
import type { SessionPort } from '../../runtime/kernel.ts'

export function spaceOf(key: string) {
  const pair: unknown = JSON.parse(key)
  if (!Array.isArray(pair) || pair.length !== 2 ||
      typeof pair[0] !== 'string' || typeof pair[1] !== 'string')
    throw Error('员工会话空间无效。')
  return createHash('sha256').update(pair[0] + '|' + pair[1]).digest('hex')
}

interface Owner {
  space: string
  owner: string
}
interface Lane extends Owner {
  signal?: AbortSignal
}
interface SessionInput extends Lane {
  kind: string
}
interface Limits {
  maxActive: number
  maxWaiting: number
  perOwner: number
}
interface WaitingTask extends Lane {
  key: string
  start(): Promise<void>
  reject(reason: unknown): void
  detach(): void
}

const keyOf = (space: string, owner: string) => space + '\0' + owner
const closedError = () => Error('员工会话服务已关闭。')

// A waiting task must not retain a chain of promises behind a stuck employee.
export class SessionService implements SessionPort<EmployeeSession> {
  readonly #active = new Map<string, Owner>()
  readonly #released = new Set<() => void>()
  readonly #queue: WaitingTask[] = []
  readonly #limits: Limits
  readonly #rows: SessionRepository
  #closed = false

  constructor(rows: SessionRepository, { maxActive = 8, maxWaiting = 256, perOwner = 32 }: Partial<Limits> = {}) {
    this.#rows = rows
    this.#limits = { maxActive, maxWaiting, perOwner }
  }

  #drain() {
    while (!this.#closed && this.#active.size < this.#limits.maxActive && this.#queue.length) {
      const index = this.#queue.findIndex((item) => !this.#active.has(item.key))
      if (index < 0) return
      const [item] = this.#queue.splice(index, 1)
      if (!item) return
      this.#active.set(item.key, { space: item.space, owner: item.owner })
      item.detach()
      void item.start()
    }
  }

  readonly withLane = <T>({ space, owner, signal }: Lane, work: () => T | PromiseLike<T>) =>
    new Promise<T>((resolve, reject) => {
      if (this.#closed) throw closedError()
      signal?.throwIfAborted()
      const key = keyOf(space, owner)
      if (this.#queue.length >= this.#limits.maxWaiting ||
          this.#queue.filter((item) => item.key === key).length >= this.#limits.perOwner)
        throw Object.assign(Error('员工等待队列已满，请稍后重试。'), { code: 'LANE_BUSY' })

      const abort = () => {
        const index = this.#queue.indexOf(item)
        if (index < 0) return
        this.#queue.splice(index, 1)
        item.detach()
        reject(signal?.reason)
      }
      const item: WaitingTask = {
        space, owner, key, signal, reject,
        detach: () => signal?.removeEventListener('abort', abort),
        start: async () => {
          try {
            signal?.throwIfAborted()
            resolve(await work())
          } catch (error) {
            reject(error)
          } finally {
            this.#active.delete(key)
            this.#drain()
            if (!this.#closed && !this.#active.has(key))
              for (const notify of this.#released) notify()
          }
        },
      }
      signal?.addEventListener('abort', abort, { once: true })
      this.#queue.push(item)
      this.#drain()
    })

  readonly run = <T>(input: SessionInput, work: (session: EmployeeSession) => T | PromiseLike<T>, guard?: () => void) => {
    const { space, owner, kind } = input
    return this.withLane(input, () => {
      guard?.()
      return work(this.#rows.advance(space, owner, kind))
    })
  }

  readonly record = (input: SessionInput & { id: string }) => {
    const { space, owner, kind, id } = input
    return this.withLane(input, () => this.#rows.advance(space, owner, kind, id))
  }

  readonly get = (space: string, owner: string) => this.#rows.get(space, owner)
  readonly occupied = () => [...this.#active.values()]
  readonly stats = () => ({ active: this.#active.size, waiting: this.#queue.length })
  readonly busy = (space: string, owner: string) =>
    this.#active.has(keyOf(space, owner)) || this.#queue.some((item) => item.key === keyOf(space, owner))

  readonly onRelease = (notify: () => void) => {
    this.#released.add(notify)
    return () => this.#released.delete(notify)
  }

  readonly close = () => {
    this.#closed = true
    this.#released.clear()
    for (const item of this.#queue.splice(0)) {
      item.detach()
      item.reject(closedError())
    }
  }
}

export function createSessions(rows: SessionRepository, limits?: Partial<Limits>) {
  return new SessionService(rows, limits)
}
