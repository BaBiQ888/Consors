// One local calendar slot per plan and day. Clock arithmetic in host local time
// avoids slipping by an hour when the offset changes during the night.
import { openRecurring } from './recurring.mjs'
import { beginWork, dueRows } from '../persistence/rows.mjs'
import { createHash } from 'node:crypto'
import { validateAccess } from '../../../generated/worker.mjs'

const key = (...values) =>
  'sc' + createHash('sha256').update(JSON.stringify(values)).digest('hex').slice(0, 48)
const validId = (s) => typeof s === 'string' && /^[a-zA-Z0-9]{1,64}$/.test(s)
const field = (s, length) =>
  typeof s === 'string' && !!s.trim() && s.length <= length && !/[\0\uFFFD]/.test(s)
function check(condition, message = '请检查周期任务、执行时间和授权范围') {
  if (!condition) throw Object.assign(Error(message), { name: 'DutyError' })
}
export function calendar(plan, from, direction = 1) {
  const date = new Date(from)
  const [hour, minute] = plan.time.split(':').map(Number)
  for (let n = 0; n <= 7; n++) {
    const t = new Date(
      date.getFullYear(),
      date.getMonth(),
      date.getDate() + direction * n,
      hour,
      minute,
    )
    if (direction > 0 ? +t <= from : +t > from) continue
    if (plan.cadence === 'weekly' && t.getDay() !== plan.weekday) continue
    if (plan.cadence === 'workdays' && (t.getDay() === 0 || t.getDay() === 6)) continue
    return +t
  }
  throw Error('无法计算下次计划时间')
}
const status = {
  queued: '排队',
  running: '执行中',
  calling: '等待模型',
  designing: '封面制作中',
  budget: '等待额度',
  done: '已交付',
  needsInput: '待补资料',
  failed: '失败',
  uncertain: '待核对',
  cancelled: '已停止',
}
const kind = {
  private: '私聊',
  agent: '自主处理',
  mission: '团队工作',
  delegate: '主管托管',
  audit: '核查',
  reply: '讨论',
  article: '文章',
  cover: '封面',
  revision: '返工',
}
const stamp = (time) => new Date(time).toLocaleString('zh-CN', { hour12: false })
function digest(rows, owner, now) {
  const own = rows
    .filter((r) => r.owner === owner && !r.cycle && r.updated > now - 86400000 && r.updated <= now)
    .sort((a, b) => b.updated - a.updated)
  const summary = [
    '截至 ' + stamp(now) + '，本人最近 24 小时共更新 ' + own.length + ' 次普通值班任务。',
    '已交付 ' +
      own.filter((r) => r.status === 'done').length +
      ' 次，需跟进 ' +
      own.filter((r) => ['budget', 'needsInput', 'failed', 'uncertain'].includes(r.status)).length +
      ' 次。',
  ]
  if (own.length)
    summary.push(
      ...own
        .slice(0, 80)
        .map(
          (r, i) =>
            '记录 ' +
            (i + 1) +
            ' · ' +
            stamp(r.updated) +
            ' · ' +
            (kind[r.kind] || '任务') +
            ' · ' +
            status[r.status] +
            ' · 模型请求 ' +
            Number(!!r.called) +
            ' 次。',
        ),
    )
  return summary.join('\n')
}
// A watch grants access to one employee's receipt metadata only. Neither
// model output nor a previous watch report can feed the next run.
const follow = {
  uncertain: [0, '先核账，勿直接重试'],
  budget: [1, '核对预算后再决定是否继续'],
  needsInput: [2, '核对缺少的资料并补充授权'],
  failed: [3, '核查失败原因与既有费用'],
}
export function watchDigest(rows, owner, now) {
  const seen = new Set()
  const issues = []
  // list() returns newest admissions first. A newer attempt supersedes a
  // failed attempt, but never clears a charge that still needs reconciliation.
  for (const r of rows) {
    if (r.owner !== owner || r.cycle || r.updated > now || !r.target) continue
    if (r.status === 'uncertain' && r.actual == null) {
      issues.push(r)
      seen.add(r.target)
      continue
    }
    if (!r.teamRun && seen.has(r.target)) continue
    seen.add(r.target)
    if (r.status === 'budget' || (!r.teamRun && ['needsInput', 'failed'].includes(r.status)))
      issues.push(r)
  }
  issues.sort((a, b) => follow[a.status][0] - follow[b.status][0] || a.updated - b.updated)
  const mark = key(issues.map((r) => [r.id, r.status]))
  const lines = issues
    .slice(0, 4)
    .map((r, i) =>
      [
        i + 1,
        stamp(r.updated),
        kind[r.kind],
        r.id.slice(-6),
        status[r.status],
        follow[r.status][1],
      ].join(' · '),
    )
  const text = [
    '本次巡检共 ' + issues.length + ' 条异常回执，按优先级列出前 ' + lines.length + ' 条。',
    ...lines,
  ].join('\n')
  return { mark, text, count: issues.length }
}
function validatePlan(input) {
  check(
    input &&
      validId(input.owner) &&
      field(input.role, 20) &&
      field(input.title, 60) &&
      field(input.prompt, 400) &&
      typeof input.time === 'string' &&
      /^([01]\d|2[0-3]):[0-5]\d$/.test(input.time) &&
      ['daily', 'workdays', 'weekly'].includes(input.cadence) &&
      Number.isInteger(input.weekday) &&
      input.weekday >= 0 &&
      input.weekday <= 6 &&
      (input.mode === 'activity' ||
        (input.mode === 'watch' && input.text === undefined) ||
        (input.mode === 'text' && field(input.text, 8000))) &&
      input.authorized === true &&
      input.engine === 'extract',
  )
  try {
    validateAccess(input.profile, 'private', 'extract')
  } catch (e) {
    check(false, e.message)
  }
  const { title, prompt, owner, role, cadence, time, weekday, mode } = input
  return { title, prompt, owner, role, cadence, time, weekday, mode }
}
export function openSchedule({
  db,
  enqueue,
  list,
  cancel,
  clock = Date.now,
  settings,
  sessions,
  isClosed,
}) {
  const due = dueRows(db)
  const watched = db.prepare('SELECT mark FROM watch_checks WHERE space=? AND id=?')
  const checkpoint = db.prepare(`INSERT INTO watch_checks(space,id,mark) VALUES(?,?,?)
    ON CONFLICT(space,id) DO UPDATE SET mark=excluded.mark`)
  const insert = db.prepare('INSERT INTO schedules(space,id,plan,source,next) VALUES(?,?,?,?,?)')
  const one = db.prepare('SELECT * FROM schedules WHERE space=? AND id=?')
  const setNext = db.prepare('UPDATE schedules SET next=? WHERE space=? AND id=?')
  const all = db.prepare(
    'SELECT id,plan,next FROM schedules WHERE space=? AND plan IS NOT NULL ORDER BY rowid DESC',
  )

  const snapshot = (space) =>
    all.all(space).map(({ id, plan, next }) => {
      const { company, role, ...summary } = JSON.parse(plan)
      return { ...summary, id, next }
    })
  function transaction(fn) {
    beginWork(db)
    try {
      fn()
      db.exec('COMMIT')
    } catch (e) {
      db.exec('ROLLBACK')
      throw e
    }
  }
  const recurring = openRecurring({
    db,
    settings,
    sessions,
    isClosed,
    clock,
    transaction,
    calendar,
    check,
    one,
    all,
    watched,
    checkpoint,
    insert,
  })
  function fire(row, plan, slot, now, manualId) {
    const { space, id } = row
    const job = key(id, manualId ? 'preview' : 'auto', manualId || slot)
    const watch = plan.mode === 'watch' ? watchDigest(list(space), plan.owner, now) : undefined
    if (watch && !manualId) {
      if (watched.get(space, id)?.mark === watch.mark) return
      checkpoint.run(space, id, watch.mark)
      if (!watch.count) return
    }
    const source = {
      id: key(job, 'source'),
      name: watch
        ? '本人异常巡检.md'
        : plan.mode === 'activity'
          ? '本人值班记录.md'
          : '周期资料快照.md',
      text:
        watch?.text ??
        (plan.mode === 'activity' ? digest(list(space), plan.owner, now) : row.source),
    }
    const target = key(job, 'task')
    enqueue(
      space,
      plan.company,
      {
        id: job,
        target,
        kind: 'private',
        engine: 'extract',
        name: '周期任务 · 本地 Pi',
        role: plan.role,
        prompt: plan.prompt,
        source,
        scope: { company: plan.company, owner: plan.owner, task: target, source: source.id },
        profile: { model: null, tools: ['build_brief'], system: '' },
      },
      {
        id,
        slot,
        manual: !!manualId,
        title: plan.title,
        prompt: plan.prompt,
        sourceName: source.name,
        sourceSize: source.text.length,
      },
    )
  }
  function command(space, company, data) {
    const { id, operation, input } = data
    check(validId(id))
    const now = clock()
    const row = one.get(space, id)
    if (operation === 'create' && input?.mode === 'autonomous') {
      if (!row) check(snapshot(space).length < 24, '每家公司最多可保留 24 条周期计划')
      return recurring.create(space, company, id, data.client, input, row)
    }
    if (row?.plan && JSON.parse(row.plan).mode === 'autonomous') {
      if (operation === 'preview') check(validId(data.run))
      return recurring.command(row, data)
    }
    if (operation === 'create') {
      const plan = { ...validatePlan(input), company, created: now }
      // A repeated HTTP request must not create a second grant or restore a revoked one.
      if (row) {
        check(
          row.plan &&
            JSON.stringify({ ...plan, created: JSON.parse(row.plan).created }) === row.plan &&
            row.source === (plan.mode === 'text' ? input.text : null),
          '计划已变更或撤销，请刷新后重试',
        )
        return
      }
      const schedules = snapshot(space)
      check(schedules.length < 24, '每家公司最多可保留 24 条周期计划')
      if (plan.mode === 'watch')
        check(
          !schedules.some((s) => s.mode === 'watch' && s.owner === plan.owner),
          '该员工已有巡检计划，请先核对或撤销旧授权。',
        )
      insert.run(
        space,
        id,
        JSON.stringify(plan),
        plan.mode === 'text' ? input.text : null,
        calendar(plan, now),
      )
      return
    }
    if (operation === 'revoke') {
      transaction(() => {
        if (row) {
          cancel(space, id)
          db.prepare('DELETE FROM watch_checks WHERE space=? AND id=?').run(space, id)
          db.prepare(
            'UPDATE schedules SET plan=NULL,source=NULL,next=NULL WHERE space=? AND id=?',
          ).run(space, id)
        } else insert.run(space, id, null, null, null)
      })
      return
    }
    check(row?.plan, '计划已撤销或不存在')
    const plan = JSON.parse(row.plan)
    if (operation === 'pause') {
      transaction(() => {
        setNext.run(null, space, id)
        cancel(space, id)
      })
    } else if (operation === 'resume') {
      if (row.next === null) setNext.run(calendar(plan, now), space, id)
    } else if (operation === 'preview') {
      check(row.next !== null && validId(data.run), '请先恢复计划再试跑')
      fire(row, plan, now, now, data.run)
    } else check(false)
  }
  function tick() {
    if (isClosed?.()) return
    const now = clock()
    recurring.sweep(now)
    for (const row of due(now)) {
      const plan = JSON.parse(row.plan)
      if (plan.mode === 'autonomous') {
        recurring.due(row, plan, now)
        continue
      }
      // During downtime at most one make-up run is useful. Enqueue and advance
      // in the same database transaction, before the async worker can claim it.
      transaction(() => {
        fire(row, plan, Math.max(row.next, calendar(plan, now, -1)), now)
        setNext.run(calendar(plan, now), row.space, row.id)
      })
    }
  }
  return {
    command,
    snapshot,
    tick,
    connect(harness) {
      recurring.connect(harness)
      tick()
    },
    close: recurring.close,
    restrict: recurring.restrict,
    checkTurn: recurring.checkTurn,
  }
}
