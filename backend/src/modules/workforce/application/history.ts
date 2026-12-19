import type { Ledger } from '../ports.ts'
import type { RunRow } from '../contracts.ts'
import type { Receipt } from '../domain/receipt.ts'
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { check, validId } from './validation.ts'

const fields = new Set(['client', 'company', 'action', 'view', 'limit', 'cursor'])
const stale = '历史游标已失效，请刷新第一页。'
// Each summary has at most five 64-byte ASCII IDs, five non-negative
// safe integers and a boolean. Even after JSON framing, 50 summaries and
// a 108-byte cursor fit in 64 KiB without serializing every page twice.
type Summary = Pick<Receipt, 'id' | 'status' | 'updated'> &
  Partial<Pick<Receipt, 'owner' | 'target' | 'kind' | 'reserved' | 'called' | 'actual' | 'estimate' | 'reserveUSD'>>

function summary({ id, receipt }: Pick<RunRow, 'id' | 'receipt'>) {
  const r: Receipt = JSON.parse(receipt)
  if (!validId(id) || !validId(r.status) || !Number.isSafeInteger(r.updated) || r.updated < 0)
    throw Error('账本回执字段无效')
  const job: Summary = { id, status: r.status, updated: r.updated }
  if (validId(r.owner)) job.owner = r.owner
  if (validId(r.target)) job.target = r.target
  if (validId(r.kind)) job.kind = r.kind
  if (typeof r.reserved === 'boolean') job.reserved = r.reserved
  for (const key of ['called', 'actual', 'estimate', 'reserveUSD'] as const) {
    const value = r[key]
    if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) job[key] = value
  }
  for (const key of ['estimate', 'reserveUSD'] as const) if (r[key] === null) job[key] = null
  return job
}

export function openHistory(ledger: Pick<Ledger, 'historyPage'>) {
  // The client only sees an ID already present in its response, never the
  // database-wide rowid. No cursor registry or per-reader snapshot is needed.
  const key = randomBytes(32)
  const cursorFor = (space: string, id: string) =>
    id +
    '.' +
    createHmac('sha256', key)
      .update(space + ':' + id)
      .digest('base64url')

  return (space: string, data: Record<string, unknown>) => {
    check(
      data.action === 'sync' && Object.keys(data).every((key) => fields.has(key)),
      '历史查询只支持只读翻页。',
    )
    const { limit = 20, cursor } = data
    check(typeof limit === 'number' && Number.isInteger(limit) && limit >= 1 && limit <= 50, '每页请查询 1 至 50 条记录。')
    let before: string | undefined
    if (cursor !== undefined) {
      check(typeof cursor === 'string' && /^[\w-]{1,64}\.[\w-]{43}$/.test(cursor), stale)
      before = cursor.split('.', 1)[0]!
      check(timingSafeEqual(Buffer.from(cursor), Buffer.from(cursorFor(space, before))), stale)
    }
    const rows = ledger.historyPage(space, before, limit + 1)
    check(rows, stale)
    const jobs: Summary[] = []
    for (const row of rows) {
      if (jobs.length === limit) return { jobs, nextCursor: cursorFor(space, jobs.at(-1)!.id) }
      jobs.push(summary(row))
    }
    return { jobs, nextCursor: null }
  }
}
