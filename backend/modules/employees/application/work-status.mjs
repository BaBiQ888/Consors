import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { code, check } from '../domain/orders.mjs'
import { hash } from '../domain/turns.mjs'
import { describeWork, compareWork, workPosition } from '../domain/work-status.mjs'

const allowed = new Set(['op', 'client', 'company', 'owner', 'limit', 'ifRevision', 'cursor'])
const stale = '工作状态或筛选条件已变化，请刷新第一页。'

// One signed continuation per page, no per-reader registry. Store the last
// consumed key of each stream, never advance past an unreturned row.
export function workStatusReader(store, duty) {
  const secret = randomBytes(32)
  const sign = (body) => createHmac('sha256', secret).update(body).digest('base64url')
  function encode(value) {
    const body = Buffer.from(JSON.stringify(value)).toString('base64url')
    return body + '.' + sign(body)
  }
  function resume(cursor, revision) {
    if (cursor === undefined) return {}
    check(
      typeof cursor === 'string' && cursor.length <= 768 && /^[\w-]+\.[\w-]{43}$/.test(cursor),
      stale,
    )
    const [body, mac] = cursor.split('.')
    check(timingSafeEqual(Buffer.from(sign(body)), Buffer.from(mac)), stale)
    const data = JSON.parse(Buffer.from(body, 'base64url'))
    check(data.revision === revision, stale)
    return data.positions
  }
  return (key, d) => {
    const { client, company, owner, limit = 20, ifRevision, cursor } = d
    check(
      Object.keys(d).every((k) => allowed.has(k)) &&
        (owner === undefined || code(owner)) &&
        Number.isSafeInteger(limit) &&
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
    const a = duty.workStatusRevision(query)
    const b = store.workStatusRevision(key)
    const revision = hash([1, key, owner, limit, a, b])
    const base = { version: 1, revision }
    if (ifRevision === revision) return { ...base, unchanged: true }
    const positions = resume(cursor, revision)
    // Synchronous reads from the two stores owned by this process. Neither
    // read acknowledges a delivery or calls the original full-board API.
    const tickets = duty.workStatus({ ...query, before: positions.duty })
    const orders = store.workStatus(key, { owner, limit: limit + 1, before: positions.harness })
    check(tickets.revision === a && orders.revision === b, stale)
    const merged = [
      ...tickets.items.map((row) => describeWork('duty', row)),
      ...orders.items.map((row) => describeWork('harness', row)),
    ].sort(compareWork)
    const items = merged.slice(0, limit)
    for (const row of items) {
      check(!owner || row.owner === owner, '员工状态不匹配。')
      positions[row.source] = workPosition(row)
    }
    const more = merged.length > limit
    return { ...base, items, more, nextCursor: more ? encode({ revision, positions }) : null }
  }
}
