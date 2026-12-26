import type { Company } from '../domain/office/model'
import { quote, type ModelRoute } from '../domain/employees/models'
import { log } from '../domain/office/journal'
import { money } from '../domain/organization/finance'
import { remaining } from './duty'

// What an operation does beyond reading. Each operation declares it in code
// next to its handler; a model never supplies or changes it. An operation
// without a declared effect is treated as needing the owner's confirmation.
//  - read: only looks something up.
//  - local: changes this company's own records and can be changed back.
//  - spend: calls a model inside the company allowance.
//  - external: sends something outside the company (mail, chat, GitHub,
//    payment, publishing, another account).
//  - delete: removes something or cannot be undone.
//  - authority: changes budgets, credentials, permissions or grants.
//  - approval: the owner's own acceptance, approval or return of a result.
export type Effect = 'read' | 'local' | 'spend' | 'external' | 'delete' | 'authority' | 'approval'

// Company-level answers the owner gave once. A restored or exported copy
// does not carry them. providers: destinations the owner agreed may receive
// work material. free: route aliases the owner marked as free or local, so a
// missing price is not treated as an unknown cost.
export type Autonomy = NonNullable<Company['autonomy']>

export type Spend = {
  // Budget target of the run, such as a goal project. Empty means company.
  target?: string
  // Upper bound of model calls for this run.
  turns: number
  // Routes that will receive material for this run.
  routes: ModelRoute[]
  // The gateway default alias. The service prices it with its default rate.
  defaultModel?: string
}

export type Reason =
  | { kind: 'external' | 'delete' | 'authority' | 'approval' | 'unknown' | 'ledger' | 'budget' | 'gesture'; text: string }
  // Not enough model calls left. raisable: the company allowance is what runs
  // short, so raising it from the card is enough; a project limit is not.
  | { kind: 'calls'; text: string; needed: number; left: number; raisable: boolean }
  | { kind: 'consent'; text: string; destination: string }
  | { kind: 'price'; text: string; route: string }

// Used only to decide whether to ask. The service reserves and enforces the
// real amount for every call, so this errs on the high side.
const callInput = 16384
const callOutput = 4096
export const maxRunCalls = 24

const effectReasons: Record<Exclude<Effect, 'read' | 'local' | 'spend'> | 'unknown', string> = {
  external: '会把内容发到公司以外',
  delete: '会删除内容，或做了就撤不回',
  authority: '会改动额度、凭据或员工权限',
  approval: '这是要你本人拍板的验收或批准',
  unknown: '这项操作默认需要你确认',
}

export function autonomyOf(c: Company): Autonomy {
  return validAutonomy(c.autonomy) ? c.autonomy : { providers: [], free: [] }
}

export function priceOf(c: Company, route: ModelRoute, defaultModel?: string) {
  return route.alias === defaultModel ? (c.duty?.ledger?.prices ?? route.prices) : route.prices
}

function spent(c: Company, target: string) {
  let amount = 0
  for (const r of c.duty?.ledger?.jobs ?? [])
    if (r.target === target && (r.called || r.reserved)) amount += r.actual ?? r.estimate ?? r.reserveUSD ?? 0
  return amount
}

function spendReasons(c: Company, spend: Spend): Reason[] {
  const ledger = c.duty?.ledger
  if (!ledger) return [{ kind: 'ledger', text: '还没读到公司额度，请先连接本机服务' }]
  const reasons: Reason[] = []
  const { providers, free } = autonomyOf(c)
  const target = spend.target || ''
  const calls = Math.max(1, Math.min(Math.floor(spend.turns) || 1, maxRunCalls))
  const left = remaining(c, target || undefined)
  if (left < calls) {
    const raisable = remaining(c) === left
    reasons.push({ kind: 'calls', needed: calls, left, raisable,
      text: '这次最多可能用 ' + calls + ' 次调用，' + (raisable ? '' : '项目') + '额度只剩 ' + left + ' 次' })
  }
  const routes = [...new Map(spend.routes.map((r) => [r.alias, r])).values()]
  for (const destination of new Set(routes.map((r) => r.destination)))
    if (!providers.includes(destination)) {
      const models = routes.filter((r) => r.destination === destination).map((r) => r.model)
      reasons.push({
        kind: 'consent',
        destination,
        text: '资料会发给 ' + models.join('、') + '（' + destination + '），第一次需要你同意',
      })
    }
  const caps = [ledger.limits[''], target ? ledger.limits[target] : undefined]
  const capped = caps.some((cap) => cap?.usd != null)
  let perCall = 0
  for (const route of routes) {
    const prices = priceOf(c, route, spend.defaultModel)
    if (!prices) {
      // With a money cap the service refuses an unpriced call, so marking the
      // route free would not help. Say so instead of offering it.
      if (capped)
        reasons.push({ kind: 'budget', text: '已设金额上限，但 ' + route.model + ' 没有单价，无法预估费用' })
      else if (!free.includes(route.alias))
        reasons.push({ kind: 'price', route: route.alias, text: route.model + ' 没有配置单价，费用未知' })
      continue
    }
    perCall = Math.max(perCall, quote({ ...route, prices }, callInput, callOutput) ?? 0)
  }
  if (capped) {
    if (ledger.totals.unknown > 0)
      reasons.push({ kind: 'budget', text: '已有未核实金额的调用，暂时无法预估费用' })
    else if (perCall > 0) {
      const estimate = perCall * calls
      const company = ledger.limits['']?.usd
      const project = target ? ledger.limits[target]?.usd : undefined
      const room = Math.min(
        company == null ? Infinity : company - ledger.totals.amount,
        project == null ? Infinity : project - spent(c, target),
      )
      if (estimate > room)
        reasons.push({
          kind: 'budget',
          text: '预计最多 ' + money(estimate) + '，金额上限只剩 ' + money(Math.max(0, room)),
        })
    }
  }
  return reasons
}

// Decide whether a prepared step can run without asking. Budget and consent
// are only checked when the step calls a model, so a caller passes 'spend'
// only together with its Spend; without one it must pass undefined instead.
// An empty list means it runs.
export function needsConfirmation(
  c: Company,
  effects: readonly (Effect | undefined)[],
  spend?: Spend,
): Reason[] {
  const reasons: Reason[] = []
  for (const effect of effects) {
    const kind = effect === 'read' || effect === 'local' || effect === 'spend' ? undefined : (effect ?? 'unknown')
    if (kind && !reasons.some((r) => r.kind === kind)) reasons.push({ kind, text: effectReasons[kind] })
  }
  if (spend) reasons.push(...spendReasons(c, spend))
  return reasons
}

// Only consent and missing prices can be remembered; the rest are asked
// every time.
export const rememberable = (reason: Reason) => reason.kind === 'consent' || reason.kind === 'price'

export function rememberConsent(c: Company, destination: string) {
  const current = autonomyOf(c)
  if (current.providers.includes(destination)) return
  c.autonomy = { ...current, providers: [...current.providers, destination].slice(-16) }
  log(c, '已记住：工作资料可以发给 ' + destination)
}

export function rememberFree(c: Company, alias: string) {
  const current = autonomyOf(c)
  if (current.free.includes(alias)) return
  c.autonomy = { ...current, free: [...current.free, alias].slice(-32) }
  log(c, '已记住：' + alias + ' 按免费或本地模型处理')
}

export function forget(c: Company, item: { destination?: string; alias?: string }) {
  const current = autonomyOf(c)
  const next = {
    providers: current.providers.filter((d) => d !== item.destination),
    free: current.free.filter((a) => a !== item.alias),
  }
  if (next.providers.length + next.free.length === current.providers.length + current.free.length) return
  if (next.providers.length || next.free.length) c.autonomy = next
  else delete c.autonomy
  log(c, '已撤回：' + (item.destination ? '资料发给 ' + item.destination : item.alias + ' 按免费处理'))
}

export function validAutonomy(value: unknown): value is Autonomy {
  const v = value as Partial<Autonomy> | undefined
  const list = (a: unknown, max: number) =>
    Array.isArray(a) && a.length <= max && a.every((s) => typeof s === 'string' && s.length > 0 && s.length <= 256)
  return !!v && typeof v === 'object' && list(v.providers, 16) && list(v.free, 32)
}
