import { createHash } from 'node:crypto'

export const maxTextBytes = 8192
export const maxObjectBytes = 256 * 1024
export const digest = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')

const messages = {
  invalid: '请核对临时资源的参数。',
  capacity: '临时资源已达容量上限。',
  conflict: '该唤醒编号已绑定其他版本。',
  closed: '临时资源服务已关闭。',
  unavailable: '临时资源服务暂时不可用。',
}

export class ResourceError extends Error {
  constructor(readonly code: keyof typeof messages) {
    super(messages[code])
  }
}

export function check(ok: unknown, code: keyof typeof messages = 'invalid'): asserts ok {
  if (!ok) throw new ResourceError(code)
}

export function label(value: unknown) {
  check(
    typeof value === 'string' &&
      value.length <= 128 &&
      value.trim() &&
      value.isWellFormed() &&
      !/[\x00-\x1f\x7f]/.test(value),
  )
  return value
}

export function duration(value: unknown, max = 86400000) {
  check(typeof value === 'number' && Number.isSafeInteger(value) && value > 0 && value <= max)
  return value
}

// A vector only has meaning within one embedding model and dimension.
export function normalized(values: unknown) {
  check(Array.isArray(values) && values.length > 0 && values.length <= 4096)
  const vector: unknown[] = Array.from(values)
  check(vector.every((x): x is number => typeof x === 'number' && Number.isFinite(x)))
  const norm = Math.hypot(...vector)
  check(Number.isFinite(norm) && norm > 0)
  return vector.map((x) => x / norm)
}

export type Clock = () => number
export interface Scope { space: string; owner: string }
export interface Key { id: string; signal?: AbortSignal }
export interface Entry extends Key { ttlMs: number }
export interface Revision extends Key { revision: string }
export interface Vector { model: string; vector: number[] }
export interface Search extends Vector { allowed: string[]; limit: number; signal?: AbortSignal }
export interface Lease extends Revision { token: string; until: number }
export type Status = 'queued' | 'leased' | 'done' | 'cancelled' | 'expired'

export interface Requests {
  cache: { get: Key; put: Entry & {value: string}; remove: Key }
  objects: { get: Key; put: Entry & {bytes: Uint8Array}; remove: Key }
  vectors: { search: Search; put: Entry & Vector; remove: Key }
  queue: {
    offer: Entry & Revision
    claim: {leaseMs: number; signal?: AbortSignal}
    complete: Key & {token: string}
    cancel: Revision
  }
}
export type ResourceName = keyof Requests
export type Adapter<N extends ResourceName> = {
  [K in keyof Requests[N]]: (scope: Scope, data: Requests[N][K]) => unknown
} & {close(): void}
export type Adapters = { [N in ResourceName]: Adapter<N> }
