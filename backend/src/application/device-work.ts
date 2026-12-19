import { randomBytes } from 'node:crypto'
import { record } from '../../../shared/contracts/agent-runtime.ts'
import { code, text } from '../modules/employees/domain/validation.ts'
import { exact } from '../modules/employees/domain/schema.ts'
import { check } from '../modules/organization/domain/cloud.ts'
import type { CommandService } from '../modules/runtime/commands.ts'

interface Grant {
  owner: string
  expires: number
  scope: { client: string; company: string; id: string; binding: string }
}

const stamp = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value)
const base = ['action', 'session', 'op']
const byHandle = [...base, 'handle']
const mutation = [...byHandle, 'approved', 'revision']
const missing = '交接已过期或已撤销，请回到原设备重新授权。'

// Short-lived, per-gateway capabilities. Device credentials and employee
// context never enter snapshots, the registry or a second work queue.
export function deviceWorkGateway(cloud: CommandService, employee?: CommandService, clock = Date.now) {
  const grants = new Map<string, Grant>()
  async function authorize(session: unknown) {
    check(stamp(session), 401, '请重新登录。')
    const result = await cloud.request({ action: 'handoffOwner', session })
    check(record(result) && code(result.owner), 403, '无法核对账号。')
    const now = clock()
    for (const [id, grant] of grants) if (grant.expires <= now) grants.delete(id)
    return result.owner
  }
  async function register(data: Record<string, unknown>, signal?: AbortSignal) {
    const { client, company, id, binding, session } = data
    check(employee && exact(data, ['client', 'company', 'op', 'id', 'binding', 'session', 'approved']) &&
      data.approved === true && typeof client === 'string' && /^[0-9a-f]{48}$/.test(client) &&
      code(company) && code(id) && stamp(binding))
    const owner = await authorize(session)
    const scope = { client, company, id, binding }
    const proof = await employee.request({ ...scope, op: 'deviceCheck' }, signal)
    check(record(proof) && proof.checked === true && await authorize(session) === owner)
    signal?.throwIfAborted()
    let count = 0
    for (const [handle, grant] of grants) {
      if (grant.owner !== owner) continue
      if (grant.scope.binding === binding) return { handle, expires: grant.expires }
      count++
    }
    check(count < 12 && grants.size < 256, 429, '交接名额已满，请先撤销旧授权。')
    const handle = randomBytes(24).toString('hex')
    const expires = clock() + 12 * 3600_000
    grants.set(handle, { scope, owner, expires })
    return { handle, expires }
  }
  async function remote(data: Record<string, unknown>, signal?: AbortSignal) {
    check(employee, 403, '请在完整办公服务上操作。')
    const { op, session, handle } = data
    const owner = await authorize(session)
    signal?.throwIfAborted()
    if (op === 'list') {
      check(exact(data, base))
      return { items: Array.from(grants, ([handle, grant]) =>
        grant.owner === owner ? [{ handle, id: grant.scope.id, expires: grant.expires }] : []).flat() }
    }
    check(code(handle))
    const grant = grants.get(handle)
    check(grant && grant.owner === owner, 404, missing)
    if (op === 'revoke') {
      check(exact(data, [...byHandle, 'approved']) && data.approved === true)
      grants.delete(handle)
      return { revoked: true }
    }
    const { scope } = grant
    let command: object
    if (op === 'card') {
      check(data.ifRevision === undefined ? exact(data, byHandle) :
        stamp(data.ifRevision) && exact(data, [...byHandle, 'ifRevision']))
      command = { ...scope, op: 'deviceCard', ifRevision: data.ifRevision }
    } else {
      const { approved, revision, text: evidence, eventId, allow, call } = data
      check(approved === true && stamp(revision))
      if (op === 'evidence') {
        check(exact(data, [...mutation, 'text', 'eventId']) && text(evidence, 1200) && code(eventId))
        command = { ...scope, op: 'deviceEvidence', approved, revision, text: evidence, eventId }
      } else {
        check(op === 'confirm' && exact(data, [...mutation, 'allow', 'call']) &&
          typeof allow === 'boolean' && code(call))
        command = { ...scope, op: 'deviceConfirm', approved, revision, allow, call }
      }
    }
    let result: unknown
    try {
      result = await employee.request(command, signal)
    } catch {
      check(false, 409, '原单或回执无法核对，请刷新并比较新旧状态。请勿自动重发。')
    }
    check(await authorize(session) === owner && grants.get(handle) === grant, 404, missing)
    return result
  }
  return {
    local: employee && {
      request(data: unknown, signal?: AbortSignal) {
        if (record(data) && data.op === 'deviceShare') return register(data, signal)
        if (record(data) && typeof data.op === 'string')
          check(!['deviceCheck', 'deviceCard', 'deviceConfirm', 'deviceEvidence'].includes(data.op))
        return employee.request(data, signal)
      },
    },
    cloud(data: unknown, signal?: AbortSignal) {
      if (record(data)) {
        check(data.action !== 'handoffOwner', 403)
        if (data.action === 'deviceWork') return remote(data, signal)
      }
      return cloud.request(data)
    },
  }
}
