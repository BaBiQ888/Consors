// Only the authenticated cloud session supplies a principal. Device leases and
// payment callbacks have separate entry points and never become browser commands.
import { open59 } from './tenants.mjs'
import { open60, permission60 } from './workers.mjs'
import { open61 } from '../billing.mjs'
import { transaction } from '../persistence/transaction.mjs'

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
function reject() {
  throw Object.assign(Error('请检查组织和操作。'), { name: 'CloudError', status: 400 })
}
export function openEnterprise(db, clock, authorize, billing = {}) {
  const org = open59(db, clock, (tenant) => queue.sweep(tenant))
  const sessions = new WeakMap()
  const account = open61(db, clock, {
    ...billing,
    authorize(ctx) {
      const user = authorize(sessions.get(ctx))
      if (user !== ctx.user) reject()
      return org.require(user, ctx.tenant, 'bill')
    },
  })
  const queue = open60(
    db,
    clock,
    (usage) => {
      account.record(usage)
      org.audit(usage.user, usage.tenant, 'job.complete')
    },
    (user, tenant, permission) => org.require(user, tenant, permission),
  )
  async function request(owner, data) {
    const { module, command, session } = data
    if (
      !command ||
      typeof command !== 'object' ||
      Array.isArray(command) ||
      typeof command.op !== 'string' ||
      Object.keys(data).some((k) => !['action', 'module', 'command', 'session'].includes(k))
    )
      reject()
    if (module === 59) return org.request(owner, command)
    const { tenant, op } = command
    if (typeof tenant !== 'string' || !tenant || tenant.length > 128) reject()
    if (module === 60) {
      const permission = permission60(command)
      if (!['read', 'dispatch', 'manage'].includes(permission)) reject()
      // Persist the queue mutation and its audit event together.
      return transaction(db, () => {
        const ctx = org.require(owner, tenant, permission)
        const result = queue.request(ctx, command)
        if (queueEvents.has(op) && !result.duplicate) org.audit(owner, tenant, queueEvents.get(op))
        return result
      })
    }
    if (module === 61) {
      const ctx = org.require(owner, tenant, 'bill')
      sessions.set(ctx, session)
      try {
        const result = await account.request(ctx, command)
        if (paymentEvents.has(op))
          transaction(db, () => org.audit(owner, tenant, paymentEvents.get(op)))
        return result
      } finally {
        sessions.delete(ctx)
      }
    }
    reject()
  }
  return {
    request,
    worker: (command) => queue.worker(command),
    webhook: (raw, signature) => account.webhook(raw, signature),
  }
}
