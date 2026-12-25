import { checkSQLite, markSQLite } from '../../../infrastructure/storage/sqlite-version.ts'
import { sqliteDatabase, type Database, type SqliteDatabase } from '../../../infrastructure/storage/database.ts'
import type { Checkpoint, Delivery } from '../../../generated/worker.js'
import type { RunRow, ActiveRow, PendingRow, DeliveredReceipt, AuthorizedTicket } from '../contracts.ts'
import type { Receipt, Phase, Cancellation } from '../domain/receipt.ts'
import type { Limit } from '../domain/budget.ts'
import { scheduleRepository, teamRepository } from './repositories.ts'

import { deliveryIds, orderedRows } from './rows.ts'
import { installDutyPostgres, interruptedRuns, nextRun, postgresGroups } from './postgres.ts'
import { indexWorkStatus, workStatusPage } from './work-status.ts'

type HistoryRow = Pick<RunRow, 'id' | 'receipt'>
type Interrupted = Pick<RunRow, 'space' | 'receipt'> & { rowid: number }
type Recoverable = Interrupted & { checkpoint: number | boolean; binding: string | null }
type Amounts = Record<'used' | 'held' | 'amount' | 'unknown', number | bigint>

import { randomUUID } from 'node:crypto'

// Build the same projection from pre-upgrade rows and from OLD / NEW in triggers.
// A charge contributes once to the company and once to its non-empty target.
// No call detail, prompt or delivery is copied into the projection.
function charges(source: string, sign: 1 | -1) {
  const row = source ? source + '.' : ''
  const field = (key: string) => `json_extract(${row}receipt,'$.${key}')`
  return `INSERT INTO duty_budget (space,target,used,held,amount,unknown)
    SELECT scope, CASE WHEN project THEN item ELSE '' END,
      ${sign} * called, ${sign} * reserved, ${sign} * coalesce(price,0), ${sign} * (price IS NULL)
    FROM (
      SELECT ${row}space AS scope, ${field('target')} AS item,
        CASE WHEN ${field('called')} THEN 1 ELSE 0 END AS called,
        CASE WHEN ${field('reserved')} THEN 1 ELSE 0 END AS reserved,
        coalesce(${field('actual')},${field('estimate')},${field('reserveUSD')}) AS price
      ${source ? '' : 'FROM runs'}
    ) CROSS JOIN (SELECT 0 AS project UNION ALL SELECT 1)
    WHERE (called OR reserved) AND (NOT project OR item <> '')
    ON CONFLICT(space,target) DO UPDATE SET used=used+excluded.used, held=held+excluded.held,
      amount=amount+excluded.amount, unknown=unknown+excluded.unknown; `
}

function initializeBudget(db: SqliteDatabase) {
  // Legacy REPLACE statements must run the DELETE trigger as well.
  db.exec(`CREATE TEMP TABLE duty_budget (
    space TEXT NOT NULL, target TEXT NOT NULL, used INTEGER, held INTEGER, amount INTEGER, unknown INTEGER,
    PRIMARY KEY(space,target)) WITHOUT ROWID;
    ${charges('', 1)}
    CREATE TEMP TRIGGER budget_insert AFTER INSERT ON runs BEGIN ${charges('NEW', 1)} END;
    CREATE TEMP TRIGGER budget_update AFTER UPDATE OF receipt,space ON runs BEGIN
      ${charges('OLD', -1)} ${charges('NEW', 1)}
    END;
    CREATE TEMP TRIGGER budget_delete AFTER DELETE ON runs BEGIN ${charges('OLD', -1)} END;`)
}

// Keep only the latest 512 writes across all workspaces. The log stores IDs,
// never receipts or job inputs. A missing revision always forces a full sync.
const tail = 512
const batch = 256
function subscribe(db: SqliteDatabase) {
  db.exec(`CREATE INDEX IF NOT EXISTS duty_team_delivery ON team_runs(space) WHERE delivery IS NOT NULL;
    CREATE TEMP TABLE duty_versions (space TEXT PRIMARY KEY, revision INTEGER NOT NULL) WITHOUT ROWID;
    CREATE TEMP TABLE duty_changes (space TEXT NOT NULL, revision INTEGER NOT NULL, id TEXT,
      PRIMARY KEY(space,revision));`)
  for (const table of ['runs', 'limits', 'schedules', 'team_runs']) {
    for (const event of ['INSERT', 'UPDATE', 'DELETE']) {
      const row = event === 'DELETE' ? 'OLD' : 'NEW'
      const id = table === 'runs' ? row + '.id' : 'NULL'
      db.exec(`CREATE TEMP TRIGGER version_${table}_${event} AFTER ${event} ON ${table} BEGIN
        INSERT INTO duty_versions VALUES(${row}.space,1)
        ON CONFLICT(space) DO UPDATE SET revision = revision + 1;
        INSERT INTO duty_changes SELECT space,revision,${id} FROM duty_versions WHERE space=${row}.space;
        DELETE FROM duty_changes WHERE rowid <= last_insert_rowid() - ${tail};
      END;`)
    }
  }
}

function sqliteGroups(db: SqliteDatabase) {
  const stamp = db.prepare<{ updated: number }>(
    "SELECT json_extract(receipt,'$.updated') AS updated FROM runs WHERE space=? AND id=?",
  )
  // A stable merge needs the complete timestamp group in descending rowid order.
  // Include unacknowledged cycles and requested deliveries even without a mutation.
  const group = db.prepare<{ receipt: string }>(`SELECT receipt FROM runs INDEXED BY duty_updated
    WHERE space=? AND json_extract(receipt,'$.updated') IN (SELECT value FROM json_each(?))
    ORDER BY json_extract(receipt,'$.updated') DESC, rowid DESC LIMIT ${batch + 1}`)
  return (space: string, ids: Set<string>) => {
    const times = new Set<number>()
    for (const id of ids) {
      const time = stamp.get(space, id)?.updated
      // A hard deletion or legacy timestamp cannot be represented as a patch.
      if (time === undefined || !Number.isSafeInteger(time)) return
      times.add(time)
    }
    if (!times.size) return []
    const rows = group.all(space, JSON.stringify([...times]))
    if (rows.length <= batch) return rows.map(({ receipt }): DeliveredReceipt => JSON.parse(receipt))
  }
}

function observe(db: Database) {
  const postgres = db.dialect === 'postgres'
  if (!postgres) subscribe(db)
  const revision = db.prepare<{ revision: number }>('SELECT revision FROM duty_versions WHERE space=?')
  const events = db.prepare<{ id: string | null }>('SELECT id FROM duty_changes WHERE space=? AND revision>?')
  const lookup = postgres ? postgresGroups(db, batch) : sqliteGroups(db)
  return {
    generation: randomUUID(),
    revision: (space: string) => revision.get(space)?.revision ?? 0,
    changed(space: string, after: number, current: number, requested: Set<string>, cycles: Set<string>) {
      if (
        after > current ||
        current - after > tail ||
        requested.size > batch ||
        cycles.size > batch
      )
        return
      const changes = events.all(space, after)
      if (changes.length !== current - after) return
      const ids = new Set([...requested, ...cycles])
      for (const { id } of changes) if (id !== null) ids.add(id)
      if (ids.size > batch) return
      return lookup(space, ids)
    },
  }
}

function initializeSqlite(db: SqliteDatabase) {
  checkSQLite(db)
  // Only one local process can recover or claim work in this database.
  db.exec(`PRAGMA locking_mode=EXCLUSIVE; PRAGMA synchronous=FULL; PRAGMA secure_delete=ON;
  PRAGMA foreign_keys=ON; PRAGMA recursive_triggers=ON; PRAGMA temp_store=FILE;
  BEGIN EXCLUSIVE;
  CREATE TABLE IF NOT EXISTS runs (
    space TEXT NOT NULL, id TEXT NOT NULL, receipt TEXT NOT NULL, ticket TEXT, checkpoint TEXT, result TEXT, binding TEXT,
    PRIMARY KEY(space,id));
  CREATE TABLE IF NOT EXISTS limits (space TEXT NOT NULL, target TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY(space,target));
  CREATE INDEX IF NOT EXISTS duty_history ON runs(space);
  CREATE INDEX IF NOT EXISTS duty_updated ON runs(space,json_extract(receipt,'$.updated'));
  CREATE INDEX IF NOT EXISTS duty_queue ON runs(json_extract(receipt,'$.status')) WHERE ticket IS NOT NULL;
  CREATE INDEX IF NOT EXISTS duty_delivery ON runs(space,id) WHERE result IS NOT NULL;
  CREATE INDEX IF NOT EXISTS duty_interrupted ON runs(json_extract(receipt,'$.status'))
    WHERE ticket IS NULL AND json_extract(receipt,'$.status')='calling' AND json_extract(receipt,'$.harness')=1;`)
  indexWorkStatus(db)
  initializeBudget(db)
  markSQLite(db)
  db.exec('COMMIT')
}

export function openLedger(path: string, database?: Database) {
  const db = database ?? sqliteDatabase(path)
  const postgres = db.dialect === 'postgres'
  try {
    if (postgres) installDutyPostgres(db)
    else initializeSqlite(db)
    return prepareLedger(db, postgres)
  } catch (error) {
    db.close()
    throw error
  }
}

// SQLite's number mode cannot represent all row IDs or microdollar sums.
function integers<Row>(db: Database, sql: string) {
  if (db.dialect === 'postgres') return db.prepare<Row>(sql)
  const statement = db.prepare<Row>(sql)
  statement.setReadBigInts(true)
  return statement
}

function prepareLedger(db: Database, postgres: boolean) {
  const next = db.prepare<PendingRow>(postgres ? nextRun : `
    SELECT * FROM runs
    WHERE ticket IS NOT NULL AND json_extract(receipt,'$.status')='queued'
      AND space || ':' || COALESCE(json_extract(receipt,
        CASE WHEN checkpoint IS NULL THEN '$.owner' ELSE '$.designer' END), '')
        NOT IN (SELECT value FROM json_each(?))
    ORDER BY rowid LIMIT 1`)
  // Recovery mutates each receipt. Resume by rowid instead of mutating a
  // still-open cursor or materializing every pending checkpoint in memory.
  function* recover<Row extends Interrupted>(sql: string) {
    const page = db.prepare<Row>(sql + ' AND rowid > ? ORDER BY rowid LIMIT 128')
    let cursor = 0
    for (;;) {
      const rows = page.all(cursor)
      if (!rows.length) return
      yield* rows
      cursor = rows.at(-1)!.rowid
    }
  }
  const acknowledge = db.prepare(
    'UPDATE runs SET result=NULL, checkpoint=NULL WHERE space=? AND id=? AND ticket IS NULL AND (result IS NOT NULL OR checkpoint IS NOT NULL)',
  )
  const delivered = deliveryIds(db)
  const getRun = db.prepare<RunRow>('SELECT * FROM runs WHERE space=? AND id=?')
  const getReceipt = db.prepare<Pick<RunRow, 'receipt' | 'result' | 'checkpoint'>>('SELECT receipt,result,checkpoint FROM runs WHERE space=? AND id=?')
  const one = (space: string, id: string) => getRun.get(space, id)
  const budget = integers<Amounts>(db,
    'SELECT used,held,amount,unknown FROM duty_budget WHERE space=? AND target=?',
  )
  const cap = db.prepare<{ value: string }>('SELECT value FROM limits WHERE space=? AND target=?')
  const history = orderedRows<{ receipt: string }>(db, 'runs', 'receipt', { desc: true })
  const list = (space: string) => Array.from(history(space), (x): DeliveredReceipt => JSON.parse(x.receipt))
  // A secondary SQLite index includes rowid. Keep the first and continuation
  // queries separate so SQLite can seek directly to the next descending range.
  const anchor = integers<{ rowid: number | bigint }>(db, 'SELECT rowid FROM runs WHERE space=? AND id=?')
  const select = postgres
    ? 'SELECT id,receipt FROM runs WHERE space=?'
    : 'SELECT id,receipt FROM runs INDEXED BY duty_history WHERE space=?'
  const first = db.prepare<HistoryRow>(select + ' ORDER BY rowid DESC LIMIT ?')
  const older = db.prepare<HistoryRow>(select + ' AND rowid<? ORDER BY rowid DESC LIMIT ?')
  const allCaps = orderedRows<{ target: string; value: string }>(db, 'limits', 'target,value', { key: 'target' })
  const limits = (space: string): Record<string, Limit> =>
    Object.fromEntries(Array.from(allCaps(space), (r): [string, Limit] => [r.target, JSON.parse(r.value)]))
  // Compile trigger programs once per mutation, never once per queued job.
  const insert = db.prepare('INSERT INTO runs(space,id,receipt,ticket,binding) VALUES(?,?,?,?,?)')
  const record = db.prepare('INSERT INTO runs(space,id,receipt) VALUES(?,?,?)')
  const update = db.prepare('UPDATE runs SET receipt=? WHERE space=? AND id=?')
  const checkpoint = db.prepare('UPDATE runs SET receipt=?, checkpoint=? WHERE space=? AND id=?')
  const limit = db.prepare(`INSERT INTO limits(space,target,value) VALUES (?,?,?)
    ON CONFLICT(space,target) DO UPDATE SET value=excluded.value`)
  const complete = db.prepare(`UPDATE runs SET receipt=?, ticket=NULL, result=?,
    checkpoint=CASE WHEN ?=1 THEN NULL ELSE checkpoint END WHERE space=? AND id=?`)
  const save = (space: string, r: Receipt) => {
    r.updated = Date.now()
    update.run(JSON.stringify(r), space, r.id)
  }
  const finish = (space: string, r: Receipt, status: Phase, message?: string, result?: Delivery) => {
    Object.assign(r, { updated: Date.now(), status, message, reserved: false })
    complete.run(
      JSON.stringify(r),
      result ? JSON.stringify(result) : null,
      Number(!!result),
      space,
      r.id,
    )
  }

  const active = db.prepare<ActiveRow>(
    'SELECT receipt,binding FROM runs WHERE space=? AND id=? AND ticket IS NOT NULL',
  )
  const existingGrant = db.prepare<Pick<RunRow, 'receipt' | 'binding' | 'ticket'>>(`SELECT receipt,binding,
    CASE WHEN binding LIKE '%:%' THEN NULL ELSE ticket END AS ticket
    FROM runs WHERE space=? AND id=?`)
  // Schedule and team stores participate in the same transaction.
  return {
    db,
    // Consult the live connection before freezing a local office. Opening a
    // second SQLite connection would conflict with the service's exclusive lock.
    canSnapshot() {
      return db.dialect !== 'postgres' &&
        !db.prepare("SELECT 1 FROM runs WHERE ticket IS NOT NULL OR json_extract(receipt,'$.status')='calling' LIMIT 1").get() &&
        !db.prepare("SELECT 1 FROM team_runs WHERE input IS NOT NULL AND json_extract(summary,'$.status')='running' LIMIT 1").get() &&
        !db.prepare('SELECT 1 FROM schedules WHERE next IS NOT NULL LIMIT 1').get()
    },
    active: (space: string, id: string) => active.get(space, id),
    grant: (space: string, id: string) => existingGrant.get(space, id),
    schedules: () => scheduleRepository(db),
    teams: () => teamRepository(db),
    one,
    receipt: (space: string, id: string) => getReceipt.get(space, id),
    workStatusPage: workStatusPage(db),
    historyPage(space: string, beforeId: string | undefined, count: number) {
      if (beforeId === undefined) return first.all(space, count)
      const before = anchor.get(space, beforeId)
      return before && older.all(space, before.rowid, count)
    },
    list,
    limits,
    save,
    finish,
    observe: () => observe(db),
    limitFor(space: string, target: string): Limit | undefined {
      const row = cap.get(space, target)
      return row && JSON.parse(row.value)
    },
    totals(space: string, target = '') {
      const row = budget.get(space, target)
      return {
        used: Number(row?.used ?? 0),
        held: Number(row?.held ?? 0),
        amount: Number(row?.amount ?? 0),
        unknown: Number(row?.unknown ?? 0),
      }
    },
    close: () => db.close(),
    next(excluded: readonly {space: string; owner: string}[] = []) {
      return next.get(JSON.stringify(excluded.map(({ space, owner }) => space + ':' + owner)))
    },
    pending() {
      return recover<Recoverable>(
        'SELECT rowid,space,receipt,checkpoint IS NOT NULL AS checkpoint,binding FROM runs WHERE ticket IS NOT NULL',
      )
    },
    interrupted() {
      if (postgres) return recover<Interrupted>(interruptedRuns)
      return recover<Interrupted>(
        "SELECT rowid,space,receipt FROM runs WHERE ticket IS NULL AND json_extract(receipt,'$.status')='calling' AND json_extract(receipt,'$.harness')=1",
      )
    },
    store(space: string, r: Receipt, ticket: AuthorizedTicket, binding: string) {
      insert.run(space, r.id, JSON.stringify(r), JSON.stringify(ticket), binding)
    },
    record(space: string, r: Receipt | Cancellation) {
      record.run(space, r.id, JSON.stringify(r))
    },
    update(space: string, r: Receipt) {
      update.run(JSON.stringify(r), space, r.id)
    },
    checkpoint(space: string, r: Receipt, written: Checkpoint) {
      checkpoint.run(JSON.stringify(r), JSON.stringify(written), space, r.id)
    },
    limit(space: string, target: string, calls: number, usd: number | null) {
      limit.run(space, target, JSON.stringify({ calls, usd }))
    },
    acknowledge(space: string, id: string) {
      acknowledge.run(space, id)
    },
    deliveries(space: string) {
      const ids = new Set<string>()
      for (const { id } of delivered(space)) ids.add(id)
      return ids
    },
  }
}
