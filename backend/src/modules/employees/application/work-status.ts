import type { WorkIdentity } from '../../runtime/kernel.ts'
import { spaceOf } from './sessions.ts'
import type { DutyPort } from '../model-ports.ts'
import type { EmployeeStore } from './employee-store.ts'
import type { EmployeeCommand } from './ports.ts'
import { record } from '../../../../../shared/contracts/agent-runtime.ts'
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { code, check } from '../domain/orders.ts'
import { hash } from '../domain/turns.ts'
import { describeWork, compareWork, workPosition } from '../domain/work-status.ts'

const allowed = new Set(['op', 'client', 'company', 'owner', 'limit', 'ifRevision', 'cursor', 'attention'])
const stale = '工作状态或筛选条件已变化，请刷新第一页。'

// One signed continuation per page, no per-reader registry. Store the last
// consumed key of each stream, never advance past an unreturned row.
interface Position { active: 0 | 1; updated: number; id: string }
type Positions = Partial<Record<'duty' | 'harness', Position>>
function position(value: unknown): value is Position | undefined {
  return value === undefined || (record(value) && (value.active === 0 || value.active === 1) &&
    typeof value.updated === 'number' && Number.isSafeInteger(value.updated) && code(value.id))
}

export function workStatusReader(
  store: Pick<EmployeeStore, 'workStatus'> & Partial<Pick<EmployeeStore, 'workStatusRevision'>>,
  duty?: Pick<DutyPort, 'workStatusRevision' | 'workStatus'>,
  correlate?: (job: WorkIdentity) => string,
) {
  const secret = randomBytes(32)
  // Correlation is local to a process. Expire old status pages on restart.
  const epoch = correlate ? randomBytes(16).toString('hex') : undefined
  const sign = (body: string) => createHmac('sha256', secret).update(body).digest('base64url')
  function encode(value: { revision: string; positions: Positions }) {
    const body = Buffer.from(JSON.stringify(value)).toString('base64url')
    return body + '.' + sign(body)
  }
  function resume(cursor: unknown, revision: string): Positions {
    if (cursor === undefined) return {}
    check(
      typeof cursor === 'string' && cursor.length <= 768 && /^[\w-]+\.[\w-]{43}$/.test(cursor),
      stale,
    )
    const [body, mac] = cursor.split('.')
    check(body && mac && timingSafeEqual(Buffer.from(sign(body)), Buffer.from(mac)), stale)
    const data: unknown = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'))
    check(record(data) && data.revision === revision && record(data.positions), stale)
    const { duty, harness } = data.positions
    check(position(duty) && position(harness), stale)
    return { duty, harness }
  }
  return (key: string, d: EmployeeCommand) => {
    const { client, company, owner, limit = 20, ifRevision, cursor, attention } = d
    check(
      Object.keys(d).every((k) => allowed.has(k)) &&
        (attention === undefined || (attention === true && owner === undefined)) &&
        (owner === undefined || code(owner)) &&
        typeof limit === 'number' && Number.isSafeInteger(limit) &&
        limit >= 1 &&
        limit <= 50 &&
        (ifRevision === undefined ||
          (cursor === undefined &&
            typeof ifRevision === 'string' &&
            /^[a-f0-9]{64}$/.test(ifRevision))),
      '请核对工作状态筛选、版本和页大小。',
    )
    check(store.workStatusRevision && duty?.workStatusRevision, '当前服务暂不支持统一工作状态。')
    const query = { client, company, owner, limit: limit + 1 }
    const a = attention ? 'attention' : duty.workStatusRevision(query)
    const b = store.workStatusRevision(key)
    const revision = hash([1, key, owner, limit, a, b, ...(epoch ? [epoch] : [])])
    const base = { version: 1, revision }
    if (ifRevision === revision) return { ...base, unchanged: true }
    const positions = resume(cursor, revision)
    // Synchronous reads from the two stores owned by this process. Neither
    // read acknowledges a delivery or calls the original full-board API.
    const tickets = attention ? { revision: a, items: [] } : duty.workStatus({ ...query, before: positions.duty })
    const orders = store.workStatus(key, { owner, limit: limit + 1, before: positions.harness, ...(attention ? { attention: true } : {}) })
    check(tickets.revision === a && orders.revision === b, stale)
    const merged = [
      ...tickets.items.map((row) => describeWork('duty', row)),
      ...orders.items.map((row) => describeWork('harness', row)),
    ].sort(compareWork)
    const items = merged.slice(0, limit)
    const space = correlate ? spaceOf(key) : undefined
    for (const row of items) {
      check(!owner || row.owner === owner, '员工状态不匹配。')
      positions[row.source] = workPosition(row)
      if (space && correlate) row.trace = correlate({ space, source: row.source, owner: row.owner, id: row.id })
    }
    const more = merged.length > limit
    return { ...base, items, more, nextCursor: more ? encode({ revision, positions }) : null }
  }
}
