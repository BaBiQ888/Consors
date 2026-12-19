import type { Principal } from './membership.ts'
export const plan = Object.freeze({ base: 400, included: 100, extra: 6 })
export const retryWindow = 23 * 3600000
export const day = 86400000
export const identifier = (s: unknown): s is string =>
  typeof s === 'string' && /^[a-zA-Z0-9_.:-]{1,128}$/.test(s)
export const period = (ms: number) => new Date(ms).toISOString().slice(0, 7)
export function check(ok: unknown, message = '请核对账单操作和参数。', status = 400): asserts ok {
  if (!ok) throw Object.assign(Error(message), { name: 'CloudError', status })
}
export const finished = (status: string) => ['canceled', 'incomplete_expired'].includes(status)
export function active(a: BillingAccount, now: number) {
  return (
    a.state === 'active' && a.starts !== null && a.ends !== null && a.starts <= now && now < a.ends
  )
}

export function quoteFor(a: BillingAccount, now: number, cycleUnits: number) {
  const trialEnds = a.started + 14 * day
  const paid = active(a, now)
  const state =
    a.state === 'trial' && now >= trialEnds
      ? 'expired'
      : a.state === 'active' && !paid
      ? 'renewal'
      : a.state
  const estimateCents = paid ? plan.base + Math.max(0, cycleUnits - plan.included) * plan.extra : 0

  return { trialEnds, status: state, estimateCents, plan: { ...plan } }
}

export type SubscriptionState =
  | 'active'
  | 'trialing'
  | 'past_due'
  | 'unpaid'
  | 'paused'
  | 'incomplete'
  | 'incomplete_expired'
  | 'canceled'
export interface BillingAccount {
  tenant: string
  started: number
  profile: string | null
  order_id: string | null
  session_id: string | null
  created: number | null
  actor: string | null
  subscription: string | null
  customer: string | null
  state: SubscriptionState | 'trial' | 'pending'
  starts: number | null
  ends: number | null
  cancel: number
  version: number
}
export interface UsageEntry {
  tenant: string
  job: string
  user: string
  now: number
  subscription: string | null
  cycle: number | null
  cents: number
  ref: string | null
}
export interface MeteredJob {
  ref: string
  completed: number
  attempt: number | null
}
export interface UsageSummary {
  units: number
  pending: number
  ready: number
  receipts: { paid: number; cents: number }[]
  history: { period: string; units: number; excessCents: number; sent: number }[]
}
export interface Subscription {
  start: number
  end: number
  cancel: number
  status: SubscriptionState
}
export interface PaymentEvent {
  id: string
  ignored?: false
  fromCheckout: boolean
  fromInvoice: boolean
  order: string | null
  session: string | null
  sub: string | null
  customer: string | null
  expired: boolean
  paid: boolean
  receipt?(): { id: string; paid: number; cents: number }
}
export type Guard = () => void
export type AuthorizeBilling = (ctx: Principal) => Principal | boolean | void
export type ApplySubscription = (
  a: BillingAccount,
  sub: string,
  customer: string,
  session: string | null,
  details: Subscription,
) => void
export interface PaymentProvider {
  profile?: string
  mode: string
  catalog(guard: Guard): Promise<void>
  checkout(
    a: BillingAccount,
    guard: Guard,
  ): Promise<{ id: string; status: string; url: string | null }>
  cancel(a: BillingAccount, guard: Guard): Promise<Subscription>
  report(a: BillingAccount, job: MeteredJob, guard: Guard): Promise<void>
  eventFrom(
    raw: unknown,
    signature: unknown,
    now: number,
  ): PaymentEvent | { id: string; ignored: true }
  subscription(a: BillingAccount, sub: string, customer: string): Promise<Subscription>
}
export interface LedgerRepository {
  row(tenant: string): BillingAccount | undefined
  account(tenant: string, now: number): BillingAccount
  cycleCount(a: BillingAccount): number
  clearOrder(a: BillingAccount): void
  write<T>(work: () => T): T
  insertUsage(data: UsageEntry): boolean
  batch(a: BillingAccount, cutoff: number): MeteredJob[]
  usageSummary(a: BillingAccount, start: number, now: number, cutoff: number): UsageSummary
  startOrder(
    tenant: string,
    profile: string,
    order: string,
    now: number,
    user: string,
  ): BillingAccount
  attachSession(a: BillingAccount, session: string): boolean
  usedElsewhere(a: BillingAccount, sub: string, customer: string, session: string | null): boolean
  updateAccount: ApplySubscription
  claimUsage(a: BillingAccount, ref: string, now: number, cutoff: number): boolean
  sent(tenant: string, ref: string, now: number): void
  seen(id: string): boolean
  byOrder(id: string | null): BillingAccount | undefined
  bySubscription(id: string | null): BillingAccount | undefined
  receipt(id: string): { tenant: string; cents: number; paid: number } | undefined
  addReceipt(id: string, tenant: string, paid: number, cents: number): void
  recordEvent(id: string, now: number): void
}
