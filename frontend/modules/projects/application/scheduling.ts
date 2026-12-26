import { profileOf } from '../../../../shared/domain/employees/agent'
import { limits, type DeliveryProject, type Plan, type Step } from '../../../../shared/domain/projects/deliveryProject'
import { uid } from '../../../../shared/domain/office/journal'
import type { Company, Staff } from '../../../../shared/domain/office/model'
import { occupiedBy } from '../../../../shared/domain/office/people'
import { reserved } from '../../../../shared/domain/collaboration/project'
import type { Seed } from '../../platform/application/workspace'

export type ScheduleSlot = {
  id: string
  start: number
  end: number
  slack: number
  critical: boolean
  // A resource wait affects the forecast but never shares another task's result.
  waitingFor?: string
  waitReason?: 'owner' | 'capacity'
}

export type ProjectSchedule = {
  minutes: number
  effort: number
  peak: number
  slots: ScheduleSlot[]
}

type Timing = Pick<Step, 'id' | 'owner' | 'minutes' | 'deps'> & Partial<Pick<Step, 'title'>>

function graph63(steps: Timing[]) {
  if (!Array.isArray(steps) || !steps.length || steps.length > limits.steps)
    throw Error('请安排 1 至 ' + limits.steps + ' 项任务。')
  const byId = new Map<string, Timing>()
  for (const step of steps) {
    if (!step || !step.id || byId.has(step.id)) throw Error('任务编号缺失或重复。')
    if (!step.owner) throw Error('请为每项任务选择执行人。')
    if (!Number.isInteger(step.minutes) || step.minutes < 1 || step.minutes > limits.minutes)
      throw Error('每项任务的预计耗时须为 1 至 ' + limits.minutes + ' 的整数分钟。')
    if (!Array.isArray(step.deps) || new Set(step.deps).size !== step.deps.length)
      throw Error('请检查重复的前置任务。')
    byId.set(step.id, step)
  }
  const seen = new Set<string>()
  const path: string[] = []
  function visit(id: string) {
    const step = byId.get(id)
    if (!step) throw Error('找不到前置任务，请重新选择。')
    if (seen.has(id)) return
    const repeat = path.indexOf(id)
    if (repeat !== -1) {
      const names = path
        .slice(repeat)
        .concat(id)
        .map((key) => byId.get(key)?.title || '未命名任务')
      throw Error('循环依赖 · ' + names.join(' → ') + '。请取消其中一条依赖。')
    }
    path.push(id)
    step.deps.forEach(visit)
    path.pop()
    seen.add(id)
  }
  steps.forEach((step) => visit(step.id))
}

// Simulate the execution queue at completion boundaries, in editor order.
// Model the selected lane and worker as additional precedence edges only for
// computing slack. Changing resource pressure never changes the execution DAG.
export function scheduleSteps(steps: Timing[], limit = 3): ProjectSchedule {
  graph63(steps)
  if (!Number.isInteger(limit) || limit < 1 || limit > 3) throw Error('请选择 1 至 3 人并行。')
  const slots: ScheduleSlot[] = []
  const booked = new Map<string, ScheduleSlot>()
  const lastOwner = new Map<string, ScheduleSlot>()
  const lanes: (ScheduleSlot | undefined)[] = Array(limit).fill(undefined)
  const parents = new Map<string, Set<string>>()
  let time = 0,
    peak = 0
  while (booked.size < steps.length) {
    for (const step of steps) {
      if (booked.has(step.id)) continue
      const own = lastOwner.get(step.owner)
      if (own && own.end > time) continue
      if (step.deps.some((id) => (booked.get(id)?.end ?? Infinity) > time)) continue
      // Prefer the earliest free lane, including unused lanes. Unneeded ties to
      // a just-completed task would otherwise mark it critical without cause.
      const lane = lanes.reduce(
        (best, s, i) => ((s?.end ?? 0) < (lanes[best]?.end ?? 0) ? i : best),
        0,
      )
      const prev = lanes[lane]
      if (prev && prev.end > time) break
      const slot: ScheduleSlot = {
        id: step.id,
        start: time,
        end: time + step.minutes,
        slack: 0,
        critical: false,
      }
      const after = new Set(step.deps)
      const readyAt = Math.max(0, ...step.deps.map((id) => booked.get(id)!.end))
      if (time > readyAt) {
        slot.waitReason = own?.end === time ? 'owner' : 'capacity'
        slot.waitingFor = slot.waitReason === 'owner' ? own?.id : prev?.id
      }
      if (own) after.add(own.id)
      if (prev) after.add(prev.id)
      parents.set(step.id, after)
      lanes[lane] = slot
      booked.set(step.id, slot)
      lastOwner.set(step.owner, slot)
      slots.push(slot)
    }
    const running = lanes.filter((slot): slot is ScheduleSlot => !!slot && slot.end > time)
    peak = Math.max(peak, running.length)
    time = Math.min(...running.map((s) => s.end))
  }
  const minutes = Math.max(...slots.map((s) => s.end))
  const finishBy = new Map<string, number>()
  for (const slot of slots.slice().reverse()) {
    const last = finishBy.get(slot.id) ?? minutes
    slot.slack = last - slot.end
    slot.critical = slot.slack === 0
    for (const id of parents.get(slot.id)!)
      finishBy.set(id, Math.min(finishBy.get(id) ?? minutes, slot.start + slot.slack))
  }
  return { slots, minutes, peak, effort: steps.reduce((sum, s) => sum + s.minutes, 0) }
}

export const occupiedStatuses = ['queued', 'running', 'calling', 'designing', 'budget']
export function staffScheduleStatus(c: Company, s: Staff) {
  const busy =
    !!c.m17?.suspended.includes(s.id) ||
    !!reserved(c, s.id) ||
    c.tasks.some((t) => occupiedBy(t, s.id)) ||
    !!c.duty?.ledger?.jobs?.some((j) => j.owner === s.id && occupiedStatuses.includes(j.status))
  const profile = profileOf(s)
  const canExtract = profile.tools.includes('build_brief')
  return { busy, canExtract }
}
// Prefer an available employee with local permissions, then balance the
// assigned workload. Keep company order for ties.
export function nextScheduleStep(c: Company, steps: Step[]): Step {
  const pool = c.staff.map((person) => {
    const { busy, canExtract } = staffScheduleStatus(c, person)
    const rank = Number(busy) * 2 + Number(!canExtract)
    const load = steps.reduce(
      (sum, s) => sum + (s.owner === person.id && Number.isFinite(s.minutes) ? s.minutes : 0),
      0,
    )
    return { id: person.id, rank, load }
  })
  const owner = pool.sort((a, b) => a.rank - b.rank || a.load - b.load)[0]
  return {
    id: uid(),
    title: '',
    owner: owner?.id ?? '',
    kind: 'facts',
    minutes: 15,
    prompt: '',
    deps: [],
  }
}

export function blankSchedulePlan(c: Company, now = Date.now()): Plan {
  const due = new Date(now)
  due.setDate(due.getDate() + 1)
  due.setHours(18, 0, 0, 0)
  return { title: '', goal: '', source: '', due: due.getTime(), steps: [nextScheduleStep(c, [])] }
}

function planSteps63(c: Company, prompts: Record<Step['kind'], [string, string]>): Step[] {
  const steps: Step[] = []
  function add(kind: Step['kind'], minutes: number, deps: string[] = []) {
    const [title, prompt] = prompts[kind]
    steps.push({ ...nextScheduleStep(c, steps), id: kind, kind, title, prompt, minutes, deps })
  }
  add('facts', 20)
  add('actions', 15)
  add('risks', 10)
  add('summary', 10, ['facts', 'actions', 'risks'])
  return steps
}

export function exampleSchedulePlan(c: Company, now = Date.now()): Plan {
  return {
    title: '山野书店读书会',
    goal: '为店长整理读书会筹备简报，核对活动信息、分工和待确认风险，保留原文行号。',
    source: [
      '山野书店周六下午两点在二楼举办读书会，共开放 36 个预约名额。',
      '每位读者可带一本旧书参加交换。',
      '小周负责在周四前提交报名名单，小林负责在周五前完成座位布置。',
      '现场摄影授权尚未确认，活动照片暂不对外发布。',
    ].join('\n'),
    due: blankSchedulePlan(c, now).due,
    steps: planSteps63(c, {
      facts: ['核对活动信息', '提取时间、场地、预约名额与换书规则，注明行号。'],
      actions: ['梳理筹备分工', '保留负责人、各项准备事项和期限。'],
      risks: ['核查发布风险', '标出尚未确认的授权和发布限制。'],
      summary: ['汇编店长简报', '汇总三份交稿，保留原文行号以便复核。'],
    }),
  }
}

export function seededSchedulePlan(c: Company, seed: Seed, now = Date.now()): Plan {
  return {
    due: blankSchedulePlan(c, now).due,
    steps: planSteps63(c, {
      facts: ['核对关键事实', '摘录关键事实、日期和数量，保留原文行号。'],
      actions: ['整理行动清单', '列出待办事项、负责人和时限。'],
      risks: ['核查风险', '摘录风险、限制和尚未确认的事项。'],
      summary: ['汇编项目简报', '汇总各份交稿，保留原文行号以便复核。'],
    }),
    title: seed.name,
    goal: seed.goal?.trim() || '整理事实、行动与风险，汇编为带行号的简报。',
    source: seed.text,
  }
}

// Explicit field selection prevents copying approval, version or event data.
export function draftSchedulePlan(plan: Plan): Plan {
  const { title, goal, source, due, steps } = plan
  return {
    title,
    goal,
    source,
    due,
    steps: steps.map((step) => ({ ...step, deps: [...step.deps] })),
  }
}

export function scheduleLocked(p: DeliveryProject) {
  return p.events.some((e) => e.type !== 'create' && e.type !== 'plan')
}

export function withoutScheduleStep(steps: Step[], id: string): Step[] {
  if (!steps.some((step) => step.id === id) || steps.length <= 1)
    throw Error('请至少保留一项任务。')
  return steps
    .filter((step) => step.id !== id)
    .map((s) => ({ ...s, deps: s.deps.filter((dep) => dep !== id) }))
}

export function scheduleLocalTime(ms: number) {
  if (!Number.isFinite(ms)) return ''
  const d = new Date(ms)
  if (!Number.isFinite(d.getTime())) return ''
  const two = (v: number) => String(v).padStart(2, '0')
  return (
    [String(d.getFullYear()).padStart(4, '0'), two(d.getMonth() + 1), two(d.getDate())].join('-') +
    'T' +
    two(d.getHours()) +
    ':' +
    two(d.getMinutes())
  )
}
export function parseScheduleTime(input: string) {
  const ms = Date.parse(input)
  return Number.isFinite(ms) && scheduleLocalTime(ms) === input ? ms : NaN
}
