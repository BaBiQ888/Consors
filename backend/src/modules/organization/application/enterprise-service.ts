import type { Principal } from '../domain/membership.ts'
import { object } from '../domain/cloud.ts'
import { dispatchPermission } from '../domain/dispatch.ts'
import type { openMembership } from './membership.ts'
import type { openBilling } from './billing.ts'
import type { openDispatch } from './dispatch.ts'

const queueEvents = new Map([
  ['register', 'node.register'],
  ['revoke', 'node.revoke'],
  ['submit', 'job.submit'],
  ['cancel', 'job.cancel'],
])
const paymentEvents = new Map([
  ['checkout', 'billing.checkout'],
  ['cancel', 'billing.cancel'],
  ['sync', 'billing.sync'],
])
function reject(): never {
  throw Object.assign(Error('请检查组织和操作。'), { name: 'CloudError', status: 400 })
}

interface EnterpriseServices {
  org: Pick<ReturnType<typeof openMembership>, 'request' | 'require' | 'audit'>
  account: Pick<ReturnType<typeof openBilling>, 'request'>
  queue: Pick<ReturnType<typeof openDispatch>, 'request'>
  sessions: WeakMap<Principal, unknown>
  atomic<T>(work: () => T): T
}

export function enterpriseRequest({ org, account, queue, sessions, atomic }: EnterpriseServices) {
  return async function request(owner: string, data: Record<string, unknown>) {
    const { module, command, session } = data
    if (
      !object(command) ||
      typeof command.op !== 'string' ||
      Object.keys(data).some((k) => !['action', 'module', 'command', 'session'].includes(k))
    )
      reject()
    if (module === 59) return org.request(owner, command)
    const { tenant, op } = command
    if (typeof tenant !== 'string' || !tenant || tenant.length > 128) reject()
    if (module === 60) {
      const permission = dispatchPermission(command)
      if (!['read', 'dispatch', 'manage'].includes(permission)) reject()
      // Persist the queue mutation and its audit event together.
      return atomic(() => {
        const ctx = org.require(owner, tenant, permission)
        const result = queue.request(ctx, command)
        const event = queueEvents.get(op)
        if (event && !result.duplicate) org.audit(owner, tenant, event)
        return result
      })
    }
    if (module === 61) {
      const ctx = org.require(owner, tenant, 'bill')
      sessions.set(ctx, session)
      try {
        const result = await account.request(ctx, command)
        const event = paymentEvents.get(op)
        if (event) atomic(() => org.audit(owner, tenant, event))
        return result
      } finally {
        sessions.delete(ctx)
      }
    }
    reject()
  }
}
