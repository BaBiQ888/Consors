import { profileOf, employee } from './agent'
import type { Company } from '../office/model'
import { log } from '../office/journal'

// The model selector stores a public alias. Provider paths and credentials
// never enter employee settings, exports or browser requests.
export type ModelRoute = {
  alias: string
  model: string
  destination: string
  prices: [number, number] | null
}

export function quote(route: ModelRoute, input: number, output: number) {
  if (
    !route.prices ||
    ![input, output].every((n) => Number.isSafeInteger(n) && n >= 0 && n <= 1e6) ||
    input + output === 0
  )
    return null
  return Math.ceil(input * route.prices[0] + output * route.prices[1])
}

export function economical(routes: ModelRoute[], input: number, output: number, exclude?: string) {
  let best: ModelRoute | undefined
  let lowest = Infinity
  for (const route of routes) {
    if (route.alias === exclude) continue
    const estimate = quote(route, input, output)
    if (estimate !== null && estimate < lowest) {
      best = route
      lowest = estimate
    }
  }
  return best
}

const inProgress = ['queued', 'budget', 'running', 'calling', 'designing']

export function busy(c: Company, owner: string) {
  const ledger = c.duty?.ledger
  return !!(
    ledger?.teams?.some((r) => r.members.includes(owner)) ||
    ledger?.jobs.some((r) => r.owner === owner && inProgress.includes(r.status))
  )
}

export function latest(c: Company, owner: string) {
  return c.duty?.ledger?.jobs
    .filter((r) => r.owner === owner && r.engine === 'model' && r.called)
    .sort((a, b) => b.called! - a.called!)[0]
}

// A stale module cannot re-enable a removed employee, change a local-only
// profile or clear a prompt/permission that has since changed.
export function approvalKey(c: Company, owner: string, next: string, routes: ModelRoute[]) {
  const person = employee(c, owner)
  const current = profileOf(person)
  const receipt = latest(c, owner)
  return JSON.stringify([
    c.id,
    owner,
    current,
    routes.find((r) => r.alias === (current.model || routes[0]?.alias)),
    next,
    routes.find((r) => r.alias === (next || routes[0]?.alias)),
    receipt?.id,
    receipt?.status,
  ])
}

export function switchModel(
  c: Company,
  owner: string,
  next: string,
  routes: ModelRoute[],
  approval: string,
) {
  const person = employee(c, owner)
  const profile = profileOf(person)
  if (profile.model === null) throw Error('仅限本地的员工需要先调整 AI 设置。')
  if (!routes.length || (next && !routes.some((r) => r.alias === next)))
    throw Error('请重新选择可用模型。')
  if (busy(c, owner)) throw Error('请先停止或完成该员工的后台任务。')
  if (next === profile.model || approval !== approvalKey(c, owner, next, routes))
    throw Error('请重新核对本次调整和模型目的地。')
  person.agent = { ...profile, model: next }
  log(c, person.name + ' 更新了模型选择，' + (next || '跟随公司默认模型'))
}

// "The whole company uses this model": pin every employee who may call a
// model, so nobody keeps following a default that might not change. Local-only
// staff keep their permission boundary; busy staff keep their running work.
export function unifyPlan(c: Company, alias: string) {
  const changed: string[] = []
  const waiting: string[] = []
  const local: string[] = []
  for (const person of c.staff) {
    const profile = profileOf(person)
    if (profile.model === null) local.push(person.name)
    else if (profile.model === alias) continue
    else if (busy(c, person.id)) waiting.push(person.name)
    else changed.push(person.id)
  }
  return { changed, waiting, local }
}

export function unifyKey(c: Company, alias: string, routes: ModelRoute[]) {
  return JSON.stringify([
    c.id,
    alias,
    routes.find((r) => r.alias === alias),
    c.staff.map((s) => [s.id, profileOf(s).model, busy(c, s.id)]),
  ])
}

export function unifyModel(c: Company, alias: string, routes: ModelRoute[], approval: string) {
  if (!routes.some((r) => r.alias === alias)) throw Error('请重新选择可用模型。')
  if (approval !== unifyKey(c, alias, routes)) throw Error('员工或模型已变化，请重新核对。')
  const plan = unifyPlan(c, alias)
  for (const id of plan.changed) {
    const person = employee(c, id)
    person.agent = { ...profileOf(person), model: alias }
  }
  if (plan.changed.length) log(c, '全公司改用 ' + alias + '，共 ' + plan.changed.length + ' 人')
  return plan
}
