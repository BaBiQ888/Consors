import { checkSQLite, markSQLite } from '../../../infrastructure/storage/sqlite-version.mjs'
import { DatabaseSync } from 'node:sqlite'
import { randomUUID } from 'node:crypto'
import { deliveryIds, orderedRows } from './rows.mjs'
import { installDutyPostgres, interruptedRuns, nextRun, postgresGroups } from './postgres.mjs'
import { indexWorkStatus, workStatusPage } from './work-status.mjs'

// Build the same projection from pre-upgrade rows and from OLD / NEW in triggers.
// A charge contributes once to the company and once to its non-empty target.
// No call detail, prompt or delivery is copied into the projection.
function charges(source, sign) {
  const row = source ? source + '.' : ''
  const field = (key) => `json_extract(${row}receipt,'$.${key}')`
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

function initializeBudget(db) {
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
function subscribe(db) {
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

function sqliteGroups(db) {
  const stamp = db.prepare(
    "SELECT json_extract(receipt,'$.updated') AS updated FROM runs WHERE space=? AND id=?",
  )
  // A stable merge needs the complete timestamp group in descending rowid order.
  // Include unacknowledged cycles and requested deliveries even without a mutation.
  const group = db.prepare(`SELECT receipt FROM runs INDEXED BY duty_updated
    WHERE space=? AND json_extract(receipt,'$.updated') IN (SELECT value FROM json_each(?))
    ORDER BY json_extract(receipt,'$.updated') DESC, rowid DESC LIMIT ${batch + 1}`)
  return (space, ids) => {
    const times = new Set()
    for (const id of ids) {
      const time = stamp.get(space, id)?.updated
      // A hard deletion or legacy timestamp cannot be represented as a patch.
      if (!Number.isSafeInteger(time)) return
      times.add(time)
    }
    if (!times.size) return []
    const rows = group.all(space, JSON.stringify([...times]))
    if (rows.length <= batch) return rows.map(({ receipt }) => JSON.parse(receipt))
  }
}

function observe(db) {
  const postgres = db.dialect === 'postgres'
  if (!postgres) subscribe(db)
  const revision = db.prepare('SELECT revision FROM duty_versions WHERE space=?')
  const events = db.prepare('SELECT id FROM duty_changes WHERE space=? AND revision>?')
  const lookup = postgres ? postgresGroups(db, batch) : sqliteGroups(db)
  return {
    generation: randomUUID(),
    revision: (space) => revision.get(space)?.revision ?? 0,
    changed(space, after, current, requested, cycles) {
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

function initializeSqlite(db) {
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

export function openLedger(path, database) {
  const db = database ?? new DatabaseSync(path)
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

function prepareLedger(db, postgres) {
  const next = db.prepare(postgres ? nextRun : `
    SELECT * FROM runs
    WHERE ticket IS NOT NULL AND json_extract(receipt,'$.status')='queued'
      AND space || ':' || COALESCE(json_extract(receipt,
        CASE WHEN checkpoint IS NULL THEN '$.owner' ELSE '$.designer' END), '')
        NOT IN (SELECT value FROM json_each(?))
    ORDER BY rowid LIMIT 1`)
  // Recovery mutates each receipt. Resume by rowid instead of mutating a
  // still-open cursor or materializing every pending checkpoint in memory.
  function* recover(sql) {
    const page = db.prepare(sql + ' AND rowid > ? ORDER BY rowid LIMIT 128')
    let cursor = 0
    for (;;) {
      const rows = page.all(cursor)
      if (!rows.length) return
      yield* rows
      cursor = rows.at(-1).rowid
    }
  }
  const acknowledge = db.prepare(
    'UPDATE runs SET result=NULL, checkpoint=NULL WHERE space=? AND id=? AND ticket IS NULL AND (result IS NOT NULL OR checkpoint IS NOT NULL)',
  )
  const delivered = deliveryIds(db)
  const getRun = db.prepare('SELECT * FROM runs WHERE space=? AND id=?')
  const getReceipt = db.prepare('SELECT receipt,result,checkpoint FROM runs WHERE space=? AND id=?')
  const one = (space, id) => getRun.get(space, id)
  const budget = db.prepare(
    'SELECT used,held,amount,unknown FROM duty_budget WHERE space=? AND target=?',
  )
  if (!postgres) budget.setReadBigInts(true)
  const cap = db.prepare('SELECT value FROM limits WHERE space=? AND target=?')
  const history = orderedRows(db, 'runs', 'receipt', { desc: true })
  const list = (space) => Array.from(history(space), (x) => JSON.parse(x.receipt))
  // A secondary SQLite index includes rowid. Keep the first and continuation
  // queries separate so SQLite can seek directly to the next descending range.
  const anchor = db.prepare('SELECT rowid FROM runs WHERE space=? AND id=?')
  if (!postgres) anchor.setReadBigInts(true)
  const select = postgres
    ? 'SELECT id,receipt FROM runs WHERE space=?'
    : 'SELECT id,receipt FROM runs INDEXED BY duty_history WHERE space=?'
  const first = db.prepare(select + ' ORDER BY rowid DESC LIMIT ?')
  const older = db.prepare(select + ' AND rowid<? ORDER BY rowid DESC LIMIT ?')
  const allCaps = orderedRows(db, 'limits', 'target,value', { key: 'target' })
  const limits = (space) =>
    Object.fromEntries(Array.from(allCaps(space), (r) => [r.target, JSON.parse(r.value)]))
  // Compile trigger programs once per mutation, never once per queued job.
  const insert = db.prepare('INSERT INTO runs(space,id,receipt,ticket,binding) VALUES(?,?,?,?,?)')
  const record = db.prepare('INSERT INTO runs(space,id,receipt) VALUES(?,?,?)')
  const update = db.prepare('UPDATE runs SET receipt=? WHERE space=? AND id=?')
  const checkpoint = db.prepare('UPDATE runs SET receipt=?, checkpoint=? WHERE space=? AND id=?')
  const limit = db.prepare(`INSERT INTO limits(space,target,value) VALUES (?,?,?)
    ON CONFLICT(space,target) DO UPDATE SET value=excluded.value`)
  const complete = db.prepare(`UPDATE runs SET receipt=?, ticket=NULL, result=?,
    checkpoint=CASE WHEN ?=1 THEN NULL ELSE checkpoint END WHERE space=? AND id=?`)
  const save = (space, r) => {
    r.updated = Date.now()
    update.run(JSON.stringify(r), space, r.id)
  }
  const finish = (space, r, status, message, result) => {
    Object.assign(r, { updated: Date.now(), status, message, reserved: false })
    complete.run(
      JSON.stringify(r),
      result ? JSON.stringify(result) : null,
      Number(!!result),
      space,
      r.id,
    )
  }

  // Schedule and team stores participate in the same transaction.
  return {
    db,
    one,
    receipt: (space, id) => getReceipt.get(space, id),
    workStatusPage: workStatusPage(db),
    historyPage(space, beforeId, count) {
      if (beforeId === undefined) return first.all(space, count)
      const before = anchor.get(space, beforeId)
      return before && older.all(space, before.rowid, count)
    },
    list,
    limits,
    save,
    finish,
    observe: () => observe(db),
    limitFor(space, target) {
      const row = cap.get(space, target)
      return row && JSON.parse(row.value)
    },
    totals(space, target = '') {
      const row = budget.get(space, target)
      return {
        used: Number(row?.used ?? 0),
        held: Number(row?.held ?? 0),
        amount: Number(row?.amount ?? 0),
        unknown: Number(row?.unknown ?? 0),
      }
    },
    close: () => db.close(),
    next(excluded = []) {
      return next.get(JSON.stringify(excluded.map(({ space, owner }) => space + ':' + owner)))
    },
    pending() {
      return recover(
        'SELECT rowid,space,receipt,checkpoint IS NOT NULL AS checkpoint,binding FROM runs WHERE ticket IS NOT NULL',
      )
    },
    interrupted() {
      if (postgres) return recover(interruptedRuns)
      return recover(
        "SELECT rowid,space,receipt FROM runs WHERE ticket IS NULL AND json_extract(receipt,'$.status')='calling' AND json_extract(receipt,'$.harness')=1",
      )
    },
    store(space, r, ticket, binding) {
      insert.run(space, r.id, JSON.stringify(r), JSON.stringify(ticket), binding)
    },
    record(space, r) {
      record.run(space, r.id, JSON.stringify(r))
    },
    update(space, r) {
      update.run(JSON.stringify(r), space, r.id)
    },
    checkpoint(space, r, written) {
      checkpoint.run(JSON.stringify(r), JSON.stringify(written), space, r.id)
    },
    limit(space, target, calls, usd) {
      limit.run(space, target, JSON.stringify({ calls, usd }))
    },
    acknowledge(space, id) {
      acknowledge.run(space, id)
    },
    deliveries(space) {
      const ids = new Set()
      for (const { id } of delivered(space)) ids.add(id)
      return ids
    },
  }
}
