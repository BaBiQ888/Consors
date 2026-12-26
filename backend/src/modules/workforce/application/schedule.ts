import { openRecurring } from './recurring.ts'
import { record } from '../../../../../shared/contracts/agent-runtime.ts'
import { validAgent, validateAccess } from '../../../generated/worker.js'
import type { EmployeeHarnessPort } from '../../employees/application/ports.ts'
import type { ScheduleRow } from '../contracts.ts'
import { check, type ScheduleCommand, type ScheduleOptions } from './schedule-ports.ts'
import { calendar, watchDigest, digest, key, type Plan, type LocalPlan } from '../domain/schedule.ts'
import { validClockTime } from '../../../../../shared/contracts/work-order.ts'
export { calendar, watchDigest }

const validId = (s: unknown): s is string => typeof s === 'string' && /^[a-zA-Z0-9]{1,64}$/.test(s)
const field = (s: unknown, length: number): s is string =>
  typeof s === 'string' && !!s.trim() && s.length <= length && !/[\0\uFFFD]/.test(s)

function validatePlan(input: unknown) {
  check(
    record(input) &&
      validId(input.owner) &&
      field(input.role, 20) &&
      field(input.title, 60) &&
      field(input.prompt, 400) &&
      typeof input.time === 'string' &&
      validClockTime(input.time) &&
      (input.cadence === 'daily' || input.cadence === 'workdays' || input.cadence === 'weekly') &&
      typeof input.weekday === 'number' && Number.isInteger(input.weekday) &&
      input.weekday >= 0 &&
      input.weekday <= 6 &&
      (input.mode === 'activity' ||
        (input.mode === 'watch' && input.text === undefined) ||
        (input.mode === 'text' && field(input.text, 8000))) &&
      input.authorized === true &&
      input.engine === 'extract',
  )
  try {
    check(validAgent(input.profile), '无效的 AI 设置')
    validateAccess(input.profile, 'private', 'extract')
  } catch (e) {
    check(false, e instanceof Error ? e.message : undefined)
  }
  const { title, prompt, owner, role, cadence, time, weekday, mode } = input
  const plan: Omit<LocalPlan, 'created' | 'company'> = { title, prompt, owner, role, cadence, time, weekday, mode }
  return { plan, source: mode === 'text' && typeof input.text === 'string' ? input.text : null }
}
export function openSchedule({
  repository,
  routeFor,
  enqueue,
  list,
  cancel,
  clock = Date.now,
  settings,
  sessions,
  isClosed,
}: ScheduleOptions) {
  const { due, watched, checkpoint, insert, one, setNext, all, transaction, revoke } = repository
  const snapshot = (space: string) =>
    all(space).map(({ id, plan, next }) => {
      const value: Plan = JSON.parse(plan)
      if (value.mode === 'autonomous') return { ...value, id, next }
      const { company, role, ...summary } = value
      return { ...summary, id, next }
    })
  const recurring = openRecurring({ repository, settings, sessions, isClosed, clock, routeFor })
  function fire(row: ScheduleRow, plan: LocalPlan, slot: number, now: number, manualId?: string) {
    const { space, id } = row
    const job = key(id, manualId ? 'preview' : 'auto', manualId || slot)
    const watch = plan.mode === 'watch' ? watchDigest(list(space), plan.owner, now) : undefined
    if (watch && !manualId) {
      if (watched(space, id) === watch.mark) return
      checkpoint(space, id, watch.mark)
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
    check(source.text !== null)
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
        source: { ...source, text: source.text },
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
  function command(space: string, company: string, data: ScheduleCommand) {
    const { id, operation, input } = data
    check(validId(id))
    const now = clock()
    const row = one(space, id)
    if (operation === 'create' && record(input) && input.mode === 'autonomous') {
      if (!row) check(snapshot(space).length < 24, '每家公司最多可保留 24 条周期计划')
      return recurring.create(space, company, id, data.client, input, row)
    }
    const stored: Plan | undefined = row?.plan ? JSON.parse(row.plan) : undefined
    if (row && stored?.mode === 'autonomous') {
      if (operation === 'preview') check(validId(data.run))
      return recurring.command(row, stored, data)
    }
    if (operation === 'create') {
      const { plan: local, source } = validatePlan(input)
      const plan = { ...local, company, created: now }
      // A repeated HTTP request must not create a second grant or restore a revoked one.
      if (row) {
        check(
          row.plan &&
            JSON.stringify({ ...plan, created: stored?.created }) === row.plan &&
            row.source === source,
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
      insert(
        space,
        id,
        JSON.stringify(plan),
        source,
        calendar(plan, now),
      )
      return
    }
    if (operation === 'revoke') {
      transaction(() => {
        if (row) {
          cancel(space, id)
          revoke(space, id)
        } else insert(space, id, null, null, null)
      })
      return
    }
    check(row && stored && stored.mode !== 'autonomous', '计划已撤销或不存在')
    const plan = stored
    if (operation === 'pause') {
      transaction(() => {
        setNext(null, space, id)
        cancel(space, id)
      })
    } else if (operation === 'resume') {
      if (row.next === null) setNext(calendar(plan, now), space, id)
    } else if (operation === 'preview') {
      check(row.next !== null && validId(data.run), '请先恢复计划再执行')
      fire(row, plan, now, now, data.run)
    } else check(false)
  }
  function tick() {
    if (isClosed?.()) return
    const now = clock()
    recurring.sweep(now)
    for (const row of due(now)) {
      const plan: Plan = JSON.parse(row.plan)
      if (plan.mode === 'autonomous') {
        recurring.due(row, plan, now)
        continue
      }
      // During downtime at most one make-up run is useful. Enqueue and advance
      // in the same database transaction, before the async worker can claim it.
      transaction(() => {
        fire(row, plan, Math.max(row.next, calendar(plan, now, -1)), now)
        setNext(calendar(plan, now), row.space, row.id)
      })
    }
  }
  return {
    command,
    snapshot,
    tick,
    connect(harness: EmployeeHarnessPort) {
      recurring.connect(harness)
      tick()
    },
    close: recurring.close,
    restrict: recurring.restrict,
    checkTurn: recurring.checkTurn,
  }
}
