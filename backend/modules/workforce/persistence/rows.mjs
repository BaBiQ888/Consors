import { nextTeam } from './postgres.mjs'

export function beginWork(db) {
  db.exec(db.dialect === 'postgres' ? 'BEGIN' : 'BEGIN IMMEDIATE')
}

// Only schema constants are interpolated. The remote adapter fetches bounded
// pages, even when the legacy sync protocol still needs the entire result.
export function orderedRows(db, table, columns, { key = 'rowid', filter = '', desc = false } = {}) {
  const source = `FROM ${table} WHERE space=?${filter ? ' AND ' + filter : ''}`
  const order = `ORDER BY ${key} ${desc ? 'DESC' : 'ASC'}`
  if (db.dialect !== 'postgres') {
    const rows = db.prepare(`SELECT ${columns} ${source} ${order}`)
    return (space) => rows.iterate(space)
  }
  const read = `SELECT ${columns},${key} AS cursor_key ${source}`
  const first = db.prepare(`${read} ${order} LIMIT 128`)
  const next = db.prepare(`${read} AND ${key} ${desc ? '<' : '>'} ? ${order} LIMIT 128`)
  return function* rows(space) {
    let page = first.all(space)
    for (;;) {
      yield* page
      if (page.length < 128) return
      page = next.all(space, page.at(-1).cursor_key)
    }
  }
}

export function deliveryIds(db) {
  if (db.dialect === 'postgres')
    return orderedRows(db, 'runs', 'id', {
      filter: "result IS NOT NULL AND receipt::jsonb->>'cycle' IS NOT NULL",
    })
  // Without statistics SQLite may choose duty_history and read every receipt.
  const rows = db.prepare(
    "SELECT id FROM runs INDEXED BY duty_delivery WHERE space=? AND result IS NOT NULL AND json_extract(receipt,'$.cycle') IS NOT NULL",
  )
  return (space) => rows.iterate(space)
}

export function dueRows(db) {
  // Pages are materialized before any callbacks mutate the schedule table.
  // A busy plan can keep the same due time without starving later rows.
  const read =
    'SELECT rowid,space,id,plan,source,next FROM schedules WHERE next IS NOT NULL AND next<=?'
  if (db.dialect !== 'postgres') {
    db.exec(`CREATE TABLE IF NOT EXISTS schedules (
      space TEXT NOT NULL, id TEXT NOT NULL, plan TEXT, source TEXT, next INTEGER,
      PRIMARY KEY(space,id));
      CREATE INDEX IF NOT EXISTS schedules_due ON schedules(next) WHERE next IS NOT NULL;
      CREATE TABLE IF NOT EXISTS watch_checks (
      space TEXT NOT NULL, id TEXT NOT NULL, mark TEXT NOT NULL, PRIMARY KEY(space,id));`)
  }
  const first = db.prepare(read + ' ORDER BY next,rowid LIMIT 128')
  const next = db.prepare(read + ' AND (next,rowid)>(?,?) ORDER BY next,rowid LIMIT 128')
  return function* due(now) {
    let page = first.all(now)
    for (;;) {
      yield* page
      if (page.length < 128) return
      const last = page.at(-1)
      page = next.all(now, last.next, last.rowid)
    }
  }
}

export function teamRows(db) {
  const postgres = db.dialect === 'postgres'
  if (!postgres) {
    db.exec(`CREATE TABLE IF NOT EXISTS team_runs (
      space TEXT NOT NULL, id TEXT NOT NULL, input TEXT, summary TEXT, slots TEXT, delivery TEXT, binding TEXT,
      PRIMARY KEY(space,id));
      CREATE INDEX IF NOT EXISTS team_live ON team_runs(space) WHERE input IS NOT NULL;
      CREATE INDEX IF NOT EXISTS team_ready ON team_runs(json_extract(summary,'$.status')) WHERE input IS NOT NULL;`)
  }
  const next = db.prepare(
    postgres
      ? nextTeam
      : `SELECT * FROM team_runs
    WHERE input IS NOT NULL AND json_extract(summary,'$.status')='running'
      AND space || ':' || id NOT IN (SELECT value FROM json_each(?))
    ORDER BY rowid LIMIT 1`,
  )
  const delivered = orderedRows(db, 'team_runs', 'delivery', { filter: 'delivery IS NOT NULL' })
  const summaries = orderedRows(db, 'team_runs', 'summary', { filter: 'input IS NOT NULL' })
  return { next, delivered, summaries }
}
