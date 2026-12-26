import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { createHmac } from 'node:crypto'
import { openCloud } from '../backend/dist/modules/organization/application/station.js'
import { openEnterprise } from '../backend/dist/modules/organization/application/enterprise.js'
import { executeDispatch, dispatchLeaseMs } from '../backend/dist/modules/organization/application/workers.js'
import { may } from '../backend/dist/modules/organization/domain/membership.js'
import { leaseDecision } from '../backend/dist/modules/organization/domain/dispatch.js'
import { quoteFor } from '../backend/dist/modules/organization/domain/billing.js'
import { openBillingService } from '../backend/dist/modules/organization/billing.js'

function database(t) {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  return db
}

test('组织分层 · 同一账号两个组织的同号派单在节点接管和计量时保持隔离', async (t) => {
  const db = database(t)
  let now = 1800000000000
  db.exec(
    "CREATE TABLE cloud_users(id TEXT PRIMARY KEY,account TEXT UNIQUE,display TEXT); INSERT INTO cloud_users VALUES('o','owner','Owner')",
  )
  const service = openEnterprise(
    db,
    () => now,
    (s) => s,
  )
  const call = (module, command) => service.request('o', { module, session: 'o', command })
  const make = async (name) => (await call(59, { op: 'create', name })).tenant.id
  const a = await make('甲公司'),
    b = await make('乙公司')
  const send = (tenant, command) => call(60, { tenant, ...command })
  const bill = (tenant) => call(61, { tenant, op: 'summary' })
  const submit = {
    op: 'submit',
    kind: 'summary',
    goal: '产品',
    text: '产品经理已签收',
    requestId: 'same_id_123',
    name: '会议',
  }
  const one = await send(a, submit),
    two = await send(b, submit)
  assert.notEqual(one.job.id, two.job.id)
  const node = async (tenant, name) => (await send(tenant, { op: 'register', name })).key
  const first = await node(a, '东区'),
    second = await node(a, '西区'),
    peer = await node(b, '东区')
  const claim = (key) => service.worker({ op: 'claim', key }).task
  const complete = (key, task) =>
    service.worker({ op: 'complete', job: task.id, lease: task.lease, key, text: executeDispatch(task) })
  const old = claim(first)
  assert.throws(() => complete(peer, old), { status: 409 })
  now += dispatchLeaseMs
  const fresh = claim(second)
  assert.equal(fresh.id, old.id)
  assert.throws(() => complete(first, old), { status: 409 })
  assert.equal(complete(second, fresh).duplicate, false)
  assert.equal(complete(second, fresh).duplicate, true)
  assert.equal((await bill(a)).units, 1)
  assert.equal((await bill(b)).units, 0)
  assert.equal(claim(peer).id, two.job.id)
  assert.equal((await send(a, submit)).duplicate, true)
  assert.equal(
    (await call(59, { op: 'get', tenant: a })).tenant.events.filter(
      (e) => e.action === 'job.complete',
    ).length,
    1,
  )
})

const NOW = 1800000000000
const payer = { user: 'alice', tenant: 'alpha', role: 'owner' }
const env = {
  CONSORS_STRIPE_MODE: 'test',
  CONSORS_STRIPE_SECRET: 'sk_test_ONLY_FOR_FAKE_REQUESTS',
  CONSORS_STRIPE_WEBHOOK_SECRET: 'whsec_ONLY_FOR_FAKE_EVENTS',
  CONSORS_STRIPE_PRICE: 'price_Base',
  CONSORS_STRIPE_USAGE_PRICE: 'price_Units',
  CONSORS_STRIPE_METER: 'testing',
  CONSORS_STRIPE_RETURN_URL: 'https://billing.invalid/',
}
function account(t, transport) {
  const db = database(t)
  const ledger = openBillingService(db, () => NOW, { env, transport })
  const summary = () => ledger.request(payer, { op: 'summary', tenant: payer.tenant })
  const sync = (bill) =>
    ledger.request(payer, {
      op: 'sync',
      tenant: payer.tenant,
      approved: true,
      quote: bill.quote,
      revision: bill.revision,
    })
  return { db, ledger, summary, sync }
}

test('组织分层 · 同组织同步确认并发到达时，同一批用量只发出一次', async (t) => {
  let calls = 0
  const { promise, resolve } = Promise.withResolvers()
  const { db, ledger, summary, sync } = account(t, async (url, options) => {
    calls++
    const form = new URLSearchParams(options.body)
    await promise
    return Response.json({
      identifier: form.get('identifier'),
      event_name: form.get('event_name'),
      payload: { stripe_customer_id: 'cus_Test', value: '1' },
    })
  })
  await summary()
  db.prepare(
    "UPDATE billing61_accounts SET state='active',subscription='sub_Test',customer='cus_Test',starts=?,ends=?",
  ).run(NOW - 100, NOW + 100000)
  for (let i = 0; i < 101; i++)
    ledger.record({ tenant: payer.tenant, user: payer.user, job: 'unit' + i, units: 1 })
  const bill = await summary()
  const first = sync(bill),
    other = sync(bill)
  resolve()
  const results = await Promise.allSettled([first, other])
  assert.equal(calls, 1)
  assert.equal(results[0].status, 'fulfilled')
  assert.equal(results[1].reason?.status, 409)
  assert.equal((await summary()).pending, 0)
})

test('组织分层 · 过期结账回调与原订单的更新一起落库，重复通知按原事件去重', async (t) => {
  const { db, ledger, summary } = account(t, () => assert.fail('过期通知无需外发'))
  await summary()
  db.exec("UPDATE billing61_accounts SET state='pending',order_id='pending1',session_id='cs_Test'")
  const raw = JSON.stringify({
    id: 'evt_Expired',
    type: 'checkout.session.expired',
    livemode: false,
    data: { object: { id: 'cs_Test', mode: 'subscription', client_reference_id: 'pending1' } },
  })
  const stamp = NOW / 1000
  const signature =
    't=' +
    stamp +
    ',v1=' +
    createHmac('sha256', env.CONSORS_STRIPE_WEBHOOK_SECRET)
      .update(stamp + '.' + raw)
      .digest('hex')
  db.exec(
    "CREATE TRIGGER prevent_event BEFORE INSERT ON billing61_events BEGIN SELECT RAISE(ABORT,'test-event'); END",
  )
  await assert.rejects(ledger.webhook(raw, signature), /test-event/)
  assert.equal((await summary()).status, 'pending')
  assert.equal((await summary()).revision, 0)
  db.exec('DROP TRIGGER prevent_event')
  await ledger.webhook(Buffer.from(raw), signature)
  assert.equal((await summary()).status, 'trial')
  assert.equal((await ledger.webhook(raw, signature)).duplicate, true)
  assert.equal((await summary()).revision, 1)
})

test('组织分层 · 同步站关闭时三个入口都返回统一的服务关闭错误', async () => {
  const service = openCloud({ path: ':memory:' })
  service.close()
  await assert.rejects(service.request({ action: 'station' }), { name: 'CloudError', status: 503 })
  await assert.rejects(async () => service.worker({ op: 'claim', key: '1'.repeat(64) }), {
    name: 'CloudError',
    status: 503,
  })
  await assert.rejects(async () => service.webhook('{}', ''), { name: 'CloudError', status: 503 })
})

test('组织分层 · 角色、租约、账单周期规则可脱离数据库和支付端口核对', () => {
  assert.ok(may('finance', 'bill'))
  assert.ok(!may('finance', 'dispatch'))
  assert.ok(!may('admin', 'bill'))
  assert.ok(!may('unknown', 'read'))
  const job = { status: 'running', until: NOW, attempts: 2 }
  assert.equal(leaseDecision(job, NOW - 1, true), undefined)
  assert.equal(leaseDecision(job, NOW, true).status, 'queued')
  assert.equal(leaseDecision({ ...job, attempts: 3 }, NOW, true).status, 'failed')
  assert.equal(leaseDecision(job, NOW, false).status, 'cancelled')
  const cycle = { state: 'active', starts: NOW, ends: NOW + 1000, started: NOW }
  assert.equal(quoteFor(cycle, NOW, 101).estimateCents, 406)
  assert.equal(quoteFor(cycle, cycle.ends, 101).estimateCents, 0)
  assert.equal(quoteFor(cycle, cycle.ends, 101).status, 'renewal')
})
