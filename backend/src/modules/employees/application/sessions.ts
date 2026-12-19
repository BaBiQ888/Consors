import { createHash } from 'node:crypto'
import { sessionLimits, SessionQueue, type SessionLimits } from './session-queue.ts'
import type { EmployeeSession, SessionRepository } from '../domain/session.ts'
import type { SessionPort } from '../../runtime/kernel.ts'

export { sessionLimits, type SessionLimits }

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
const keyOf = (space: string, owner: string) => space + '\0' + owner
const closedError = () => Error('员工会话服务已关闭。')

// A waiting task must not retain a chain of promises behind a stuck employee.
export class SessionService implements SessionPort<EmployeeSession> {
  readonly #active = new Map<string, Owner>()
  readonly #released = new Set<() => void>()
  readonly #queue: SessionQueue
  #draining = false
  readonly #limits: SessionLimits
  readonly #rows: SessionRepository
  #closed = false

  constructor(rows: SessionRepository, limits?: Partial<SessionLimits>) {
    this.#rows = rows
    this.#limits = sessionLimits(limits)
    this.#queue = new SessionQueue(this.#limits)
  }

  #drain() {
    // A callback may synchronously fail or enqueue another employee.
    if (this.#draining) return
    this.#draining = true
    try {
      while (!this.#closed && this.#active.size < this.#limits.maxActive) {
        const item = this.#queue.take()
        if (!item) break
        this.#active.set(item.key, { space: item.space, owner: item.owner })
        void item.start()
      }
    } finally {
      this.#draining = false
      this.#queue.schedule()
    }
  }

  readonly withLane = <T>({ space, owner, signal }: Lane, work: () => T | PromiseLike<T>) =>
    new Promise<T>((resolve, reject) => {
      if (this.#closed) throw closedError()
      signal?.throwIfAborted()
      const key = keyOf(space, owner)
      this.#queue.enqueue({
        space, owner, key, signal, reject,
        start: async () => {
          try {
            signal?.throwIfAborted()
            resolve(await work())
          } catch (error) {
            reject(error)
          } finally {
            this.#active.delete(key)
            this.#queue.release(space, key)
            this.#drain()
            if (!this.#closed && !this.#active.has(key))
              for (const notify of this.#released) notify()
          }
        },
      }, this.#active.has(key), this.#active.size < this.#limits.maxActive)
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
  readonly stats = () => ({ active: this.#active.size, waiting: this.#queue.size })
  readonly diagnostics = () => ({ ...this.stats(), ...this.#queue.diagnostics() })
  readonly busy = (space: string, owner: string) =>
    this.#active.has(keyOf(space, owner)) || this.#queue.has(keyOf(space, owner))

  readonly onRelease = (notify: () => void) => {
    if (this.#closed) return () => false
    this.#released.add(notify)
    return () => this.#released.delete(notify)
  }

  readonly close = () => {
    this.#closed = true
    this.#released.clear()
    this.#queue.close(closedError())
  }
}

export function createSessions(rows: SessionRepository, limits?: Partial<SessionLimits>) {
  return new SessionService(rows, limits)
}
