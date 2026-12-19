import { kinds, phases, type Receipt } from '../../../../shared/application/duty'
import { requestDutyHistory } from '../../../infrastructure/transport/dutyHistory'

export const pageSize = 20

// Local approvals and totals use the complete reconciled snapshot. Only the
// visible page gets a new array. Keep the existing budget-first work order.
export function briefPage(
  all: Receipt[],
  costs: boolean,
  target: string,
  person: string,
  page: number,
) {
  let waiting = 0,
    total = 0,
    billed = 0,
    actual = 0,
    estimated = 0,
    unknown = 0
  const matches = (r: Receipt) =>
    (!target || r.target === target) &&
    (!person || r.owner === person || r.designer === person || r.team?.includes(person))
  for (const r of all) {
    if (r.status === 'budget') waiting++
    if (costs && !matches(r)) continue
    total++
    if (!costs || !r.called || (person && person !== r.owner)) continue
    billed++
    if (r.actual != null) actual += r.actual
    else if (r.estimate != null) estimated += r.estimate
    else unknown++
  }
  const last = Math.max(0, Math.ceil(total / pageSize) - 1)
  const current = Math.min(last, page)
  const start = current * pageSize
  const jobs: Receipt[] = []
  let budgetIndex = 0,
    normalIndex = costs ? 0 : waiting
  for (const r of all) {
    if (costs && !matches(r)) continue
    const index = !costs && r.status === 'budget' ? budgetIndex++ : normalIndex++
    if (index >= start && index < start + pageSize) jobs[index - start] = r
  }
  return { current, last, total, waiting, jobs, billed, actual, estimated, unknown }
}

type Summary = Pick<
  Receipt,
  'id' | 'status' | 'updated' | 'called' | 'reserved' | 'actual' | 'estimate' | 'reserveUSD'
> &
  Partial<Pick<Receipt, 'kind' | 'owner' | 'target'>>
export type HistoryPage = { jobs: Summary[]; nextCursor: string | null }

const isRecord = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v)
const number = (v: unknown) => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0
function isSummary(v: unknown): v is Summary {
  return (
    isRecord(v) &&
    typeof v.id === 'string' &&
    !!v.id &&
    typeof v.status === 'string' &&
    Object.hasOwn(phases, v.status) &&
    number(v.updated) &&
    (v.kind === undefined || (typeof v.kind === 'string' && Object.hasOwn(kinds, v.kind))) &&
    (v.owner === undefined || typeof v.owner === 'string') &&
    (v.target === undefined || typeof v.target === 'string') &&
    (v.called === undefined || number(v.called)) &&
    (v.reserved === undefined || typeof v.reserved === 'boolean') &&
    (v.actual === undefined || number(v.actual)) &&
    (v.estimate == null || number(v.estimate)) &&
    (v.reserveUSD == null || number(v.reserveUSD))
  )
}

export async function historyPage(
  company: string,
  cursor: string | undefined,
  signal: AbortSignal,
): Promise<HistoryPage> {
  const page: unknown = await requestDutyHistory(company, pageSize, cursor, signal)
  if (
    !isRecord(page) ||
    !Array.isArray(page.jobs) ||
    page.jobs.length > pageSize ||
    !page.jobs.every(isSummary) ||
    new Set(page.jobs.map((r) => r.id)).size !== page.jobs.length ||
    (page.nextCursor !== null &&
      (typeof page.nextCursor !== 'string' ||
        !page.nextCursor ||
        page.nextCursor.length > 108 ||
        page.nextCursor === cursor ||
        !page.jobs.length))
  )
    throw Error('回执分页格式不匹配，请确认本机服务版本后刷新。')
  // Do not keep unexpected response fields such as check points or deliveries.
  const jobs = page.jobs.map(
    ({
      id,
      status,
      updated,
      kind,
      owner,
      target,
      called,
      reserved,
      actual,
      estimate,
      reserveUSD,
    }) => ({
      id,
      status,
      updated,
      kind,
      owner,
      target,
      called,
      reserved,
      actual,
      estimate,
      reserveUSD,
    }),
  )
  return { jobs, nextCursor: page.nextCursor }
}
