import type { Database } from '../../../infrastructure/storage/database.ts'
import type { TeamDelivery, TeamStatus } from '../../../generated/worker.mjs'
import type { Receipt } from '../domain/receipt.ts'
import type { ActiveRow, ScheduleRow, Team, TeamGrant, TeamRow } from '../contracts.ts'
import { beginWork, dueRows, teamRows } from './rows.ts'

// Schedules, team checkpoints and paid calls share one connection. No network
// operation may outlive a transaction opened through this repository.
function transaction(db: Database) {
  return (work: () => void) => {
    beginWork(db)
    try {
      work()
      db.exec('COMMIT')
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }
}

type SummaryRow = Pick<ScheduleRow, 'id' | 'next'> & { plan: string }
type SweepRow = Omit<ScheduleRow, 'source'> & { rowid: number }
export function scheduleRepository(db: Database) {
  const due = dueRows(db)
  const watched = db.prepare<{ mark: string }>('SELECT mark FROM watch_checks WHERE space=? AND id=?')
  const checkpoint = db.prepare(`INSERT INTO watch_checks(space,id,mark) VALUES(?,?,?)
    ON CONFLICT(space,id) DO UPDATE SET mark=excluded.mark`)
  const insert = db.prepare('INSERT INTO schedules(space,id,plan,source,next) VALUES(?,?,?,?,?)')
  const one = db.prepare<ScheduleRow>('SELECT * FROM schedules WHERE space=? AND id=?')
  const setNext = db.prepare('UPDATE schedules SET next=? WHERE space=? AND id=?')
  const all = db.prepare<SummaryRow>(
    'SELECT id,plan,next FROM schedules WHERE space=? AND plan IS NOT NULL ORDER BY rowid DESC',
  )
  const update = db.prepare('UPDATE schedules SET plan=?,next=? WHERE space=? AND id=?')
  const clear = db.prepare('DELETE FROM watch_checks WHERE space=? AND id=?')
  const revoke = db.prepare(
    'UPDATE schedules SET plan=NULL,source=NULL,next=NULL WHERE space=? AND id=?',
  )
  const page = db.prepare<SweepRow>(
    'SELECT rowid,space,id,plan,next FROM schedules WHERE rowid>? ORDER BY rowid LIMIT 128',
  )
  return {
    due,
    transaction: transaction(db),
    all: (space: string) => all.all(space),
    page: (cursor: number) => page.all(cursor),
    one: (space: string, id: string) => one.get(space, id),
    watched: (space: string, id: string) => watched.get(space, id)?.mark,
    checkpoint(space: string, id: string, mark: string) {
      checkpoint.run(space, id, mark)
    },
    insert(space: string, id: string, plan: string | null, source: string | null, next: number | null) {
      insert.run(space, id, plan, source, next)
    },
    setNext(next: number | null, space: string, id: string) {
      setNext.run(next, space, id)
    },
    save(plan: string, next: number | null, space: string, id: string) {
      update.run(plan, next, space, id)
    },
    clear(space: string, id: string) {
      clear.run(space, id)
    },
    revoke(space: string, id: string) {
      clear.run(space, id)
      revoke.run(space, id)
    },
  }
}

export function teamRepository(db: Database) {
  const { summaries, delivered, next } = teamRows(db)
  const insert = db.prepare(
    'INSERT INTO team_runs(space,id,input,summary,slots,binding) VALUES (?,?,?,?,?,?)',
  )
  const checkpoint = db.prepare('UPDATE team_runs SET summary=?, slots=? WHERE space=? AND id=?')
  const finish = db.prepare(
    'UPDATE team_runs SET input=NULL,summary=NULL,slots=NULL,delivery=? WHERE space=? AND id=?',
  )
  const receive = db.prepare(
    'UPDATE team_runs SET delivery=NULL WHERE space=? AND id=? AND delivery IS NOT NULL',
  )
  // Preserve the call's original position in the ledger across phase changes.
  const call = db.prepare(`INSERT INTO runs(space,id,receipt) VALUES(?,?,?)
    ON CONFLICT(space,id) DO UPDATE SET receipt=excluded.receipt`)
  const getTeam = db.prepare<TeamRow>('SELECT * FROM team_runs WHERE space=? AND id=? AND input IS NOT NULL')
  const exists = db.prepare('SELECT 1 FROM team_runs WHERE space=? AND id=?')
  const existingGrant = db.prepare<{ binding: string | null; input: string | null }>(`SELECT binding,
    CASE WHEN binding LIKE '%:%' THEN NULL ELSE input END AS input
    FROM team_runs WHERE space=? AND id=?`)
  const active = db.prepare<ActiveRow>(`SELECT r.receipt,t.binding FROM runs r
    JOIN team_runs t ON t.space=r.space AND t.id=?
    WHERE r.space=? AND r.id=? AND t.input IS NOT NULL`)
  const tombstone = db.prepare('INSERT INTO team_runs(space,id) VALUES (?,?) ON CONFLICT(space,id) DO NOTHING')
  const batch = db.prepare<{ rowid: number; space: string; id: string }>(`SELECT rowid,space,id FROM team_runs
    WHERE input IS NOT NULL AND rowid>? ORDER BY rowid LIMIT 128`)
  return {
    *summaries(space: string): Iterable<TeamStatus> {
      for (const row of summaries(space)) yield JSON.parse(row.summary)
    },
    delivered: (space: string) => Array.from(delivered(space), (row): TeamDelivery => JSON.parse(row.delivery)),
    atomic: transaction(db),
    has: (space: string, id: string) => !!exists.get(space, id),
    next: (excluded: string[]) => next.get(JSON.stringify(excluded)),
    getTeam: (space: string, id: string) => getTeam.get(space, id),
    existingGrant: (space: string, id: string) => existingGrant.get(space, id),
    active: (team: string, space: string, id: string) => active.get(team, space, id),
    batch: (cursor: number) => batch.all(cursor),
    stop(space: string, id: string) {
      tombstone.run(space, id)
    },
    receive(space: string, id: string) {
      receive.run(space, id)
    },
    finish(space: string, id: string, result: TeamDelivery) {
      finish.run(JSON.stringify(result), space, id)
    },
    insert(space: string, id: string, input: TeamGrant, summary: TeamStatus, binding: string) {
      insert.run(space, id, JSON.stringify(input), JSON.stringify(summary), '{}', binding)
    },
    persist({ summary, slots, space }: Team) {
      checkpoint.run(JSON.stringify(summary), JSON.stringify(slots), space, summary.id)
    },
    saveCall(space: string, r: Receipt) {
      r.updated = Date.now()
      call.run(space, r.id, JSON.stringify(r))
    },
  }
}
