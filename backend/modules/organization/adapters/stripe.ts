import { createHash, createHmac, timingSafeEqual } from 'node:crypto'
import { deadline, readJson } from '../../../providers/response.ts'
import { integer, object } from '../domain/cloud.ts'
import {
  type BillingAccount,
  type Guard,
  type MeteredJob,
  type PaymentEvent,
  type PaymentProvider,
  type SubscriptionState,
  plan,
  check,
  identifier,
} from '../domain/billing.ts'
const providerId = (s: unknown, prefix: string): s is string =>
  typeof s === 'string' && s.startsWith(prefix) && /^[a-zA-Z0-9_]{5,200}$/.test(s)
const same = (a: string, b: string) =>
  Buffer.from(a).length === Buffer.from(b).length && timingSafeEqual(Buffer.from(a), Buffer.from(b))
const hash = (s: string) =>
  createHash('sha256')
    .update(s)
    .digest('hex')
type StripeConfig = NonNullable<ReturnType<typeof stripeConfig>>
export type Environment = Readonly<Record<string, string | undefined>>
export type Transport = (url: string, init: RequestInit) => Promise<Response>
function stripeConfig(env: Environment) {
  const mode = env.CONSORS_STRIPE_MODE
  if (mode !== 'test' && mode !== 'live') return
  const key = env.CONSORS_STRIPE_SECRET,
    signing = env.CONSORS_STRIPE_WEBHOOK_SECRET
  const base = env.CONSORS_STRIPE_PRICE,
    usage = env.CONSORS_STRIPE_USAGE_PRICE
  const meter = env.CONSORS_STRIPE_METER,
    back = env.CONSORS_STRIPE_RETURN_URL
  let url: URL | undefined
  try {
    if (!back) return
    url = new URL(back)
  } catch {
    return
  }
  if (
    !key?.startsWith('sk_' + mode + '_') ||
    !/^[A-Za-z0-9_]{16,300}$/.test(key) ||
    !signing?.startsWith('whsec_') ||
    !/^[A-Za-z0-9_]{16,300}$/.test(signing) ||
    !providerId(base, 'price_') ||
    !providerId(usage, 'price_') ||
    base === usage ||
    !identifier(meter) ||
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    return
  const profile = hash([mode, base, usage, meter].join('|'))
  return { key, signing, base, usage, meter, back: url.href, live: mode === 'live', mode, profile }
}
function signed(raw: unknown, header: unknown, secret: string, now: number): unknown {
  const invalid = '支付回调未通过签名或时效检查。'
  check(
    (typeof raw === 'string' || Buffer.isBuffer(raw)) && Buffer.byteLength(raw) <= 512 * 1024,
    invalid,
  )
  check(typeof header === 'string' && header.length <= 2048, invalid)
  const fields = header.split(',').map((s) => s.trim())
  const times = fields.filter((s) => /^t=\d{1,12}$/.test(s))
  const t = times[0]?.slice(2)
  check(times.length === 1 && Math.abs(Number(t) - Math.floor(now / 1000)) <= 300, invalid)
  const digest = createHmac('sha256', secret)
    .update(t + '.')
    .update(raw)
    .digest('hex')
  check(
    fields.some((s) => /^v1=[a-f0-9]{64}$/.test(s) && same(s.slice(3), digest)),
    invalid,
  )
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.from(raw)))
  } catch {
    check(false, invalid)
  }
}
const billingStates = [
  'active',
  'trialing',
  'past_due',
  'unpaid',
  'paused',
  'incomplete',
  'incomplete_expired',
  'canceled',
]
const billingState = (value: unknown): value is SubscriptionState =>
  typeof value === 'string' && billingStates.includes(value)

function validateSubscription(
  sub: unknown,
  config: StripeConfig,
  id: string,
  account: BillingAccount,
  customer: string,
) {
  const wrong = '订阅与当前计费账户、价格或周期不符，请联系管理员。'
  check(
    object(sub) &&
      sub.id === id &&
      sub.customer === customer &&
      sub.livemode === config.live &&
      object(sub.metadata) &&
      sub.metadata.consors_order === account.order_id &&
      billingState(sub.status),
    wrong,
    409,
  )
  check(object(sub.items) && Array.isArray(sub.items.data), wrong, 409)
  const items: unknown[] = sub.items.data
  const findPrice = (id: string) =>
    items.find((i) => object(i) && object(i.price) && i.price.id === id)
  const base = findPrice(config.base)
  const usage = findPrice(config.usage)
  check(
    items?.length === 2 &&
      !sub.items.has_more &&
      object(base) &&
      base.quantity === 1 &&
      object(usage) &&
      sub.currency === 'usd',
    wrong,
    409,
  )
  const from = base.current_period_start,
    to = base.current_period_end
  check(
    integer(from) &&
      integer(to) &&
      from > 0 &&
      to > from &&
      to < 8640000000000 &&
      usage.current_period_start === from &&
      usage.current_period_end === to,
    wrong,
    409,
  )
  return {
    start: from * 1000,
    end: to * 1000,
    cancel: sub.cancel_at_period_end ? 1 : 0,
    status: sub.status,
  }
}
function checkoutURL(value: unknown) {
  let url: URL | undefined
  try {
    if (typeof value === 'string') url = new URL(value)
  } catch {}
  check(
    typeof value === 'string' &&
      url?.origin === 'https://checkout.stripe.com' &&
      !url.username &&
      !url.password &&
      url.pathname.startsWith('/c/pay/'),
    '请核对 Stripe 托管结账设置。',
    502,
  )
  return value
}
function verifyCatalog(fixed: unknown, unit: unknown, meter: unknown, conf: StripeConfig) {
  const valid = (
    p: unknown,
    id: string,
    cents: number,
    kind: string,
  ): p is { recurring: { meter?: unknown } } =>
    object(p) &&
    p.id === id &&
    p.active === true &&
    p.livemode === conf.live &&
    p.currency === 'usd' &&
    p.billing_scheme === 'per_unit' &&
    !p.transform_quantity &&
    p.unit_amount === cents &&
    (p.unit_amount_decimal == null || Number(p.unit_amount_decimal) === cents) &&
    object(p.recurring) &&
    p.recurring.interval === 'month' &&
    p.recurring.interval_count === 1 &&
    p.recurring.usage_type === kind
  check(
    valid(fixed, conf.base, plan.base, 'licensed') &&
      valid(unit, conf.usage, plan.extra, 'metered') &&
      object(meter) &&
      meter.id === unit.recurring.meter &&
      meter.livemode === conf.live &&
      meter.status === 'active' &&
      meter.event_name === conf.meter &&
      object(meter.default_aggregation) &&
      meter.default_aggregation.formula === 'sum' &&
      object(meter.customer_mapping) &&
      meter.customer_mapping.event_payload_key === 'stripe_customer_id' &&
      object(meter.value_settings) &&
      meter.value_settings.event_payload_key === 'value' &&
      !meter.event_time_window,
    'Stripe 产品、币种、月费或计量规则与本版套餐不匹配。',
    409,
  )
}

// Keep credentials private to this adapter. The application only receives
// a configuration fingerprint and validated results. Every browser-initiated
// round trip is guarded on both sides of the await.
export function openStripe(env: Environment, transport: Transport = fetch): PaymentProvider {
  const configured = stripeConfig(env)
  function config() {
    check(configured, '当前未启用支付回调。', 503)
    return configured
  }
  async function stripe(
    path: string,
    form?: Record<string, string> | null,
    key?: string | null,
    guard?: Guard,
  ): Promise<unknown> {
    const conf = config()
    guard?.()
    let r: unknown
    const timeout = deadline(undefined, 12000)
    try {
      const headers: Record<string, string> = {
        Authorization: 'Bearer ' + conf.key,
        'Stripe-Version': '2025-03-31.basil',
      }
      if (key) headers['Idempotency-Key'] = 'consors-v1-' + key
      if (form) headers['Content-Type'] = 'application/x-www-form-urlencoded'
      const response = await transport('https://api.stripe.com/v1/' + path, {
        method: form ? 'POST' : 'GET',
        headers,
        body: form ? new URLSearchParams(form).toString() : undefined,
        redirect: 'error',
        signal: timeout.signal,
      })
      r = await readJson(response, timeout.signal)
    } catch {
      check(false, '支付服务尚未确认，请刷新后核对。请求超时时请勿另开订单。', 502)
    } finally {
      timeout.close()
    }
    guard?.()
    return r
  }

  async function catalog(guard: Guard) {
    const conf = config()
    const base = await stripe('prices/' + conf.base, null, null, guard)
    const usage = await stripe('prices/' + conf.usage, null, null, guard)
    check(
      object(usage) && object(usage.recurring) && providerId(usage.recurring.meter, 'mtr_'),
      '计量价格未绑定有效的 Stripe Meter。',
      409,
    )
    const meter = await stripe('billing/meters/' + usage.recurring.meter, null, null, guard)
    verifyCatalog(base, usage, meter, conf)
  }
  async function checkout(a: BillingAccount, guard: Guard) {
    const conf = config()
    const order = a.order_id
    check(order && a.created !== null, '支付订单匹配失败。', 409)
    const form = {
      mode: 'subscription',
      client_reference_id: order,
      'subscription_data[metadata][consors_order]': order,
      'line_items[0][price]': conf.base,
      'line_items[0][quantity]': '1',
      'line_items[1][price]': conf.usage,
      success_url: conf.back,
      cancel_url: conf.back,
      expires_at: String(Math.floor(a.created / 1000) + 3600),
    }
    const session = a.session_id
      ? await stripe('checkout/sessions/' + a.session_id, null, null, guard)
      : await stripe('checkout/sessions', form, 'checkout-' + order, guard)
    check(
      object(session) &&
        typeof session.status === 'string' &&
        providerId(session.id, 'cs_') &&
        (!a.session_id || session.id === a.session_id) &&
        session.livemode === conf.live &&
        session.client_reference_id === order &&
        session.mode === 'subscription',
      '支付订单匹配失败。',
      409,
    )

    return {
      id: session.id,
      status: session.status,
      url: session.status === 'open' ? checkoutURL(session.url) : null,
    }
  }
  async function cancel(a: BillingAccount, guard: Guard) {
    const conf = config()
    check(a.subscription && a.customer, '支付订单匹配失败。', 409)
    const sub = await stripe(
      'subscriptions/' + a.subscription,
      { cancel_at_period_end: 'true' },
      'cancel-' + a.order_id + '-' + a.version,
      guard,
    )
    return validateSubscription(sub, conf, a.subscription, a, a.customer)
  }
  async function report(a: BillingAccount, job: MeteredJob, guard: Guard) {
    const conf = config()
    check(a.customer, '支付订单匹配失败。', 409)
    const r = await stripe(
      'billing/meter_events',
      {
        event_name: conf.meter,
        identifier: job.ref,
        timestamp: String(Math.floor(job.completed / 1000)),
        'payload[stripe_customer_id]': a.customer,
        'payload[value]': '1',
      },
      'usage-' + job.ref,
      guard,
    )
    check(
      object(r) &&
        r.identifier === job.ref &&
        r.event_name === conf.meter &&
        object(r.payload) &&
        r.payload.stripe_customer_id === a.customer &&
        String(r.payload?.value) === '1',
      '用量回执与上报内容不符。',
      502,
    )
  }
  function eventFrom(
    raw: unknown,
    signature: unknown,
    now: number,
  ): ReturnType<PaymentProvider['eventFrom']> {
    const conf = config()
    const event = signed(raw, signature, conf.signing, now)
    check(
      object(event) &&
        providerId(event.id, 'evt_') &&
        event.livemode === conf.live &&
        typeof event.type === 'string',
      '支付回调环境或编号无效。',
    )
    const obj = object(event.data) && object(event.data.object) ? event.data.object : {}
    const details =
      object(obj.parent) && object(obj.parent.subscription_details)
        ? obj.parent.subscription_details
        : undefined
    const fromCheckout = [
      'checkout.session.completed',
      'checkout.session.expired',
      'checkout.session.async_payment_succeeded',
    ].includes(event.type)
    const fromSubscription = [
      'customer.subscription.updated',
      'customer.subscription.deleted',
    ].includes(event.type)
    const fromInvoice = ['invoice.paid', 'invoice.payment_failed'].includes(event.type)

    if (!fromCheckout && !fromSubscription && !fromInvoice) return { id: event.id, ignored: true }
    const sub = fromCheckout
      ? obj?.subscription
      : fromSubscription
      ? obj?.id
      : details?.subscription ?? obj?.subscription

    if (!fromCheckout && !providerId(sub, 'sub_')) return { id: event.id, ignored: true }
    const order = fromCheckout
      ? obj?.client_reference_id
      : object(details?.metadata)
      ? details.metadata.consors_order
      : undefined
    const payment: PaymentEvent = {
      id: event.id,
      fromCheckout,
      fromInvoice,
      order: identifier(order) ? order : null,
      sub: providerId(sub, 'sub_') ? sub : null,
      customer: providerId(obj?.customer, 'cus_') ? obj.customer : null,
      session:
        fromCheckout && obj?.mode === 'subscription' && providerId(obj?.id, 'cs_') ? obj.id : null,
      expired: event.type === 'checkout.session.expired',
      paid: obj?.payment_status === 'paid',
    }
    if (event.type === 'invoice.paid')
      payment.receipt = () => {
        const at = object(obj.status_transitions) ? obj.status_transitions.paid_at : undefined
        check(
          providerId(obj.id, 'in_') &&
            obj.status === 'paid' &&
            obj.currency === 'usd' &&
            integer(obj.amount_paid) &&
            obj.amount_paid >= 0 &&
            integer(at) &&
            at > 0 &&
            at < 8640000000000,
          '账单金额或日期无法核实。',
          409,
        )

        return { id: obj.id, cents: obj.amount_paid, paid: at * 1000 }
      }
    return payment
  }
  async function subscription(a: BillingAccount, sub: string, customer: string) {
    const conf = config()
    const remote = await stripe('subscriptions/' + sub)

    return validateSubscription(remote, conf, sub, a, customer)
  }
  return {
    profile: configured?.profile,
    mode: configured?.mode ?? 'off',
    catalog,
    checkout,
    cancel,
    report,
    eventFrom,
    subscription,
  }
}
