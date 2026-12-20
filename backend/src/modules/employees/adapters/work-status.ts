import { dissentStatus, type Disposition } from '../domain/dissent-status.ts'
import type { StatusFilter } from '../application/employee-store.ts'
import type { Database } from '../../../infrastructure/storage/database.ts'
import type { WorkTask, WorkOrigin } from '../domain/types.ts'
import { deliveryBlocker, openDeliveryRoots } from '../../../../../shared/contracts/work-order.ts'
import { ended, withheldBranches } from '../domain/turns.ts'
import { check, id } from '../domain/schema.ts'
import { displayStatus } from '../domain/work-status.ts'

// Summaries are derived from the committed task tree. Keep shared progress
// and origin on the root so a child taking a turn never rewrites its peers.
function project(tasks: WorkTask[], superseded: ReadonlySet<string>) {
  const closedRoots = new Set<string>()
  const openRoots = openDeliveryRoots(tasks)
  const used = new Map<string, number>()
  const waiting = new Map<string, number>()
  // Early snapshots can omit a root's self-reference or counters. Defaults
  // are presentation-only and must never change the executable snapshot.
  const rootOf = (task: WorkTask) => {
    const root = task.root ?? (task.parent ? undefined : task.id)
    check(id(root), '工作单或员工编号无效。')
    return root
  }
  for (const task of tasks) {
    const root = rootOf(task)
    // Keep the original request for help in the journal. Its continuation
    // may have been removed already, so rely on the original root's link.
    const continued = task.phase === 'help' && id(task.continuedBy)
    if (!task.parent && (continued || ['done', 'stopped'].includes(task.phase)))
      closedRoots.add(root)
    check(id(task.id) && id(task.owner), '工作单或员工编号无效。')
    used.set(root, (used.get(root) ?? 0) + (task.attempts ?? 0))
    if (task.parent && !ended(task)) waiting.set(task.parent, (waiting.get(task.parent) ?? 0) + 1)
  }
  // Preserve the actual phase in the journal. Old replies remain available
  // without asking the user to resolve work that the lead has replaced.
  // Answering an invitation completes that employee's response. The sender
  // decides how to proceed. Do not present a decline as an operator request.
  const invited = tasks.some((t) => t.history?.[0]?.name === 'invite_work')
  const hidden = invited ? withheldBranches(tasks) : undefined
  const dispositions = invited ? dissentStatus(tasks) : undefined
  const answers = new Map<string, Disposition | 'decline' | 'counter' | 'expired' | 'invited'>()
  for (const task of tasks) {
    if (hidden?.has(task.id) || task.history?.[0]?.name !== 'invite_work') continue
    const decision = task.history.find((e) => e.type === 'answer')?.decision
    const status = dispositions?.get(task.id)
    if (status) answers.set(task.id, status)
    else if (decision === 'decline' || decision === 'counter' || decision === 'expired') answers.set(task.id, decision)
    else if (!decision && ['queued', 'thinking'].includes(task.phase)) answers.set(task.id, 'invited')
  }
  function status(task: WorkTask) {
    if (superseded.has(task.id)) return 'superseded'
    if (task.phase === 'help' && (closedRoots.has(rootOf(task)) || answers.has(task.id)))
      return 'reported'
    return displayStatus(task)
  }
  // A finished turn is not an acceptance. Keep both the decision and the
  // eligibility check local to the root, independent of any successor row.
  function delivery(task: WorkTask) {
    if (task.parent || task.phase !== 'done') return null
    const decision = task.review?.decision
    if (decision === 'accepted' || decision === 'returned') return decision
    return deliveryBlocker(task, tasks, openRoots) ? null : 'pending'
  }
  function updated(task: WorkTask) {
    const at = task.updated ?? task.created ?? 0
    return task.review ? Math.max(at, task.review.at) : at
  }
  return tasks.map((task) => ({
    id: task.id,
    root: rootOf(task),
    owner: task.owner,
    status: status(task),
    updated: updated(task),
    engine: task.engine,
    attempts: task.attempts ?? 0,
    waiting: waiting.get(task.id) ?? 0,
    used: task.parent ? null : (used.get(task.id) ?? 0),
    quota: task.parent ? null : (task.limit ?? 0),
    origin_kind: task.origin?.kind ?? null,
    origin_id: task.origin?.id ?? null,
    delivery: answers.get(task.id) ?? delivery(task),
    rework: !task.parent && id(task.reworkOf) ? 1 : null,
  }))
}

// Generated columns make all three parts of the seek key ascending, including
// IDs tied at one timestamp. Never scan earlier pages to find a cursor.
export function workStatusQuery(byOwner: boolean, paged: boolean, attention = false) {
  // Filter committed summaries before LIMIT, independent of model call volume.
  const actionable = attention
    ? `AND ((w.id=w.root AND (w.delivery='pending' OR w.status='help'))
        OR w.status IN ('uncertain','approval','listening','quietListening',
                        'quiet_evidence','quiet_reply','quiet_approval'))`
    : ''
  return `SELECT w.id,w.root,w.owner,w.status,w.updated,w.engine,w.attempts,w.waiting,
    r.used,r.quota,r.origin_kind,r.origin_id,w.delivery,w.rework
    FROM employee_work_status w
    JOIN employee_work_status r ON r.space=w.space AND r.id=w.root
    WHERE w.space=?${byOwner ? ' AND w.owner=?' : ''}
    ${actionable}
    ${paged ? 'AND (w.closed,w.reverse_time,w.id) > (?,?,?)' : ''}
    ORDER BY w.closed,w.reverse_time,w.id LIMIT ?`
}

export function initializeWorkStatusSqlite(db: Database) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS employee_work_status(
      space TEXT NOT NULL REFERENCES employee_spaces(space) ON DELETE CASCADE,
      id TEXT NOT NULL, root TEXT NOT NULL, owner TEXT NOT NULL,
      status TEXT NOT NULL, updated INTEGER NOT NULL CHECK(updated>=0),
      engine TEXT NOT NULL, attempts INTEGER NOT NULL CHECK(attempts>=0),
      waiting INTEGER NOT NULL CHECK(waiting>=0),
      used INTEGER, quota INTEGER, origin_kind TEXT, origin_id TEXT,
      delivery TEXT, rework INTEGER,
      closed INTEGER GENERATED ALWAYS AS (status IN ('done','stopped','superseded','reported')) VIRTUAL,
      reverse_time INTEGER GENERATED ALWAYS AS (-updated) VIRTUAL,
      PRIMARY KEY(space,id),
      FOREIGN KEY(space,root) REFERENCES employee_work_status(space,id) DEFERRABLE INITIALLY DEFERRED
    ) STRICT, WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS employee_work_recent
      ON employee_work_status(space,closed,reverse_time,id);
    CREATE INDEX IF NOT EXISTS employee_work_owner
      ON employee_work_status(space,owner,closed,reverse_time,id);
    CREATE INDEX IF NOT EXISTS employee_work_root ON employee_work_status(space,root);
  `)
  // Upgrade older summaries in the existing exclusive startup transaction.
  // Nullable flags leave unrelated rows untouched during snapshot recovery.
  const columns = db.prepare('PRAGMA table_info(employee_work_status)').all()
  if (!columns.some((c) => c.name === 'delivery'))
    db.exec('ALTER TABLE employee_work_status ADD COLUMN delivery TEXT')
  if (!columns.some((c) => c.name === 'rework'))
    db.exec('ALTER TABLE employee_work_status ADD COLUMN rework INTEGER')
}

type StatusRow = ReturnType<typeof project>[number]
// The query joins the root's counters and origin onto each task.
type JoinedStatus = StatusRow & { used: number; quota: number } & (
  | { origin_kind: null; origin_id: null }
  | { origin_kind: WorkOrigin['kind']; origin_id: string }
)

export function workStatusRows(db: Database) {
  const fields = [
    'id',
    'root',
    'owner',
    'status',
    'updated',
    'engine',
    'attempts',
    'waiting',
    'used',
    'quota',
    'origin_kind',
    'origin_id',
    'delivery',
    'rework',
  ] as const
  const existing = db.prepare<StatusRow>(`SELECT ${fields.join(',')} FROM employee_work_status WHERE space=?`)
  const write = db.prepare(`INSERT INTO employee_work_status(space,${fields.join(',')})
    VALUES(?,${fields.map(() => '?').join(',')})
    ON CONFLICT(space,id) DO UPDATE SET ${fields
      .slice(1)
      .map((key) => key + '=excluded.' + key)
      .join(',')}`)
  // Progress does not move the employee or root. Avoid rewriting the
  // root lookup index for every decision, observation and timer change.
  const progress = fields.slice(3)
  const advance = db.prepare(`UPDATE employee_work_status SET
    ${progress.map((key) => key + '=?').join(',')} WHERE space=? AND id=?`)
  const remove = db.prepare('DELETE FROM employee_work_status WHERE space=? AND id=?')
  // Most source views have no matching order. Check the small, committed
  // work projection before hydrating any company snapshot or session.
  const byOrigin = `SELECT 1 FROM employee_work_status
    WHERE space=? AND origin_kind=? AND origin_id=? AND id=root`
  const anyEntry = db.prepare(byOrigin + ' LIMIT 1')
  const oneEntry = db.prepare(byOrigin + ' AND id=?')
  function hasEntry(space: string, { kind, id }: WorkOrigin, order?: string) {
    return order === undefined
      ? !!anyEntry.get(space, kind, id)
      : !!oneEntry.get(space, kind, id, order)
  }

  // Called inside the same transaction as the snapshot, including migration.
  // No cache survives rollback. Compare only the short rows from this space.
  function save(space: string, tasks: WorkTask[], superseded: ReadonlySet<string>) {
    const old = new Map(existing.all(space).map((row) => [row.id, row]))
    for (const row of project(tasks, superseded)) {
      const previous = old.get(row.id)
      old.delete(row.id)
      if (previous && fields.every((field) => previous[field] === row[field])) continue
      if (previous && previous.owner === row.owner && previous.root === row.root)
        advance.run(...progress.map((field) => row[field]), space, row.id)
      else write.run(space, ...fields.map((field) => row[field]))
    }
    for (const key of old.keys()) remove.run(space, key)
  }

  const prepare = (owner: boolean, paged: boolean) => db.prepare<JoinedStatus>(workStatusQuery(owner, paged))
  const all = [prepare(false, false), prepare(false, true)] as const
  const one = [prepare(true, false), prepare(true, true)] as const
  const attentionPage = [
    db.prepare<JoinedStatus>(workStatusQuery(false, false, true)),
    db.prepare<JoinedStatus>(workStatusQuery(false, true, true)),
  ] as const
  function list(space: string, { owner, limit, before, attention }: StatusFilter) {
    check(!attention || owner === undefined, '待办按公司读取。')
    check(Number.isInteger(limit) && limit >= 1 && limit <= 51, '请核对工作状态查询上限。')
    check(owner === undefined || id(owner), '请核对工作状态员工编号。')
    const args: (number | string)[] = owner === undefined ? [space] : [space, owner]
    if (before !== undefined) {
      check(
        (before?.active === 0 || before?.active === 1) &&
          Number.isSafeInteger(before.updated) &&
          before.updated >= 0 &&
          id(before.id),
        '请核对工作状态游标。',
      )
      args.push(1 - before.active, -before.updated, before.id)
    }
    const query = (attention ? attentionPage : owner === undefined ? all : one)[before === undefined ? 0 : 1]
    return query
      .all(...args, limit)
      .map(({ quota, origin_kind, origin_id, delivery, rework, ...row }) => ({
        ...row,
        kind: 'harness' as const,
        limit: quota,
        ...(origin_kind ? { origin: { kind: origin_kind, id: origin_id } } : {}),
        ...(delivery ? { delivery } : {}),
        ...(rework ? { rework: true as const } : {}),
      }))
  }
  return { save, list, hasEntry }
}
