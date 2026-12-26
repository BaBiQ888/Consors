// Tenant billing is separate from M24's game balance. Only M60 can record a
// completion, in the same transaction as the durable handoff.

import { createHmac, randomBytes } from 'node:crypto'
import { sqliteDatabase, type Database } from '../../infrastructure/storage/database.ts'
import { openStripe, type Environment, type Transport } from './adapters/stripe.ts'
import { openBilling } from './application/billing.ts'
import { ledgerStore } from './persistence/ledger-store.ts'
import type { Principal } from './domain/membership.ts'
import { check, type AuthorizeBilling } from './domain/billing.ts'
const token = () => randomBytes(16).toString('hex')
export interface BillingOptions {
  env?: Environment
  transport?: Transport
  authorize?: AuthorizeBilling
}
export function openBillingService(db: Database, clock = Date.now, options: BillingOptions = {}) {
  const provider = openStripe(options.env ?? {}, options.transport)
  return openBilling(ledgerStore(db), clock, provider, options.authorize)
}
// Portable signature and ledger smoke test with an isolated, disposable order.
// There is no real merchant account and no fallback to the network.
export async function billingSelfTest() {
  const db = sqliteDatabase(':memory:')
  const now = 1800000000000
  const key = 'whsec_' + token()
  const ctx: Principal = { tenant: 'trial', user: 'owner', role: 'owner' }
  const env = {
    CONSORS_STRIPE_MODE: 'test',
    CONSORS_STRIPE_SECRET: 'sk_test_' + token(),
    CONSORS_STRIPE_WEBHOOK_SECRET: key,
    CONSORS_STRIPE_PRICE: 'price_Fixed',
    CONSORS_STRIPE_USAGE_PRICE: 'price_Units',
    CONSORS_STRIPE_METER: 'demo',
    CONSORS_STRIPE_RETURN_URL: 'https://example.invalid/',
  }
  const order = token()
  const sub = {
    id: 'sub_Demo',
    customer: 'cus_Demo',
    currency: 'usd',
    status: 'active',
    metadata: { consors_order: order },
    livemode: false,
    items: {
      data: ['price_Fixed', 'price_Units'].map((id) => ({
        current_period_start: now / 1000,
        current_period_end: now / 1000 + 30 * 86400,
        price: { id },
        quantity: 1,
      })),
    },
  }
  try {
    let calls = 0
    const account = openBillingService(db, () => now, {
      env,
      transport: async (url) => {
        check(url === 'https://api.stripe.com/v1/subscriptions/sub_Demo')
        calls++
        return Response.json(sub)
      },
    })
    const usage = { tenant: ctx.tenant, user: ctx.user, job: 'example', units: 1 }
    check(account.record(usage).recorded && !account.record(usage).recorded, '重复任务计量异常。')

    const store = ledgerStore(db)
    const { profile } = openStripe(env)
    check(profile)
    const pending = store.startOrder(ctx.tenant, profile, order, now, ctx.user)
    store.attachSession(pending, 'cs_Test')
    const raw = JSON.stringify({
      id: 'evt_Demo',
      type: 'checkout.session.completed',
      livemode: false,
      data: {
        object: {
          id: 'cs_Test',
          mode: 'subscription',
          client_reference_id: order,
          payment_status: 'paid',
          subscription: sub.id,
          customer: sub.customer,
        },
      },
    })
    const t = now / 1000,
      sig =
        't=' +
        t +
        ',v1=' +
        createHmac('sha256', key)
          .update(t + '.' + raw)
          .digest('hex')
    const rejected = await account.webhook(raw + ' ', sig).then(
      () => false,
      (e: unknown) => e instanceof Error && 'status' in e && e.status === 400,
    )
    check(
      rejected &&
        (await account.webhook(raw, sig)).received &&
        'duplicate' in (await account.webhook(raw, sig)) &&
        calls === 1,
      '回调校验或去重异常。',
    )
    const summary = await account.request(ctx, { tenant: ctx.tenant, op: 'summary' })
    check('units' in summary)
    const { units, status } = summary
    check(units === 1 && status === 'active', '账单状态不一致。')
    return { ok: true, units }
  } finally {
    db.close()
  }
}
