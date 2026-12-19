import type { Ledger, Changes } from '../ports.ts'
import type { WorkStatus } from '../domain/receipt.ts'
import type { StatusQuery } from '../contracts.ts'
import { check, validId } from './validation.ts'

const time = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
const kinds = new Set([
  'private',
  'agent',
  'audit',
  'reply',
  'revision',
  'article',
  'cover',
  'mission',
  'delegate',
  'team',
  'schedule',
])
const phases = new Set([
  'queued',
  'running',
  'calling',
  'designing',
  'budget',
  'needsInput',
  'uncertain',
  'done',
  'failed',
  'cancelled',
])

function summary({ id, owner, kind, status, updated, target }: WorkStatus) {
  check(
    validId(id) && validId(owner) && kinds.has(kind) && phases.has(status) && time(updated),
    '工作回执字段无效，请先核对值班账本。',
  )
  return { id, owner, kind, status, updated, ...(validId(target) ? { target } : {}) }
}

// Internal read port only. Querying status must never run a duty command,
// attach pending deliveries, or acknowledge a separate interactive request.
export function openWorkStatus(ledger: Pick<Ledger, 'workStatusPage'>, changes: Changes, digest: (s: string) => string) {
  function scope({ client, company, owner, limit, before }: Partial<StatusQuery> = {}) {
    check(
      typeof client === 'string' &&
        /^[a-f0-9]{48}$/.test(client) &&
        validId(company) &&
        (owner === undefined || validId(owner)) &&
        typeof limit === 'number' && Number.isInteger(limit) &&
        limit >= 1 &&
        limit <= 51,
      '请核对公司、员工和工作状态条数。',
    )
    if (before !== undefined) {
      check(
        before &&
          (before.active === 1 || before.active === 0) &&
          time(before.updated) &&
          validId(before.id),
        '工作状态游标无效，请刷新。',
      )
    }
    const space = digest(client + '|' + company)
    const revision = digest(
      JSON.stringify([changes.generation, space, changes.revision(space), owner, limit]),
    )
    return { space, revision, owner, limit, before }
  }
  return {
    workStatusRevision: (query: StatusQuery) => scope(query).revision,
    workStatus(query: StatusQuery) {
      const { space, revision, owner, limit, before } = scope(query)
      const rows = ledger.workStatusPage(space, owner, limit, before)
      return { revision, items: rows.map(summary) }
    },
  }
}
