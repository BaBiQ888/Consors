import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { check, validId } from './validation.mjs'

const fields = new Set(['client', 'company', 'action', 'view', 'limit', 'cursor'])
const stale = '历史游标已失效，请刷新第一页。'
// Each summary has at most five 64-byte ASCII IDs, five non-negative
// safe integers and a boolean. Even after JSON framing, 50 summaries and
// a 108-byte cursor fit in 64 KiB without serializing every page twice.
function summary({ id, receipt }) {
  const r = JSON.parse(receipt)
  if (!validId(id) || !validId(r.status) || !Number.isSafeInteger(r.updated) || r.updated < 0)
    throw Error('账本回执字段无效')
  const job = { id, status: r.status, updated: r.updated }
  for (const key of ['owner', 'target', 'kind']) if (validId(r[key])) job[key] = r[key]
  if (typeof r.reserved === 'boolean') job.reserved = r.reserved
  for (const key of ['called', 'actual', 'estimate', 'reserveUSD'])
    if (Number.isSafeInteger(r[key]) && r[key] >= 0) job[key] = r[key]
  for (const key of ['estimate', 'reserveUSD']) if (r[key] === null) job[key] = null
  return job
}

export function openHistory(ledger) {
  // The client only sees an ID already present in its response, never the
  // database-wide rowid. No cursor registry or per-reader snapshot is needed.
  const key = randomBytes(32)
  const cursorFor = (space, id) =>
    id +
    '.' +
    createHmac('sha256', key)
      .update(space + ':' + id)
      .digest('base64url')

  return (space, data) => {
    check(
      data.action === 'sync' && Object.keys(data).every((key) => fields.has(key)),
      '历史查询只支持只读翻页。',
    )
    const { limit = 20, cursor } = data
    check(Number.isInteger(limit) && limit >= 1 && limit <= 50, '每页请查询 1 至 50 条记录。')
    let before
    if (cursor !== undefined) {
      check(typeof cursor === 'string' && /^[\w-]{1,64}\.[\w-]{43}$/.test(cursor), stale)
      before = cursor.split('.', 1)[0]
      check(timingSafeEqual(Buffer.from(cursor), Buffer.from(cursorFor(space, before))), stale)
    }
    const rows = ledger.historyPage(space, before, limit + 1)
    check(rows, stale)
    const jobs = []
    for (const row of rows) {
      if (jobs.length === limit) return { jobs, nextCursor: cursorFor(space, jobs.at(-1).id) }
      jobs.push(summary(row))
    }
    return { jobs, nextCursor: null }
  }
}
