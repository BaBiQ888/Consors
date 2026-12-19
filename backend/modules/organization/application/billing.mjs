import { createHash, randomBytes } from 'node:crypto'
import {
  plan,
  retryWindow,
  period,
  identifier,
  active,
  finished,
  quoteFor,
  check,
} from '../domain/billing.mjs'
import { may } from '../domain/membership.mjs'
import { paymentEvents } from './payment-events.mjs'
const token = () => randomBytes(16).toString('hex')
const hash = (s) => createHash('sha256').update(s).digest('hex')

export function openBilling(store, clock, provider, authorize) {
  const { row, account, cycleCount } = store
  const enabled = (a) => !!provider.profile && (!a.profile || provider.profile === a.profile)
  // Serialize operator-initiated writes within a station. Persistence and the
  // remote idempotency key still handle restart and lost-response retries.
  const pending = new Set()
  function checkAccess(ctx) {
    check(
      ctx && identifier(ctx.tenant) && identifier(ctx.user) && may(ctx.role, 'bill'),
      '仅组织所有者或财务可核对账单。',
      403,
    )
    if (authorize) check(authorize(ctx) !== false, '计费权限已变更。', 403)
  }
  // No BEGIN/COMMIT here. The job and this row must commit or roll back together.
  function record({ tenant, job, units, user }) {
    check(
      identifier(tenant) && identifier(job) && identifier(user) && units === 1,
      '计量只接受一次成功交付。',
    )
    const now = clock(),
      a = account(tenant, now)
    const paid = active(a, now)
    const cents = paid && cycleCount(a) >= plan.included ? plan.extra : 0

    const recorded = store.insertUsage({
      tenant,
      job,
      user,
      now,
      subscription: paid ? a.subscription : null,
      cycle: paid ? a.starts : null,
      cents,
      ref: cents ? token() : null,
    })
    return { recorded }
  }
  function batch(a, now) {
    const jobs = store.batch(a, now - retryWindow)
    return {
      jobs,
      quote: hash(JSON.stringify([a.tenant, a.subscription, a.starts, ...jobs.map((j) => j.ref)])),
    }
  }
  function summary(a) {
    const now = clock(),
      month = period(now)

    const info = store.usageSummary(a, Date.parse(month + '-01T00:00:00Z'), now, now - retryWindow)
    const cycleUnits = a.subscription ? cycleCount(a) : 0
    const ready = active(a, now) ? info.ready : 0
    return {
      tenant: a.tenant,
      period: month,
      ...info,
      cycleUnits,
      ready,
      ...quoteFor(a, now, cycleUnits),
      starts: a.starts,
      ends: a.ends,
      cancelAtEnd: !!a.cancel,
      quote: ready ? batch(a, now).quote : '',
      mode: enabled(a) ? provider.mode : 'off',
      revision: a.version,
    }
  }
  const unchanged = (a) => {
    check(row(a.tenant)?.version === a.version, '订阅已有变化，请刷新账单。', 409)
  }
  async function checkout(ctx, a) {
    check(
      ['trial', 'pending'].includes(a.state) || finished(a.state),
      '已有订阅，请核对续费状态。',
      409,
    )

    const guard = () => checkAccess(ctx)
    await provider.catalog(guard)
    if (a.state !== 'pending') {
      a = store.write(() => {
        guard()
        unchanged(a)
        return store.startOrder(a.tenant, provider.profile, token(), clock(), ctx.user)
      })
    }
    unchanged(a)
    const session = await provider.checkout(a, guard)
    guard()
    unchanged(a)
    if (session.status === 'expired') {
      store.clearOrder(a)
      check(false, '该结账链接已过期，请刷新后再创建。', 409)
    }
    check(session.status === 'open', '支付状态正在核对，请等待签名回调。', 409)
    check(store.attachSession(a, session.id), '支付订单匹配失败。', 409)
    return { url: session.url }
  }
  function apply(a, sub, customer, session, details) {
    unchanged(a)
    check(!store.usedElsewhere(a, sub, customer, session), '支付标识已被其他组织占用。', 409)
    store.updateAccount(a, sub, customer, session, details)
  }
  async function cancel(ctx, a) {
    check(a.subscription && !finished(a.state) && !a.cancel, '当前没有可取消的续订。', 409)

    const details = await provider.cancel(a, () => checkAccess(ctx))
    check(details.cancel || finished(details.status), '支付平台尚未确认取消续费。', 409)
    store.write(() => {
      checkAccess(ctx)
      apply(a, a.subscription, a.customer, a.session_id, details)
    })
    return summary(row(a.tenant))
  }
  async function sync(ctx, a, expected) {
    check(active(a, clock()), '只能上报有效订阅当前周期的用量。', 409)
    const { jobs, quote } = batch(a, clock())
    check(jobs.length && quote === expected, '上报范围已变更，请刷新账单后重新确认。', 409)
    for (const job of jobs) {
      const now = clock()
      if (job.attempt != null && job.attempt <= now - retryWindow) continue
      unchanged(a)
      check(active(a, now), '计费周期已变更，请刷新。', 409)

      if (!store.claimUsage(a, job.ref, now, now - retryWindow)) continue
      await provider.report(a, job, () => checkAccess(ctx))
      checkAccess(ctx)
      store.sent(a.tenant, job.ref, clock())
    }
    return summary(row(a.tenant))
  }
  async function request(ctx, cmd) {
    checkAccess(ctx)
    check(cmd?.tenant === ctx.tenant && ['summary', 'checkout', 'cancel', 'sync'].includes(cmd.op))
    const read = cmd.op === 'summary'
    check(
      Object.keys(cmd).every((k) =>
        (read
          ? ['op', 'tenant']
          : ['op', 'tenant', 'approved', 'revision', ...(cmd.op === 'sync' ? ['quote'] : [])]
        ).includes(k),
      ),
    )
    const a = account(ctx.tenant, clock())
    if (read) return summary(a)
    check(enabled(a), '支付未配置或配置已更改，未向支付平台发起请求。', 409)
    check(cmd.approved === true && cmd.revision === a.version, '请先刷新并确认本次操作。', 409)

    check(!pending.has(a.tenant), '该组织已有账单操作正在处理，请稍后刷新。', 409)
    pending.add(a.tenant)
    try {
      if (cmd.op === 'checkout') return await checkout(ctx, a)
      if (cmd.op === 'cancel') return await cancel(ctx, a)
      return await sync(ctx, a, cmd.quote)
    } finally {
      pending.delete(a.tenant)
    }
  }
  return { request, record, webhook: paymentEvents({ store, clock, provider, enabled, apply }) }
}
