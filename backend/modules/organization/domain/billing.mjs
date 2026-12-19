export const plan = Object.freeze({ base: 400, included: 100, extra: 6 })
export const retryWindow = 23 * 3600000
export const day = 86400000
export const identifier = (s) => typeof s === 'string' && /^[a-zA-Z0-9_.:-]{1,128}$/.test(s)
export const period = (ms) => new Date(ms).toISOString().slice(0, 7)
export function check(ok, message = '请核对账单操作和参数。', status = 400) {
  if (!ok) throw Object.assign(Error(message), { name: 'CloudError', status })
}
export const finished = (status) => ['canceled', 'incomplete_expired'].includes(status)
export function active(a, now) {
  return a.state === 'active' && a.starts <= now && now < a.ends
}

export function quoteFor(a, now, cycleUnits) {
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
