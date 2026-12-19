import { createHash, randomBytes } from 'node:crypto'
import {
  type BillingAccount,
  type LedgerRepository,
  type AuthorizeBilling,
  type PaymentProvider,
  type Subscription,
  plan,
  retryWindow,
  period,
  identifier,
  active,
  finished,
  quoteFor,
  check,
} from '../domain/billing.ts'
import type { DispatchUsage } from '../domain/dispatch.ts'
import { object } from '../domain/cloud.ts'
import { may, type Principal } from '../domain/membership.ts'
import { paymentEvents } from './payment-events.ts'
const token = () => randomBytes(16).toString('hex')
const hash = (s: string) =>
  createHash('sha256')
    .update(s)
    .digest('hex')

export class BillingService {
  // Serialize operator-initiated writes within a station. Persistence and the
  // remote idempotency key still handle restart and lost-response retries.
  private readonly pending = new Set<string>()
  private readonly store: LedgerRepository
  private readonly clock: () => number
  private readonly provider: PaymentProvider
  private readonly authorize?: AuthorizeBilling
  readonly webhook: ReturnType<typeof paymentEvents>

  constructor(
    store: LedgerRepository,
    clock: () => number,
    provider: PaymentProvider,
    authorize?: AuthorizeBilling,
  ) {
    this.store = store
    this.clock = clock
    this.provider = provider
    this.authorize = authorize
    this.webhook = paymentEvents({
      store,
      clock,
      provider,
      enabled: this.enabled.bind(this),
      apply: this.apply.bind(this),
    })
  }

  private enabled(a: BillingAccount) {
    return !!this.provider.profile && (!a.profile || this.provider.profile === a.profile)
  }
  private checkAccess(ctx: Principal) {
    check(
      ctx && identifier(ctx.tenant) && identifier(ctx.user) && may(ctx.role, 'bill'),
      '仅组织所有者或财务可核对账单。',
      403,
    )
    if (this.authorize) check(this.authorize(ctx) !== false, '计费权限已变更。', 403)
  }
  // No BEGIN/COMMIT here. The job and this row must commit or roll back together.
  record({ tenant, job, units, user }: DispatchUsage) {
    check(
      identifier(tenant) && identifier(job) && identifier(user) && units === 1,
      '计量只接受一次成功交付。',
    )
    const now = this.clock(),
      a = this.store.account(tenant, now)
    const paid = active(a, now)
    const cents = paid && this.store.cycleCount(a) >= plan.included ? plan.extra : 0

    const recorded = this.store.insertUsage({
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
  private batch(a: BillingAccount, now: number) {
    const jobs = this.store.batch(a, now - retryWindow)
    return {
      jobs,
      quote: hash(JSON.stringify([a.tenant, a.subscription, a.starts, ...jobs.map((j) => j.ref)])),
    }
  }
  private summary(a: BillingAccount | undefined) {
    check(a, '订阅已有变化，请刷新账单。', 409)
    const now = this.clock(),
      month = period(now)

    const info = this.store.usageSummary(
      a,
      Date.parse(month + '-01T00:00:00Z'),
      now,
      now - retryWindow,
    )
    const cycleUnits = a.subscription ? this.store.cycleCount(a) : 0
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
      quote: ready ? this.batch(a, now).quote : '',
      mode: this.enabled(a) ? this.provider.mode : 'off',
      revision: a.version,
    }
  }
  private unchanged(a: BillingAccount) {
    check(this.store.row(a.tenant)?.version === a.version, '订阅已有变化，请刷新账单。', 409)
  }
  private async checkout(ctx: Principal, a: BillingAccount) {
    check(
      ['trial', 'pending'].includes(a.state) || finished(a.state),
      '已有订阅，请核对续费状态。',
      409,
    )

    const guard = () => this.checkAccess(ctx)
    await this.provider.catalog(guard)
    if (a.state !== 'pending') {
      a = this.store.write(() => {
        guard()
        this.unchanged(a)
        check(this.provider.profile, '支付未配置。', 409)
        return this.store.startOrder(
          a.tenant,
          this.provider.profile,
          token(),
          this.clock(),
          ctx.user,
        )
      })
    }
    this.unchanged(a)
    const session = await this.provider.checkout(a, guard)
    guard()
    this.unchanged(a)
    if (session.status === 'expired') {
      this.store.clearOrder(a)
      check(false, '该结账链接已过期，请刷新后再创建。', 409)
    }
    check(session.status === 'open', '支付状态正在核对，请等待签名回调。', 409)
    check(this.store.attachSession(a, session.id), '支付订单匹配失败。', 409)
    return { url: session.url }
  }
  private apply(
    a: BillingAccount,
    sub: string,
    customer: string,
    session: string | null,
    details: Subscription,
  ) {
    this.unchanged(a)
    check(!this.store.usedElsewhere(a, sub, customer, session), '支付标识已被其他组织占用。', 409)
    this.store.updateAccount(a, sub, customer, session, details)
  }
  private async cancel(ctx: Principal, a: BillingAccount) {
    const { subscription, customer } = a
    check(
      subscription && customer && !finished(a.state) && !a.cancel,
      '当前没有可取消的续订。',
      409,
    )

    const details = await this.provider.cancel(a, () => this.checkAccess(ctx))
    check(details.cancel || finished(details.status), '支付平台尚未确认取消续费。', 409)
    this.store.write(() => {
      this.checkAccess(ctx)
      this.apply(a, subscription, customer, a.session_id, details)
    })
    return this.summary(this.store.row(a.tenant))
  }
  private async sync(ctx: Principal, a: BillingAccount, expected: unknown) {
    check(active(a, this.clock()), '只能上报有效订阅当前周期的用量。', 409)
    const { jobs, quote } = this.batch(a, this.clock())
    check(jobs.length && quote === expected, '上报范围已变更，请刷新账单后重新确认。', 409)
    for (const job of jobs) {
      const now = this.clock()
      if (job.attempt != null && job.attempt <= now - retryWindow) continue
      this.unchanged(a)
      check(active(a, now), '计费周期已变更，请刷新。', 409)

      if (!this.store.claimUsage(a, job.ref, now, now - retryWindow)) continue
      await this.provider.report(a, job, () => this.checkAccess(ctx))
      this.checkAccess(ctx)
      this.store.sent(a.tenant, job.ref, this.clock())
    }
    return this.summary(this.store.row(a.tenant))
  }
  async request(ctx: Principal, cmd: unknown) {
    this.checkAccess(ctx)
    check(
      object(cmd) &&
        cmd.tenant === ctx.tenant &&
        typeof cmd.op === 'string' &&
        ['summary', 'checkout', 'cancel', 'sync'].includes(cmd.op),
    )
    const read = cmd.op === 'summary'
    check(
      Object.keys(cmd).every((k) =>
        (read
          ? ['op', 'tenant']
          : ['op', 'tenant', 'approved', 'revision', ...(cmd.op === 'sync' ? ['quote'] : [])]
        ).includes(k),
      ),
    )
    const a = this.store.account(ctx.tenant, this.clock())
    if (read) return this.summary(a)
    check(this.enabled(a), '支付未配置或配置已更改，未向支付平台发起请求。', 409)
    check(cmd.approved === true && cmd.revision === a.version, '请先刷新并确认本次操作。', 409)

    check(!this.pending.has(a.tenant), '该组织已有账单操作正在处理，请稍后刷新。', 409)
    this.pending.add(a.tenant)
    try {
      if (cmd.op === 'checkout') return await this.checkout(ctx, a)
      if (cmd.op === 'cancel') return await this.cancel(ctx, a)
      return await this.sync(ctx, a, cmd.quote)
    } finally {
      this.pending.delete(a.tenant)
    }
  }
}

export function openBilling(
  store: LedgerRepository,
  clock: () => number,
  provider: PaymentProvider,
  authorize?: AuthorizeBilling,
) {
  const service = new BillingService(store, clock, provider, authorize)
  return {
    request: service.request.bind(service),
    record: service.record.bind(service),
    webhook: service.webhook,
  }
}
