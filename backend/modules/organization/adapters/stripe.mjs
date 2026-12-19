import { createHash, createHmac, timingSafeEqual } from 'node:crypto'
import { deadline, readJson } from '../../../providers/response.mjs'
import { plan, check, identifier } from '../domain/billing.mjs'
const providerId = (s, prefix) =>
  typeof s === 'string' && s.startsWith(prefix) && /^[a-zA-Z0-9_]{5,200}$/.test(s)
const same = (a, b) =>
  Buffer.from(a).length === Buffer.from(b).length && timingSafeEqual(Buffer.from(a), Buffer.from(b))
const hash = (s) => createHash('sha256').update(s).digest('hex')
function stripeConfig(env) {
  const mode = env.CONSORS_STRIPE_MODE
  if (!['test', 'live'].includes(mode)) return
  const key = env.CONSORS_STRIPE_SECRET,
    signing = env.CONSORS_STRIPE_WEBHOOK_SECRET
  const base = env.CONSORS_STRIPE_PRICE,
    usage = env.CONSORS_STRIPE_USAGE_PRICE
  const meter = env.CONSORS_STRIPE_METER,
    back = env.CONSORS_STRIPE_RETURN_URL
  let url
  try {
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
function signed(raw, header, secret, now) {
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
function validateSubscription(sub, config, id, account, customer) {
  const wrong = '订阅与当前计费账户、价格或周期不符，请联系管理员。'
  check(
    sub?.id === id &&
      sub.customer === customer &&
      sub.livemode === config.live &&
      sub.metadata?.consors_order === account.order_id &&
      billingStates.includes(sub.status),
    wrong,
    409,
  )
  const items = Array.isArray(sub.items?.data) ? sub.items.data : undefined
  const base = items?.find((i) => i?.price?.id === config.base)
  const usage = items?.find((i) => i?.price?.id === config.usage)
  check(
    items?.length === 2 &&
      !sub.items.has_more &&
      base?.quantity === 1 &&
      usage &&
      sub.currency === 'usd',
    wrong,
    409,
  )
  const from = base.current_period_start,
    to = base.current_period_end
  check(
    Number.isSafeInteger(from) &&
      Number.isSafeInteger(to) &&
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
function checkoutURL(value) {
  let url
  try {
    url = new URL(value)
  } catch {}
  check(
    url?.origin === 'https://checkout.stripe.com' &&
      !url.username &&
      !url.password &&
      url.pathname.startsWith('/c/pay/'),
    '请核对 Stripe 托管结账设置。',
    502,
  )
  return value
}
function verifyCatalog(fixed, unit, meter, conf) {
  const valid = (p, id, cents, kind) =>
    p?.id === id &&
    p.active === true &&
    p.livemode === conf.live &&
    p.currency === 'usd' &&
    p.billing_scheme === 'per_unit' &&
    !p.transform_quantity &&
    p.unit_amount === cents &&
    (p.unit_amount_decimal == null || Number(p.unit_amount_decimal) === cents) &&
    p.recurring?.interval === 'month' &&
    p.recurring.interval_count === 1 &&
    p.recurring.usage_type === kind
  check(
    valid(fixed, conf.base, plan.base, 'licensed') &&
      valid(unit, conf.usage, plan.extra, 'metered') &&
      meter?.id === unit.recurring.meter &&
      meter.livemode === conf.live &&
      meter.status === 'active' &&
      meter.event_name === conf.meter &&
      meter.default_aggregation?.formula === 'sum' &&
      meter.customer_mapping?.event_payload_key === 'stripe_customer_id' &&
      meter.value_settings?.event_payload_key === 'value' &&
      !meter.event_time_window,
    'Stripe 产品、币种、月费或计量规则与本版套餐不匹配。',
    409,
  )
}

// Keep credentials private to this adapter. The application only receives
// a configuration fingerprint and validated results. Every browser-initiated
// round trip is guarded on both sides of the await.
export function openStripe(env, transport = fetch) {
  const conf = stripeConfig(env)
  async function stripe(path, form, key, guard) {
    guard?.()
    let r
    const timeout = deadline(undefined, 12000)
    try {
      const headers = { Authorization: 'Bearer ' + conf.key, 'Stripe-Version': '2025-03-31.basil' }
      if (key) headers['Idempotency-Key'] = 'consors-v1-' + key
      if (form) headers['Content-Type'] = 'application/x-www-form-urlencoded'
      r = await transport('https://api.stripe.com/v1/' + path, {
        method: form ? 'POST' : 'GET',
        headers,
        body: form ? new URLSearchParams(form).toString() : undefined,
        redirect: 'error',
        signal: timeout.signal,
      })
      r = await readJson(r, timeout.signal)
    } catch {
      check(false, '支付服务尚未确认，请刷新后核对。请求超时时请勿另开订单。', 502)
    } finally {
      timeout.close()
    }
    guard?.()
    return r
  }

  async function catalog(guard) {
    const base = await stripe('prices/' + conf.base, null, null, guard)
    const usage = await stripe('prices/' + conf.usage, null, null, guard)
    check(providerId(usage?.recurring?.meter, 'mtr_'), '计量价格未绑定有效的 Stripe Meter。', 409)
    const meter = await stripe('billing/meters/' + usage.recurring.meter, null, null, guard)
    verifyCatalog(base, usage, meter, conf)
  }
  async function checkout(a, guard) {
    const order = a.order_id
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
      providerId(session?.id, 'cs_') &&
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
  async function cancel(a, guard) {
    const sub = await stripe(
      'subscriptions/' + a.subscription,
      { cancel_at_period_end: 'true' },
      'cancel-' + a.order_id + '-' + a.version,
      guard,
    )
    return validateSubscription(sub, conf, a.subscription, a, a.customer)
  }
  async function report(a, job, guard) {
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
      r?.identifier === job.ref &&
        r.event_name === conf.meter &&
        r.payload?.stripe_customer_id === a.customer &&
        String(r.payload?.value) === '1',
      '用量回执与上报内容不符。',
      502,
    )
  }
  function eventFrom(raw, signature, now) {
    check(conf, '当前未启用支付回调。', 503)
    const event = signed(raw, signature, conf.signing, now)
    check(
      providerId(event?.id, 'evt_') &&
        event.livemode === conf.live &&
        typeof event.type === 'string',
      '支付回调环境或编号无效。',
    )
    const obj = event.data?.object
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
        : (obj?.parent?.subscription_details?.subscription ?? obj?.subscription)

    if (!fromCheckout && !providerId(sub, 'sub_')) return { id: event.id, ignored: true }
    const order = fromCheckout
      ? obj?.client_reference_id
      : obj?.parent?.subscription_details?.metadata?.consors_order
    const payment = {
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
        const at = obj.status_transitions?.paid_at
        check(
          providerId(obj.id, 'in_') &&
            obj.status === 'paid' &&
            obj.currency === 'usd' &&
            Number.isSafeInteger(obj.amount_paid) &&
            obj.amount_paid >= 0 &&
            Number.isSafeInteger(at) &&
            at > 0 &&
            at < 8640000000000,
          '账单金额或日期无法核实。',
          409,
        )

        return { id: obj.id, cents: obj.amount_paid, paid: at * 1000 }
      }
    return payment
  }
  async function subscription(a, sub, customer) {
    const remote = await stripe('subscriptions/' + sub)

    return validateSubscription(remote, conf, sub, a, customer)
  }
  return {
    profile: conf?.profile,
    mode: conf?.mode ?? 'off',
    catalog,
    checkout,
    cancel,
    report,
    eventFrom,
    subscription,
  }
}
