export class CloudError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.name = 'CloudError'
    this.status = status
  }
}
export function check(value: unknown, status = 400, message = '请检查同步请求。'): asserts value {
  if (!value) throw new CloudError(status, message)
}

export const object = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
export const short = (s: unknown, n: number): s is string =>
  typeof s === 'string' &&
  !!s.trim() &&
  s.length <= n &&
  s.isWellFormed() &&
  !/[\u0000-\u001f\u007f]/u.test(s)
export const MiB = 1024 * 1024

export const integer = (value: unknown): value is number => Number.isSafeInteger(value)
export type Clock = () => number
export interface SessionUser {
  id: string
  display: string
  verifier: string
  salt: string
}
export interface Connection {
  id: string
  device: string | null
  expires: number
  current: number | boolean
}
export interface SessionRepository {
  write<T>(work: () => T): T
  attempts(hash: string, now: number): { total: number; own: number }
  remember(hash: string, now: number): void
  user(key: string): SessionUser | undefined
  register(owner: string, key: string, display: string, salt: string, verifier: string): boolean
  issue(
    owner: string,
    hash: string,
    now: number,
    expires: number,
    handle: string,
    device: string | null,
  ): void
  owner(hash: string, now: number): string | undefined
  connections(owner: string, hash: string, now: number): Connection[]
  disconnect(owner: string, hash: string, handle: string, now: number): boolean
  logout(hash: string): void
  device(hash: string): string | null
}
