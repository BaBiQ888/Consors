import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { record } from '../../../shared/contracts/agent-runtime.ts'
import { code } from '../modules/employees/domain/validation.ts'
import { exact } from '../modules/employees/domain/schema.ts'
import { openWorkAction, openWorkSettings, type OpenWorkBinding, type OpenWorkPort } from './open-work.ts'

const allowed = new Set(['submit', 'status', 'evidence', 'cancel', 'accept', 'audit'])
type Entry = { at: number; work?: string; op: string; outcome: 'accepted' | 'denied' | 'failed' }
export interface ApplicationGrant extends OpenWorkBinding {
  operations: readonly string[]
  recent: Entry[]
}

function reject(code: 'FORBIDDEN' | 'INVALID_REQUEST'): never {
  throw Object.assign(Error(code), { code })
}

// Reload the whole bounded set atomically. Keep per-app observation across a
// credential rotation, never across a change of tenant or employee.
export class OpenApplications {
  readonly #auditKey = randomBytes(32)
  #grants: ApplicationGrant[] = []
  constructor(private readonly model: string, private readonly legacy?: OpenWorkBinding) {}

  replace(raw: string) {
    try {
      if (Buffer.byteLength(raw) > 128 * 1024) throw Error()
      const rows: unknown = JSON.parse(raw)
      if (!Array.isArray(rows) || rows.length > 16) throw Error()
      const next: ApplicationGrant[] = []
      for (const row of rows) {
        if (!exact(row, ['app', 'client', 'company', 'employee', 'token', 'operations'])) throw Error()
        const { operations, ...data } = row
        if (!Array.isArray(operations) || !operations.length || operations.length > allowed.size ||
          !operations.every(op => typeof op === 'string' && allowed.has(op)) ||
          new Set(operations).size !== operations.length) throw Error()
        const grant = openWorkSettings(JSON.stringify(data), this.model)
        if (!grant) throw Error()
        const { scope, digest } = grant
        const sameEmployee = (other: OpenWorkBinding) => other.scope.client === scope.client &&
          other.scope.company === scope.company && other.scope.employee.id === scope.employee.id
        for (const other of [...next, this.legacy]) {
          if (other && (other.scope.app === scope.app || other.digest.equals(digest) ||
            (sameEmployee(other) && !isDeepStrictEqual(other.scope.employee, scope.employee)))) throw Error()
        }
        const prior = this.#grants.find(g => g.scope.app === scope.app)
        if (prior && (!sameEmployee(prior) || !isDeepStrictEqual(prior.scope.employee, scope.employee))) throw Error()
        if (this.#grants.some(g => g.scope.app !== scope.app && g.digest.equals(digest))) throw Error()
        const permissions = ['capabilities', ...operations]
        // Do not invalidate another application's in-flight uploads.
        if (prior && prior.digest.equals(digest) && isDeepStrictEqual(prior.operations, permissions)) next.push(prior)
        else next.push({ ...grant, operations: permissions, recent: prior?.recent ?? [] })
      }
      this.#grants = next
    } catch {
      throw Error('请检查开放应用凭据、员工绑定和操作权限。')
    }
  }

  authorize(header: string | null) {
    const token = /^Bearer ([0-9a-f]{64})$/.exec(header ?? '')?.[1]
    if (!token) return
    const digest = createHash('sha256').update(token).digest()
    let result: ApplicationGrant | undefined
    for (const grant of this.#grants) if (timingSafeEqual(grant.digest, digest)) result = grant
    return result
  }

  async run(harness: OpenWorkPort, data: unknown, signal: AbortSignal, grant?: ApplicationGrant) {
    // An upload may span a credential change. Never admit an old principal.
    if (!grant || !this.#grants.includes(grant)) reject('FORBIDDEN')
    const { scope, operations, recent } = grant
    const op = record(data) && typeof data.op === 'string' &&
      (data.op === 'capabilities' || allowed.has(data.op)) ? data.op : 'invalid'
    let outcome: Entry['outcome'] = 'denied'
    try {
      if (!record(data) || data.version !== 2 || op === 'invalid') reject('INVALID_REQUEST')
      const { app, owner, ...command } = data
      if (app !== scope.app || owner !== scope.employee.id || !operations.includes(op)) reject('FORBIDDEN')
      signal.throwIfAborted()
      const envelope = { version: 2, app, owner: scope.employee.id }
      if (op === 'audit' || op === 'capabilities') {
        if (!exact(command, ['version', 'op'])) reject('INVALID_REQUEST')
        const receipt = op === 'audit' ? { entries: recent.slice() } : { app, owner: scope.employee.id, operations }
        outcome = 'accepted'
        return { ...envelope, receipt }
      }
      outcome = 'failed'
      const { receipt } = await openWorkAction(grant, harness)({ ...command, version: 1 }, signal)
      if (!this.#grants.includes(grant)) reject('FORBIDDEN')
      outcome = 'accepted'
      return { ...envelope, receipt }
    } finally {
      const entry: Entry = { at: Date.now(), op, outcome }
      if (record(data) && code(data.id) && op !== 'invalid')
        entry.work = createHmac('sha256', this.#auditKey).update(JSON.stringify([scope.app, data.id])).digest('hex').slice(0, 16)
      recent.push(entry)
      if (recent.length > 64) recent.shift()
    }
  }
}
