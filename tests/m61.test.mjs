import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DatabaseSync } from 'node:sqlite'
import { createHmac } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { build } from 'esbuild'
import { JSDOM, VirtualConsole } from 'jsdom'
import { openBillingService, billingSelfTest } from '../backend/dist/modules/organization/billing.js'
import { load } from './load.mjs'

const { billCsv, estimateBill, hostedCheckoutUrl } = await load('frontend/modules/organization/application/billing.ts')
const owner = { tenant: 'alpha', user: 'alice', role: 'owner' }
const peer = { tenant: 'beta', user: 'bob', role: 'finance' }
const now = Date.UTC(2026, 10, 1)
const day = 86400000
const summary = (ctx = owner) => ({ tenant: ctx.tenant, op: 'summary' })
const job = (n, ctx = owner) => ({ tenant: ctx.tenant, user: ctx.user, job: 'job' + n, units: 1 })
const cfg = {
  CONSORS_STRIPE_MODE: 'test',
  CONSORS_STRIPE_SECRET: 'sk_test_LOCAL_FIXTURE',
  CONSORS_STRIPE_WEBHOOK_SECRET: 'whsec_ONLY_IN_MEMORY',
  CONSORS_STRIPE_PRICE: 'price_Flat',
  CONSORS_STRIPE_USAGE_PRICE: 'price_Volume',
  CONSORS_STRIPE_METER: 'done',
  CONSORS_STRIPE_RETURN_URL: 'https://billing.invalid/',
}

function fixture(t, config = {}) {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  const price = (id, unit_amount, usage_type) => ({
    id,
    active: true,
    currency: 'usd',
    unit_amount,
    livemode: false,
    billing_scheme: 'per_unit',
    recurring: {
      interval: 'month',
      interval_count: 1,
      usage_type,
      ...(usage_type === 'metered' ? { meter: 'mtr_Demo' } : {}),
    },
  })
  const f = {
    now,
    db,
    granted: true,
    paths: [],
    meters: [],
    keys: [],
    session: {
      id: 'cs_Order',
      mode: 'subscription',
      livemode: false,
      status: 'open',
      url: 'https://checkout.stripe.com/c/pay/cs_Order',
    },
    fixed: price('price_Flat', 400, 'licensed'),
    unit: price('price_Volume', 6, 'metered'),
    meter: {
      id: 'mtr_Demo',
      livemode: false,
      status: 'active',
      event_name: 'done',
      default_aggregation: { formula: 'sum' },
      customer_mapping: { event_payload_key: 'stripe_customer_id' },
      value_settings: { event_payload_key: 'value' },
    },
    sub: {
      id: 'sub_A',
      customer: 'cus_A',
      currency: 'usd',
      status: 'active',
      livemode: false,
      cancel_at_period_end: false,
      items: {
        data: ['price_Flat', 'price_Volume'].map((id) => ({
          quantity: 1,
          price: { id },
          current_period_start: now / 1000,
          current_period_end: (now + 30 * day) / 1000,
        })),
      },
    },
  }
  async function transport(url, opts) {
    const target = new URL(url)
    assert.equal(target.origin, 'https://api.stripe.com')
    assert.equal(opts.headers.Authorization, 'Bearer ' + cfg.CONSORS_STRIPE_SECRET)
    assert.equal(opts.redirect, 'error')
    if (f.revoke) f.granted = false
    const path = target.pathname.slice(4)
    const form = new URLSearchParams(opts.body)
    f.paths.push(path)
    if (opts.body) f.keys.push(opts.headers['Idempotency-Key'])
    if (path === 'prices/price_Flat') return Response.json(f.fixed)
    if (path === 'prices/price_Volume') return Response.json(f.unit)
    if (path === 'billing/meters/mtr_Demo') return Response.json(f.meter)
    if (path === 'checkout/sessions') {
      assert.equal(form.get('line_items[0][price]'), 'price_Flat')
      assert.equal(form.get('line_items[1][price]'), 'price_Volume')
      assert.equal(form.get('line_items[1][quantity]'), null)
      assert.equal(
        form.get('client_reference_id'),
        form.get('subscription_data[metadata][consors_order]'),
      )
      f.session.client_reference_id = form.get('client_reference_id')
      f.sub.metadata = { consors_order: f.session.client_reference_id }
      assert.doesNotMatch(opts.body, /alpha|alice/)
      if (f.dropCheckout) throw Error('hidden provider failure')
      return Response.json(f.session)
    }
    if (path === 'checkout/sessions/cs_Order') return Response.json(f.session)
    if (path === 'subscriptions/sub_A') {
      if (opts.method === 'POST') {
        assert.equal(form.get('cancel_at_period_end'), 'true')
        f.sub.cancel_at_period_end = true
      }
      const response = Response.json(f.sub)
      await f.beforeSubscriptionReply?.()
      return response
    }
    if (path === 'billing/meter_events') {
      const payload = {
        stripe_customer_id: form.get('payload[stripe_customer_id]'),
        value: form.get('payload[value]'),
      }
      assert.equal(payload.stripe_customer_id, 'cus_A')
      assert.equal(payload.value, '1')
      assert.doesNotMatch(opts.body, /job\d|alpha|alice/)
      const result = {
        identifier: form.get('identifier'),
        event_name: form.get('event_name'),
        payload,
      }
      f.meters.push(result)
      if (f.drop) throw Error('ambiguous')
      return Response.json(result)
    }
    throw Error('unknown transport')
  }
  const svc = openBillingService(db, () => f.now, {
    env: { ...cfg, ...config },
    transport,
    authorize: (ctx) => {
      if (!f.granted)
        throw Object.assign(Error('计费权限已变更'), { name: 'CloudError', status: 403 })
      if (ctx.user === 'alice') assert.equal(ctx, owner)
    },
  })
  const sign = (raw, stamp = Math.floor(f.now / 1000)) =>
    't=' +
    stamp +
    ',v1=' +
    createHmac('sha256', cfg.CONSORS_STRIPE_WEBHOOK_SECRET)
      .update(stamp + '.' + raw)
      .digest('hex')
  const event = (id = 'evt_Paid', type = 'checkout.session.completed', obj) =>
    JSON.stringify({
      id,
      type,
      livemode: false,
      data: {
        object: obj ?? {
          ...f.session,
          status: 'complete',
          payment_status: 'paid',
          subscription: 'sub_A',
          customer: 'cus_A',
        },
      },
    })
  const notify = (...args) => {
    const raw = event(...args)
    return svc.webhook(Buffer.from(raw), sign(raw))
  }
  const read = (ctx = owner) => svc.request(ctx, summary(ctx))
  const action = async (op, bill, ctx = owner) => {
    bill ??= await read(ctx)
    return svc.request(ctx, {
      op,
      tenant: ctx.tenant,
      revision: bill.revision,
      approved: true,
      ...(op === 'sync' ? { quote: bill.quote } : {}),
    })
  }
  return Object.assign(f, svc, {
    sign,
    event,
    notify,
    read,
    action,
    async subscribe() {
      await action('checkout')
      await notify()
    },
  })
}

test('M61 · 本地签名自检，离线试算及导出只含数值', async () => {
  assert.deepEqual(await billingSelfTest(), { ok: true, units: 1 })
  assert.equal(estimateBill('100').cents, 400)
  assert.deepEqual(estimateBill('125'), { units: 125, over: 25, cents: 550 })
  for (const value of ['', '-1', '12.5', '1e6', '100000000'])
    assert.equal(estimateBill(value), undefined)
  assert.throws(() => billCsv({ history: [{ period: '=x', units: 1, sent: 0, excessCents: 0 }] }))
  for (const url of [
    'javascript:alert(1)',
    'https://checkout.stripe.com.invalid/c/pay/abc',
    'https://username@checkout.stripe.com/c/pay/a',
  ])
    assert.throws(() => hostedCheckoutUrl(url))
})

test('M61 · 交付和账本同事务、跨月、重开、同号任务组织隔离与重复回报', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'consors61-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const file = join(directory, 'test.sqlite')
  let db = new DatabaseSync(file)
  let n = now
  let ledger = openBillingService(db, () => n)
  db.exec('BEGIN')
  assert.ok(ledger.record(job(1)).recorded)
  db.exec('ROLLBACK')
  assert.equal((await ledger.request(owner, summary())).units, 0)
  assert.ok(ledger.record(job(1)).recorded)
  assert.equal(ledger.record(job(1)).recorded, false)
  assert.ok(ledger.record(job(1, peer)).recorded)
  assert.ok(ledger.record(job(2, peer)).recorded)
  assert.throws(() => ledger.record({ ...job(2), units: 2 }))
  db.close()
  db = new DatabaseSync(file)
  t.after(() => db.close())
  ledger = openBillingService(db, () => n)
  assert.equal((await ledger.request(owner, summary())).units, 1)
  assert.equal((await ledger.request(peer, summary(peer))).units, 2)
  await assert.rejects(ledger.request(owner, summary(peer)), /参数/)
  await assert.rejects(
    ledger.request({ ...owner, role: 'viewer' }, summary()),
    (e) => e.status === 403,
  )
  n += 30 * day
  const monthly = await ledger.request(owner, summary())
  assert.equal(monthly.units, 0)
  assert.equal(monthly.status, 'expired')
  assert.equal(monthly.estimateCents, 0)
  assert.equal(monthly.history.length, 1)
  assert.match(billCsv(monthly), /2026-11,1,0,0/)
  assert.doesNotMatch(billCsv(monthly), /alice|alpha|job1/)
})

test('M61 · 缺少配置、跨模式密钥、浏览器自报用量和角色撤回均无法创建结账链接', async (t) => {
  for (const config of [
    { CONSORS_STRIPE_MODE: 'off' },
    { CONSORS_STRIPE_MODE: 'live' },
    { CONSORS_STRIPE_RETURN_URL: 'http://invalid.test/' },
    { CONSORS_STRIPE_SECRET: '' },
  ]) {
    const f = fixture(t, config)
    assert.equal((await f.read()).mode, 'off')
    await assert.rejects(f.action('checkout'), /未配置/)
    await assert.rejects(f.webhook('{}', ''), /未启用/)
    assert.deepEqual(f.paths, [])
  }
  const f = fixture(t)
  for (const cmd of [
    { ...summary(), units: 100 },
    { ...summary(), op: 'record' },
    { ...summary(), op: 'checkout', approved: true, revision: 0, price: 'other' },
    { ...summary(), op: 'checkout' },
  ])
    await assert.rejects(f.request(owner, cmd))
  assert.deepEqual(f.paths, [])
  f.fixed.unit_amount = 401
  await assert.rejects(f.action('checkout'), /套餐不匹配/)
  assert.ok(!f.paths.includes('checkout/sessions'))
  f.fixed.unit_amount = 400
  f.revoke = true
  await assert.rejects(f.action('checkout'), (e) => e.status === 403)
  assert.ok(!f.paths.includes('checkout/sessions'))
})

test('M61 · 结账超时重放沿用同一订单，原始体/多签名/时效防伪，事件乱序不回滚真实状态', async (t) => {
  const f = fixture(t)
  f.dropCheckout = true
  await assert.rejects(f.action('checkout'), /支付服务尚未确认/)
  f.dropCheckout = false
  assert.deepEqual(await f.action('checkout'), { url: f.session.url })
  assert.equal(f.keys[0], f.keys[1])
  await f.action('checkout')
  assert.equal(f.paths.at(-1), 'checkout/sessions/cs_Order')
  assert.equal((await f.read()).status, 'pending')
  const raw = f.event(),
    signature = f.sign(raw)
  for (const [body, h] of [
    [raw + ' ', signature],
    [raw, f.sign(raw, f.now / 1000 - 301)],
    [raw, f.sign(raw, f.now / 1000 + 301)],
    [raw, 't=0,' + signature],
    [raw, signature.replace('v1=', 'v0=')],
  ])
    await assert.rejects(f.webhook(body, h), (e) => e.status === 400)
  const live = raw.replace('"livemode":false', '"livemode":true')
  await assert.rejects(f.webhook(live, f.sign(live)), /环境/)
  assert.equal((await f.read()).status, 'pending')
  await f.webhook(raw, 'v1=' + '0'.repeat(64) + ',' + signature)
  assert.deepEqual(await f.webhook(raw, signature), { received: true, duplicate: true })
  assert.equal((await f.read()).status, 'active')
  await assert.rejects(f.action('checkout'), /已有订阅/)
  assert.equal((await f.read(peer)).status, 'trial')
  f.sub.status = 'past_due'
  await f.notify('evt_Stale', 'customer.subscription.updated', { ...f.sub, status: 'active' })
  assert.equal((await f.read()).status, 'past_due')
  f.sub.status = 'active'
  await f.notify('evt_Renew', 'customer.subscription.updated', f.sub)
  const active = await f.read()
  assert.equal((await f.action('cancel')).cancelAtEnd, true)
  await assert.rejects(f.action('cancel', active), /刷新/)
  f.sub.status = 'canceled'
  await f.notify('evt_End', 'customer.subscription.deleted', f.sub)
  assert.equal((await f.read()).status, 'canceled')
  assert.equal((await f.notify('evt_Late')).ignored, true)
})

test('M61 · 订阅标识、金额与客户必须一致，同一账单重复通知只展示一次', async (t) => {
  const f = fixture(t)
  await f.action('checkout')
  f.sub.metadata.consors_order = 'wrong'
  await assert.rejects(f.notify(), /订阅与当前/)
  f.sub.metadata.consors_order = f.session.client_reference_id
  await f.notify()
  const invoice = {
    id: 'in_First',
    status: 'paid',
    amount_paid: 400,
    currency: 'usd',
    customer: 'cus_A',
    parent: { subscription_details: { subscription: 'sub_A' } },
    status_transitions: { paid_at: now / 1000 },
  }
  await assert.rejects(
    f.notify('evt_Hijack', 'invoice.paid', { ...invoice, customer: 'cus_B' }),
    /不匹配/,
  )
  await f.notify('evt_Receipt', 'invoice.paid', invoice)
  await f.notify('evt_Other', 'invoice.paid', invoice)
  await assert.rejects(
    f.notify('evt_Changed', 'invoice.paid', { ...invoice, amount_paid: 999 }),
    /归属/,
  )
  const bill = await f.read()
  assert.deepEqual(
    bill.receipts.map((r) => ({ ...r })),
    [{ paid: now, cents: 400 }],
  )
  assert.deepEqual((await f.read(peer)).receipts, [])
  assert.doesNotMatch(JSON.stringify(bill), /cus_A|sub_A|in_First|cs_Order|whsec_|sk_test|alice/)
})

test('M61 · 取消后迟到的已付账单仍须核对，不能恢复旧订阅或重复入账', async (t) => {
  const f = fixture(t)
  await f.subscribe()
  f.sub.status = 'canceled'
  await f.notify('evt_End', 'customer.subscription.deleted', f.sub)
  const ended = await f.read()
  assert.equal(ended.status, 'canceled')
  const invoice = {
    id: 'in_Late', status: 'paid', amount_paid: 400, currency: 'usd', customer: 'cus_A',
    parent: { subscription_details: { subscription: 'sub_A' } },
    status_transitions: { paid_at: now / 1000 },
  }
  await f.notify('evt_Late', 'invoice.paid', invoice)
  const current = await f.read()
  assert.deepEqual(current.receipts.map((r) => ({ ...r })), [{ paid: now, cents: 400 }])
  assert.equal(current.status, 'canceled')
  assert.equal(current.revision, ended.revision)
  assert.ok((await f.notify('evt_Late', 'invoice.paid', invoice)).duplicate)
  await f.notify('evt_Again', 'invoice.paid', invoice)
  await assert.rejects(f.notify('evt_Conflict', 'invoice.paid', { ...invoice, amount_paid: 401 }), /归属/)
  await assert.rejects(f.notify('evt_Mismatch', 'invoice.paid', { ...invoice, customer: 'cus_B' }), /不匹配/)
  await assert.rejects(f.notify('evt_BadOrder', 'invoice.paid', {
    ...invoice, parent: { subscription_details: { subscription: 'sub_A', metadata: { consors_order: 'other' } } },
  }), /不匹配/)
  assert.equal((await f.read()).receipts.length, 1)
  assert.deepEqual((await f.read(peer)).receipts, [])
  assert.ok((await f.notify('evt_OldUpdate', 'customer.subscription.updated', f.sub)).ignored)

  // Another checkout replaces the account while the old subscription is being verified.
  f.beforeSubscriptionReply = () => f.action('checkout')
  await assert.rejects(f.notify('evt_Race', 'invoice.paid', { ...invoice, id: 'in_Race' }), /订阅已有变化/)
  const next = await f.read()
  assert.equal(next.status, 'pending')
  assert.deepEqual(next.receipts, current.receipts)
})

test('M61 · 同一任务和试用不补收，超出按美分报价，确认范围变化拒绝上报，失败沿用原事件号', async (t) => {
  const f = fixture(t)
  f.record(job(0))
  await f.subscribe()
  for (let n = 1; n <= 101; n++) f.record(job(n))
  const bill = await f.read()
  assert.equal(bill.units, 102)
  assert.equal(bill.cycleUnits, 101)
  assert.equal(bill.estimateCents, 406)
  assert.equal(bill.ready, 1)
  assert.equal(f.record(job(101)).recorded, false)
  f.record(job(102))
  await assert.rejects(f.action('sync', bill), /范围/)
  assert.equal(f.meters.length, 0)
  f.drop = true
  await assert.rejects(f.action('sync'), /支付服务尚未确认/)
  f.drop = false
  const sent = await f.action('sync')
  assert.equal(f.meters[0].identifier, f.meters[1].identifier)
  assert.equal(f.keys.at(-3), f.keys.at(-2))
  assert.equal(sent.pending, 0)
  assert.equal(sent.history[0].sent, 2)
  assert.equal(sent.history[0].excessCents, 12)
  assert.equal(sent.estimateCents, 412)
  await assert.rejects(f.action('sync'), /范围/)
  f.record(job(103))
  f.drop = true
  await assert.rejects(f.action('sync'))
  f.now += day
  assert.equal((await f.read()).pending, 1)
  assert.equal((await f.read()).ready, 0)
  f.now += 29 * day
  assert.equal((await f.read()).status, 'renewal')
  f.record(job(104))
  assert.equal((await f.read()).pending, 1)
})

test('M61 · 已登录面板只展示授权组织，显式确认后才生成链接，切换组织清除链接和账单', async (t) => {
  const f = fixture(t),
    errors = []
  f.record(job(1))
  const dom = new JSDOM('<meta name="consors-cloud" data-token="demo"><main></main>', {
    url: 'https://offline.invalid/',
    runScripts: 'outside-only',
    pretendToBeVisual: true,
    virtualConsole: new VirtualConsole().on('jsdomError', (e) => errors.push(e.message)),
  })
  t.after(() => {
    dom.window.close()
    assert.deepEqual(errors, [])
  })
  const code = await build({
    stdin: {
      loader: 'tsx',
      resolveDir: process.cwd(),
      contents: `
 import {createRoot} from 'react-dom/client'
 import Panel from './frontend/modules/organization/views/BillingPanel'
 import {setSession} from './frontend/modules/platform/application/cloud'
 import {setTenant} from './frontend/modules/organization/hooks/enterprise'
 setSession({session:'local-test',username:'Alice',expires:Date.now()+600000})
 setTenant('alpha')
 const root=createRoot(document.querySelector('main'))
 root.render(<Panel />)
 `,
    },
    bundle: true,
    write: false,
    jsx: 'automatic',
    format: 'iife',
    define: { 'process.env.NODE_ENV': '"production"' },
  })
  const w = dom.window
  Object.assign(w, {
    TextDecoder,
    TextEncoder,
    structuredClone,
    AbortController,
    fetch: async (path, opts) => {
      assert.equal(path, '/api/cloud')
      const req = JSON.parse(opts.body)
      if (req.module === 59)
        return Response.json({
          tenants: [
            { id: 'alpha', name: '甲组织', permissions: ['bill'] },
            { id: 'beta', name: '乙组织', permissions: ['read'] },
          ],
        })
      assert.equal(req.command.tenant, 'alpha')
      return Response.json(await f.request(owner, req.command))
    },
  })
  w.eval(code.outputFiles[0].text)
  const all = (s) => [...w.document.querySelectorAll(s)]
  const button = (name) => all('button').find((el) => el.textContent.trim() === name)
  const wait = () => new Promise((resolve) => setTimeout(resolve, 12))
  const until = async (fn) => {
    for (let i = 0; i < 250; i++) {
      if (fn()) return fn()
      await wait()
    }
    assert.fail(w.document.body.textContent + ' ' + errors)
  }
  const click = async (name) => {
    const b = await until(() => button(name))
    assert.equal(b.disabled, false)
    b.click()
    await wait()
  }
  await until(() => button('订阅团队版'))
  assert.match(w.document.body.textContent, /1 个/)
  const amount = all('[aria-label="试算任务数"]')[0]
  assert.equal(amount.value, '')
  assert.equal(button('试算费用').disabled, true)
  Object.getOwnPropertyDescriptor(w.HTMLInputElement.prototype, 'value').set.call(amount, '125')
  amount.dispatchEvent(new w.Event('input', { bubbles: true }))
  await wait()
  await click('试算费用')
  assert.match(w.document.body.textContent, /\$5\.50/)
  await click('订阅团队版')
  assert.ok(button('确认创建结账链接').disabled)
  assert.equal(f.paths.length, 0)
  all('[aria-label="确认本次计费操作"]')[0].click()
  await wait()
  await click('确认创建结账链接')
  const link = await until(() => all('a')[0])
  assert.equal(link.href, f.session.url)
  const select = all('select')[0]
  select.value = 'beta'
  select.dispatchEvent(new w.Event('change', { bubbles: true }))
  await until(() => w.document.body.textContent.includes('仅组织所有者和财务'))
  assert.equal(all('a').length, 0)
  assert.equal(all('.m61-grid').length, 0)
})
