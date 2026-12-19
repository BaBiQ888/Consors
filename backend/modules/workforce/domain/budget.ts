import type { Receipt, Usage } from './receipt.ts'

export interface Limit {
  calls: number
  usd: number | null
}
export interface Totals {
  used: number
  held: number
  amount: number
  unknown: number
}
export type Prices = [number, number] | null
// Monetary values are integer microdollars. Only a provider request consumes
// the hard call budget. Unknown bills keep their estimated reservation.
function cost(prices: Prices, usage?: Usage) {
  if (!prices || usage?.input == null || usage?.output == null) return null
  return Math.ceil(prices[0] * usage.input + prices[1] * usage.output)
}
function totals(rows: readonly Receipt[]): Totals {
  const budget = { used: 0, held: 0, amount: 0, unknown: 0 }
  for (const r of rows) {
    if (r.called) budget.used++
    if (r.reserved) budget.held++
    if (r.called || r.reserved) {
      const amount = r.actual ?? r.estimate ?? r.reserveUSD
      if (amount == null) budget.unknown++
      else budget.amount += amount
    }
  }
  return budget
}
const defaultLimit: Limit = { calls: 0, usd: null }
export { cost, totals, defaultLimit }


export function budgetIssue(target: string, r: Receipt, cap: Limit, t: Totals) {
  if (t.used + t.held + (r.reserved ? 0 : 1) > cap.calls)
    return (target ? '项目' : '公司') + '调用额度已用完，尚未发送资料。'
  if (cap.usd !== null) {
    if (r.reserveUSD == null || t.unknown) return '有未知费用或单价未配置，无法预估本次金额。'
    if (t.amount + (r.reserved ? 0 : r.reserveUSD) > cap.usd)
      return (target ? '项目' : '公司') + '剩余预算不足以预留本次费用。'
  }
}
