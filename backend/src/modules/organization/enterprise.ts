import type { Principal } from './domain/membership.ts'
import { enterpriseRequest } from './application/enterprise-service.ts'
import type { Database } from '../../infrastructure/storage/database.ts'
// Only the authenticated cloud session supplies a principal. Device leases and
// payment callbacks have separate entry points and never become browser commands.
import { open59 } from './tenants.ts'
import { open60 } from './workers.ts'
import { open61, type BillingOptions } from './billing.ts'
import { transaction } from './persistence/transaction.ts'

export function openEnterprise(
  db: Database,
  clock: () => number,
  authorize: (session: unknown) => string,
  billing: BillingOptions = {},
) {
  const org = open59(db, clock, (tenant) => queue.sweep(tenant))
  const sessions = new WeakMap<Principal, unknown>()
  const account = open61(db, clock, {
    ...billing,
    authorize(ctx) {
      const user = authorize(sessions.get(ctx))
      if (user !== ctx.user)
        throw Object.assign(Error('请检查组织和操作。'), { name: 'CloudError', status: 400 })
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
  return {
    request: enterpriseRequest({
      org,
      account,
      queue,
      sessions,
      atomic: (work) => transaction(db, work),
    }),
    worker: queue.worker,
    webhook: account.webhook,
  }
}
