import {
  check,
  finished,
  type BillingAccount,
  type LedgerRepository,
  type PaymentProvider,
  type ApplySubscription,
} from '../domain/billing.ts'

// Event lookup is based on an order or subscription tied to a single tenant.
// Customer, amount and user-supplied metadata cannot identify an account.
export function paymentEvents({
  store,
  clock,
  provider,
  enabled,
  apply,
}: {
  store: LedgerRepository
  clock: () => number
  provider: PaymentProvider
  enabled: (a: BillingAccount) => boolean
  apply: ApplySubscription
}) {
  return async function webhook(raw: unknown, signature: unknown) {
    const now = clock()
    const event = provider.eventFrom(raw, signature, now)
    const { id } = event
    const ignored = { received: true, ignored: true }
    const duplicate = { received: true, duplicate: true }
    if (store.seen(id)) return duplicate
    if (event.ignored) return ignored
    const { fromCheckout, fromInvoice, order, sub, customer, session } = event
    const a = fromCheckout ? store.byOrder(order) : store.bySubscription(sub)
    if (!a && fromInvoice && order && store.byOrder(order)?.state === 'pending') {
      check(false, '等待原订单的付款确认。', 409)
    }
    if (!a) return ignored
    // A paid invoice can arrive after the cancellation event. It is evidence
    // for the original account, never an instruction to resume a subscription.
    const lateReceipt = a.state === 'canceled' && fromInvoice && !!event.receipt
    if (finished(a.state) && !lateReceipt) return ignored
    if (lateReceipt)
      check(a.subscription === sub && a.customer === customer && (!order || order === a.order_id),
        '账单与原订阅或客户不匹配。', 409)
    check(enabled(a), '支付配置已变化。', 409)
    if (fromCheckout) {
      check(session && (!a.session_id || session === a.session_id), '结账会话不匹配。', 409)
      if (event.expired) {
        return store.write(() => {
          if (store.seen(id)) return duplicate
          if (a.state === 'pending') store.clearOrder(a)
          store.recordEvent(id, now)
          return { received: true }
        })
      }
      if (!event.paid) return ignored
    }
    check(
      sub &&
        customer &&
        (!a.subscription || a.subscription === sub) &&
        (!a.customer || a.customer === customer),
      '订阅或客户不匹配。',
      409,
    )
    const details = await provider.subscription(a, sub, customer)
    return store.write(() => {
      if (store.seen(id)) return duplicate
      if (lateReceipt) {
        const current = store.row(a.tenant)
        check(current?.version === a.version && current.state === 'canceled' &&
          current.subscription === sub && current.customer === customer,
          '订阅已有变化，请重新核对账单。', 409)
      } else {
        apply(a, sub, customer, fromCheckout ? session : a.session_id, details)
      }
      if (event.receipt) {
        const receipt = event.receipt()
        const prior = store.receipt(receipt.id)
        check(
          !prior ||
            (prior.tenant === a.tenant &&
              prior.cents === receipt.cents &&
              prior.paid === receipt.paid),
          '账单归属或金额不一致。',
          409,
        )
        store.addReceipt(receipt.id, a.tenant, receipt.paid, receipt.cents)
      }
      store.recordEvent(id, now)
      return { received: true }
    })
  }
}
