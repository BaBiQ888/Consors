export type BillingPlan = { base: number; included: number; extra: number }
export const defaultBillingPlan: BillingPlan = { base: 400, included: 100, extra: 6 }
export const billStateLabels = {
  trial: '免费试用',
  expired: '试用结束',
  pending: '待完成结账',
  active: '订阅生效',
  renewal: '等待续期确认',
  past_due: '付款逾期',
  unpaid: '未付款',
  paused: '订阅已暂停',
  incomplete: '首笔付款待确认',
  incomplete_expired: '订单已失效',
  canceled: '订阅已结束',
  trialing: '平台试用中',
}
export type BillingStatement = {
  tenant: string
  status: keyof typeof billStateLabels
  mode: 'off' | 'test' | 'live'
  plan: BillingPlan
  units: number
  period: string
  trialEnds: number
  starts: number | null
  ends: number | null
  cancelAtEnd: boolean
  estimateCents: number
  cycleUnits: number
  pending: number
  ready: number
  revision: number
  quote: string
  receipts: { paid: number; cents: number }[]
  history: { period: string; units: number; excessCents: number; sent: number }[]
}
export const formatUsd = (cents: number) => '$' + (cents / 100).toFixed(2)
export function estimateBill(raw: string, plan: BillingPlan = defaultBillingPlan) {
  if (!/^\d{1,8}$/.test(raw)) return
  const units = Number(raw)
  const over = Math.max(0, units - plan.included)
  return { units, over, cents: plan.base + over * plan.extra }
}
export function billCsv(bill: BillingStatement) {
  // Omit tenant identities, provider identifiers, task content, and links.
  return (
    [
      '月份(UTC),成功任务数,超额估算(美分),已上报数',
      ...bill.history.map((h) => {
        if (
          !/^\d{4}-\d\d$/.test(h.period) ||
          ![h.units, h.excessCents, h.sent].every((n) => Number.isSafeInteger(n) && n >= 0)
        )
          throw Error('请先刷新账单。')
        return [h.period, h.units, h.excessCents, h.sent].join(',')
      }),
    ].join('\r\n') + '\r\n'
  )
}
export function hostedCheckoutUrl(url: string) {
  const target = new URL(url)
  if (
    target.origin !== 'https://checkout.stripe.com' ||
    target.username ||
    target.password ||
    !target.pathname.startsWith('/c/pay/')
  )
    throw Error('无法核对结账网址，请联系管理员。')
  return target.href
}
