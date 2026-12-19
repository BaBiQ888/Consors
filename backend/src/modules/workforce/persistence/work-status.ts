import type { Database } from '../../../infrastructure/storage/database.ts'
import type { WorkStatus, Position } from '../domain/receipt.ts'
import { postgresStatusQuery } from './postgres.ts'

// Both filters use the same seek order. A single indexed expression lets
// SQLite seek past the entire cursor, including ties at the same millisecond.
const field = (key: string) => `json_extract(receipt,'$.${key}')`
const status = field('status')
const updated = field('updated')
const kind = field('kind')
const cover = `(${kind}='article' AND (${status}='designing'
  OR (${status}='queued' AND checkpoint IS NOT NULL)))`
const actor = `CASE WHEN ${cover} THEN ${field('designer')} ELSE ${field('owner')} END`
const active = `${status} IN ('queued','running','calling','designing','budget','needsInput','uncertain')`
// 16 decimal digits cover [0, Number.MAX_SAFE_INTEGER]. The leading digit
// puts active work first, and id retains its exact binary ascending order.
const sortKey = (isActive: string, time: string, id: string) =>
  `printf('%d%016d%s',1-(${isActive}),${Number.MAX_SAFE_INTEGER}-(${time}),${id})`
const position = sortKey(active, updated, 'id')
const visible = `${field('harness')} IS NOT 1 AND ${field('owner')} IS NOT NULL`

export function indexWorkStatus(db: Database) {
  db.exec(`
    CREATE INDEX IF NOT EXISTS duty_work_position ON runs(space,${position}) WHERE ${visible};
    CREATE INDEX IF NOT EXISTS duty_owner_position ON runs(space,${actor},${position}) WHERE ${visible};
  `)
}

export function workStatusQuery(filtered: boolean, continuing: boolean) {
  const index = filtered ? 'duty_owner_position' : 'duty_work_position'
  return `SELECT id, ${actor} AS owner, ${status} AS status, ${updated} AS updated,
      ${field('target')} AS target,
      CASE WHEN ${field('teamRun')} IS NOT NULL THEN 'team'
           WHEN json_type(receipt,'$.cycle')='object' THEN 'schedule'
           WHEN ${cover} THEN 'cover' ELSE ${kind} END AS kind
    FROM runs INDEXED BY ${index} WHERE space=? AND ${visible}
      ${filtered ? 'AND ' + actor + '=?' : ''}
      ${continuing ? 'AND ' + position + '>' + sortKey('?', '?', '?') : ''}
    ORDER BY ${position} LIMIT ?`
}

export function workStatusPage(db: Database) {
  const query = db.dialect === 'postgres' ? postgresStatusQuery : workStatusQuery
  const prepare = (filtered: boolean) => [
    db.prepare<WorkStatus>(query(filtered, false)),
    db.prepare<WorkStatus>(query(filtered, true)),
  ] as const
  const company = prepare(false)
  const employee = prepare(true)
  return (space: string, owner: string | undefined, limit: number, before?: Position) => {
    const args = owner === undefined ? [space] : [space, owner]
    const [first, older] = owner === undefined ? company : employee
    if (!before) return first.all(...args, limit)
    return older.all(...args, before.active, before.updated, before.id, limit)
  }
}
