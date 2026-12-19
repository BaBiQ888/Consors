import type { OpenWorkScope, OpenWorkCommand } from '../modules/employees/application/ports.ts'
import { record } from '../../../shared/contracts/agent-runtime.ts'
import { createHash, timingSafeEqual } from 'node:crypto'
import { validAgent } from '../generated/worker.js'
import { code, text } from '../modules/employees/domain/validation.ts'
import { exact } from '../modules/employees/domain/schema.ts'
import { enabled } from '../modules/employees/domain/turns.ts'

export interface OpenWorkBinding {
  digest: Buffer
  scope: OpenWorkScope & { model: string }
}
export interface OpenWorkPort {
  openWork(scope: OpenWorkScope, command: OpenWorkCommand, signal: AbortSignal): unknown
}

const digest = (token: string) => createHash('sha256').update(token).digest()
const stamp = (s: unknown): s is string => typeof s === 'string' && /^[0-9a-f]{64}$/.test(s)
const operations = Object.freeze(['capabilities', 'submit', 'status', 'evidence', 'cancel', 'accept'])

// Treat the binding as an administrator grant. Requests cannot select a
// tenant, change a profile or supply the model destination. Never retain
// the bearer itself in settings, task data or provider messages.
export function openWorkSettings(raw: string | undefined, model: string): OpenWorkBinding | undefined {
  if (!raw) return
  try {
    if (!model || Buffer.byteLength(raw) > 16384) throw Error()
    const data: unknown = JSON.parse(raw)
    if (!exact(data, ['token', 'app', 'client', 'company', 'employee'])) throw Error()
    const { token, app, client, company, employee } = data
    if (
      stamp(token) && code(app) && code(company) &&
      typeof client === 'string' && /^[0-9a-f]{48}$/.test(client) &&
      exact(employee, ['id', 'name', 'role', 'profile']) &&
      code(employee.id) && text(employee.name, 60) && text(employee.role, 60) &&
      validAgent(employee.profile) &&
      (!employee.profile.model || employee.profile.model === model)
    ) {
      const member = { id: employee.id, role: employee.role, name: employee.name, profile: employee.profile }
      if (enabled(member, 'model'))
        return { digest: digest(token), scope: { app, client, company, employee: member, model } }
    }
  } catch {
    // JSON parse errors can contain fragments of the credential.
  }
  throw Error('请检查 CONSORS_OPEN_WORK 配置、员工权限及默认模型。')
}

export function validBearer(binding: OpenWorkBinding | undefined, authorization: string | null) {
  const token = /^Bearer ([0-9a-f]{64})$/.exec(authorization ?? '')?.[1]
  return !!token && !!binding && timingSafeEqual(binding.digest, digest(token))
}

function valid(d: unknown): d is OpenWorkCommand | { version: 1; op: 'capabilities' } {
  if (!record(d) || d.version !== 1) return false
  if (d.op === 'capabilities') return exact(d, ['version', 'op'])
  if (!code(d.id)) return false
  const keys = ['version', 'op', 'id']
  if (d.op === 'status')
    return (stamp(d.ifRevision) && exact(d, [...keys, 'ifRevision'])) || exact(d, keys)
  if (d.approved !== true) return false
  keys.push('approved')
  switch (d.op) {
    case 'submit':
      return exact(d, [...keys, 'goal', 'source', 'limit']) &&
        text(d.goal, 1200) && text(d.source, 12000, true) &&
        typeof d.limit === 'number' && Number.isSafeInteger(d.limit) && d.limit >= 1 && d.limit <= 24
    case 'evidence':
      return exact(d, [...keys, 'wakeVersion', 'revision', 'eventId', 'text']) &&
        code(d.wakeVersion) && code(d.eventId) && text(d.text, 1200) &&
        typeof d.revision === 'number' && Number.isSafeInteger(d.revision) && d.revision >= 0 && d.revision < Number.MAX_SAFE_INTEGER
    case 'cancel':
      return exact(d, keys)
    case 'accept':
      return exact(d, [...keys, 'deliveryVersion']) && stamp(d.deliveryVersion)
    default:
      return false
  }
}

export function openWorkAction({ scope }: OpenWorkBinding, harness: OpenWorkPort) {
  return async (command: unknown, signal: AbortSignal) => {
    if (!valid(command)) throw Object.assign(Error(), { code: 'INVALID_REQUEST' })
    signal?.throwIfAborted()
    const receipt = command.op === 'capabilities'
      ? { operations, app: scope.app, owner: scope.employee.id }
      : await harness.openWork(scope, command, signal)
    return { version: 1, receipt }
  }
}
