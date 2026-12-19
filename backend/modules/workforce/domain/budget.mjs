// Monetary values are integer microdollars. Only a provider request consumes
// the hard call budget. Unknown bills keep their estimated reservation.
function cost(prices, usage) {
  if (!prices || usage?.input == null || usage?.output == null) return null
  return Math.ceil(prices[0] * usage.input + prices[1] * usage.output)
}
function totals(rows) {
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
const defaultLimit = { calls: 0, usd: null }
export { cost, totals, defaultLimit }
