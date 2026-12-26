import assert from 'node:assert/strict'
import { createHmac, randomBytes } from 'node:crypto'
import { sqliteDatabase } from '../backend/dist/infrastructure/storage/database.js'
import { openBillingService } from '../backend/dist/modules/organization/billing.js'
import { station } from './goals-org-fixture.mjs'

// Real in-memory account and usage ledger. The payment provider is a local
// transport double with fresh test credentials, no network or real charges.
export function billingStation(t) {
  const seconds = Math.floor(Date.now()/1000)
  const clock = () => seconds * 1000
  const env = {
    CONSORS_STRIPE_MODE:'test',
    CONSORS_STRIPE_SECRET:'sk_test_' + randomBytes(16).toString('hex'),
    CONSORS_STRIPE_WEBHOOK_SECRET:'whsec_' + randomBytes(16).toString('hex'),
    CONSORS_STRIPE_PRICE:'price_Fixed',
    CONSORS_STRIPE_USAGE_PRICE:'price_Units',
    CONSORS_STRIPE_METER:'delivered',
    CONSORS_STRIPE_RETURN_URL:'https://billing.invalid/',
  }
  const price = (id, unit_amount, usage_type) => ({
    id, unit_amount, active:true, currency:'usd', livemode:false, billing_scheme:'per_unit',
    recurring:{ interval:'month', interval_count:1, usage_type,
      ...(usage_type === 'metered' ? { meter:'mtr_Test' } : {}) },
  })
  const subscription = {
    id:'sub_Month', customer:'cus_Test', currency:'usd', status:'active', livemode:false,
    cancel_at_period_end:false,
    items:{ data:['price_Fixed','price_Units'].map(id => ({
      quantity:1, price:{ id }, current_period_start:seconds, current_period_end:seconds + 30*86400,
    })) },
  }
  const checkout = {
    id:'cs_Order', mode:'subscription', livemode:false, status:'open',
    url:'https://checkout.stripe.com/c/pay/cs_Order',
  }
  const meters = []
  const transport = async (url, options) => {
    const target = new URL(url)
    assert.equal(target.origin,'https://api.stripe.com')
    const form = new URLSearchParams(options.body)
    switch (target.pathname) {
      case '/v1/prices/price_Fixed': return Response.json(price('price_Fixed',400,'licensed'))
      case '/v1/prices/price_Units': return Response.json(price('price_Units',6,'metered'))
      case '/v1/billing/meters/mtr_Test': return Response.json({
        id:'mtr_Test', livemode:false, status:'active', event_name:'delivered',
        default_aggregation:{ formula:'sum' }, customer_mapping:{ event_payload_key:'stripe_customer_id' },
        value_settings:{ event_payload_key:'value' },
      })
      case '/v1/checkout/sessions':
        checkout.client_reference_id = form.get('client_reference_id')
        subscription.metadata = { consors_order:checkout.client_reference_id }
        return Response.json(checkout)
      case '/v1/subscriptions/sub_Month':
        if (options.method === 'POST') {
          assert.equal(form.get('cancel_at_period_end'),'true')
          subscription.cancel_at_period_end = true
        }
        return Response.json(subscription)
      case '/v1/billing/meter_events': {
        const payload = { stripe_customer_id:form.get('payload[stripe_customer_id]'), value:form.get('payload[value]') }
        meters.push(payload)
        return Response.json({ identifier:form.get('identifier'), event_name:form.get('event_name'), payload })
      }
      default: assert.fail('未登记的支付平台请求')
    }
  }
  const billing = { env, transport }
  const database = sqliteDatabase(':memory:')
  const state = station(t,{ database, billing, clock })
  async function paid(tenant) {
    assert.equal(state.links.at(-1),checkout.url)
    const raw = JSON.stringify({
      id:'evt_Receipt', type:'checkout.session.completed', livemode:false,
      data:{ object:{ ...checkout, status:'complete', payment_status:'paid',
        subscription:subscription.id, customer:subscription.customer } },
    })
    const signature = createHmac('sha256',env.CONSORS_STRIPE_WEBHOOK_SECRET).update(seconds + '.' + raw).digest('hex')
    assert.ok((await state.hub.webhook(Buffer.from(raw),'t=' + seconds + ',v1=' + signature)).received)
    // Seed exactly the included units, so only the new real dispatch below
    // becomes eligible for metering. No customer data or external worker.
    const ledger = openBillingService(database, clock, billing)
    for (let i = 0; i < 100; i++)
      assert.ok(ledger.record({ tenant, user:'fixture', job:'baseline' + i, units:1 }).recorded)
  }
  return { ...state, paid, meters }
}
