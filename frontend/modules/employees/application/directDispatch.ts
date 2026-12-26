import type { Company } from '../../../../shared/domain/office/model'
import type { ModelRoute } from '../../../../shared/domain/employees/models'
import type { Command } from '../../../../shared/application/duty'
import { entryBudgetTarget } from '../../../../shared/contracts/work-status'
import { needsConfirmation, type Reason } from '../../../../shared/application/autonomy'
import { gateway } from './pi'
import { pendingId } from '../hooks/entryConsent'
import { dispatchCompanyWork, workSource } from './companyOrders'
import { autonomousTurnLimit } from './executionPolicy'
import type { Assignment } from './companyTools'

// The owner already chose the employee and wrote the goal, so the page sends
// the order itself instead of asking the assistant to plan it again. The order
// carries the same origin, version and pending marker as the authorization
// form, and only the tools the employee keeps selected. Memory and experience
// still need the form, because each needs its own grant.
function routesFor(c: Company, ids: string[]) {
  const routes: ModelRoute[] = []
  for (const id of ids) {
    const person = c.staff.find(s => s.id === id)
    const model = person && gateway(person, 'autonomous')
    const route = model?.routes.find(r => r.alias === model.model)
    if (!route) return { missing: person?.name ?? '参与人' }
    routes.push(route)
  }
  return { routes }
}

export async function checkDispatch(c: Company, work: Assignment): Promise<Reason[]> {
  const found = routesFor(c, [work.owner, ...work.members ?? []])
  if ('missing' in found) return [{ kind: 'unknown', text: '没有读到' + found.missing + '的模型线路' }]
  const { origin, scope } = await workSource(c, work)
  if (pendingId(scope)) throw Error('上一单的接单结果还没核对，请先点「核对派工」查看。')
  return needsConfirmation(c, [], {
    target: entryBudgetTarget(origin), turns: work.limit ?? autonomousTurnLimit,
    routes: found.routes, defaultModel: gateway()?.model,
  })
}

// The pending marker the authorization form also reads for this employee.
export const privatePending = (c: Company, owner: string) =>
  pendingId(JSON.stringify([c.id, 'private', owner, undefined]))

export function sendDispatch(c: Company, work: Assignment, current: () => boolean) {
  return dispatchCompanyWork(c, work, AbortSignal.timeout(15000), current)
}

// An owner's click. The next cap starts from the larger of the current cap
// and what is already used or reserved, so the added calls are really free.
export async function raiseAllowance(c: Company, request: (command: Command) => Promise<boolean>, calls: number) {
  const ledger = c.duty?.ledger
  const cap = ledger?.limits['']
  if (!ledger || !cap) return false
  const next = Math.min(100000, Math.max(cap.calls, ledger.totals.used + ledger.totals.held) + calls)
  return request({ action: 'limit', target: '', calls: next, usd: cap.usd })
}
