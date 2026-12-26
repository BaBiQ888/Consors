import type { Company } from '../office/model'
import type { ScheduleCommand } from './operations'
import { maxWorkers, scope, type Order } from '../collaboration/teamwork'
import { teamTicket } from '../platform/backgroundTeams'
import { collect } from '../platform/brief'
import { profileOf, validateAccess } from './agent'
import { uid } from '../office/journal'
import { infer } from './plan'
import { assigned, candidates, localAssignments, supervisors } from './supervision'
import { skills, type Skill } from '../office/people'
import { stages } from '../collaboration/project'
import { validateSource } from '../platform/work'
import { validClockTime } from '../../contracts/work-order'

export const focuses = {
  urgent: '紧急优先',
  due: '期限优先',
  review: '优先验收',
}
export type Focus = keyof typeof focuses
type Origin = 'task' | 'project' | 'receipt' | 'meeting' | 'team'
export type Signal = {
  id: string
  origin: Origin
  target: string
  title: string
  reason: string
  next: string
  priority: number
  due?: number
}
const hour = 3600000

// Only unambiguous company-local dates are ranked. Anchor relative dates to
// when the user set the deadline, not to when they reopen the dashboard.
export function deadline(raw: string, anchor: number) {
  const s = raw.trim()
  const match = /^(\d{4})-(\d\d)-(\d\d)(?:[ T](\d{1,2}):(\d\d))?$/.exec(s)
  if (match) {
    const [, year, month, date, hh = '23', mm = '59'] = match
    const d = new Date(+year, +month - 1, +date, +hh, +mm, 59, 999)
    if (
      d.getFullYear() === +year &&
      d.getMonth() === +month - 1 &&
      d.getDate() === +date &&
      d.getHours() === +hh &&
      d.getMinutes() === +mm
    )
      return +d
    return
  }
  const when = /^(今天|明天|明早|今晚)\s*(\d{1,2})\s*(?:点(?:\s*(\d{1,2})\s*分)?|:(\d\d))$/.exec(s)
  if (!when) return
  const [, day, h, m, colon] = when
  let hh = +h
  const mm = Number(m || colon || 0)
  if (hh > 23 || mm > 59 || (day === '明早' && hh >= 12)) return
  if (day === '今晚' && hh < 12) hh += 12
  const d = new Date(anchor)
  d.setDate(d.getDate() + Number(day.startsWith('明')))
  d.setHours(hh, mm, 59, 999)
  if (d.getHours() === hh && d.getMinutes() === mm) return +d
}

const taskState = {
  blocked: ['待补资料', '核对缺少的资料，再由 CEO 决定是否补授权'],
  failed: ['执行失败', '核查原单和费用后再决定是否重试'],
  paused: ['已暂停', '核对阻塞原因，再决定是否恢复'],
  review: ['待验收', '对照要求验收，记录需修改的部分'],
} as const

export function scan(c: Company, focus: Focus, now = Date.now()) {
  const out: Signal[] = []
  const teams = c.duty?.ledger?.teams || []
  const deadlines = new Map<string, { raw: string; at: number }>()
  const add = (
    origin: Origin,
    target: string,
    title: string,
    why: string,
    next: string,
    category: Focus,
    due?: { raw: string; at: number },
    charge = false,
  ) => {
    const at = due && deadline(due.raw, due.at)
    const overdue = at !== undefined && at < now
    const soon = at !== undefined && at >= now && at <= now + 24 * hour
    const hint = !due
      ? ''
      : ' · ' +
        (at === undefined ? '期限待核实 ' : overdue ? '逾期 ' : soon ? '24 小时内到期 ' : '截止 ') +
        due.raw
    const matches = focus === category || (focus === 'due' && (overdue || soon))
    // Potential duplicate charges always come first, independent of the CEO's focus.
    const priority = charge
      ? 100
      : (overdue ? 60 : soon ? 44 : category === 'urgent' ? 36 : 20) + (matches ? 30 : 0)
    out.push({
      id: origin + '-' + target,
      origin,
      target,
      title,
      due: at,
      next,
      priority,
      reason: why + hint,
    })
  }
  for (const meeting of c.m16?.meetings ?? []) {
    meeting.issues.forEach((issue, i) => {
      const r = issue.resolution
      if (r?.task && r.due) deadlines.set(r.task, { raw: r.due, at: r.at })
      if (!r)
        add(
          'meeting',
          meeting.id + '-' + i,
          issue.title,
          '议题未决 · ' + meeting.title,
          '回到会议核对发言并作出决议',
          'urgent',
        )
    })
  }
  const names = new Map(c.staff.map((s) => [s.id, s.name]))
  for (const t of c.tasks) {
    if (t.state === 'done' || t.state === 'doing' || t.state === 'stopped') continue
    // Do not recursively dispatch a report on a previous dispatch.
    if (
      (t.id.startsWith('m35') && t.work?.plan) ||
      (t.work?.sourceName === '本人异常巡检.md' && t.work.name === '周期任务 · 本地 Pi')
    )
      continue
    const [label, action] = taskState[t.state]
    add(
      'task',
      t.id,
      t.title,
      label + ' · ' + (names.get(t.owner) || '原员工'),
      action,
      t.state === 'review' ? 'review' : 'urgent',
      deadlines.get(t.id),
    )
  }
  for (const p of c.projects ?? []) {
    if (p.stage === 'archived' || p.stage === 'cancelled') continue
    const action =
      p.stage === 'review'
        ? '核对正文和封面后验收'
        : p.stage === 'decision'
          ? '回到选题会确认方向'
          : p.stage === 'failed'
            ? '核对失败原因再决定是否恢复'
            : '跟进当前进度和负责人'
    const kind =
      p.stage === 'review'
        ? 'review'
        : p.stage === 'decision' || p.stage === 'failed'
          ? 'urgent'
          : 'due'
    add(
      'project',
      p.id,
      p.title,
      '项目' + stages[p.stage],
      action,
      kind,
      p.due ? { raw: p.due, at: p.created } : undefined,
    )
  }
  for (const team of teams) {
    if (team.status === 'running') continue
    const billing = team.status === 'interrupted'
    add(
      'team',
      team.id,
      team.goal,
      team.phase,
      billing ? '先核账，勿重复派工' : '核对团队调用上限',
      'urgent',
      undefined,
      billing,
    )
  }
  const tracked = new Set(teams.map((j) => j.id))
  for (const r of c.duty?.ledger?.jobs || []) {
    if (r.teamRun && tracked.has(r.teamRun)) continue
    const billing = r.status === 'uncertain' && r.actual == null
    if (!billing && r.status !== 'budget') continue
    add(
      'receipt',
      r.id,
      '值班回执 · ' + r.id.slice(-6),
      billing ? '请求费用待核实' : '额度不足',
      billing ? '核对供应商账单，未核对前勿重试' : '核对公司与项目额度',
      'urgent',
      undefined,
      billing,
    )
  }
  return out.sort(
    (a, b) =>
      b.priority - a.priority ||
      (a.due ?? Infinity) - (b.due ?? Infinity) ||
      Number(a.origin === 'meeting') - Number(b.origin === 'meeting'),
  )
}

export type Brief = {
  focus: Focus
  selected: string[]
  lead: string
  cross: boolean
  notes?: { name: string; text: string; goal: string }
}

type Receipt = { id: string; mark: string; at: number }
export type M35Data = { receipts: Receipt[] }
export function validM35(data: unknown, _c: Company): data is M35Data {
  const d = data as M35Data
  return (
    !!d &&
    typeof d === 'object' &&
    Object.keys(d).join() === 'receipts' &&
    Array.isArray(d.receipts) &&
    d.receipts.length <= 40 &&
    d.receipts.every(
      (r) =>
        !!r &&
        Object.keys(r).sort().join() === 'at,id,mark' &&
        typeof r.id === 'string' &&
        /^m35[a-z0-9]{1,61}$/.test(r.id) &&
        typeof r.mark === 'string' &&
        /^[a-f0-9]{16}$/.test(r.mark) &&
        Number.isSafeInteger(r.at) &&
        r.at >= 0 &&
        r.at <= 8640000000000000,
    ) &&
    new Set(d.receipts.map((r) => r.id)).size === d.receipts.length
  )
}

// Non-secret duplicate hint only. Authorization checks compare the full
// live proposal, never this fingerprint. No note text or grant is persisted.
function fingerprint(value: unknown) {
  const text = JSON.stringify(value)
  let a = 0x811c9dc5,
    b = 0x9e3779b9
  for (let i = 0; i < text.length; i++) {
    a = Math.imul(a ^ text.charCodeAt(i), 0x01000193)
    b = Math.imul(b ^ text.charCodeAt(text.length - 1 - i), 0x5bd1e995)
  }
  return [a, b].map((x) => (x >>> 0).toString(16).padStart(8, '0')).join('')
}
export function poolFor(c: Company, lead: string, cross: boolean) {
  const manager = supervisors(c).find((s) => s.id === lead)
  return manager
    ? candidates(c, manager)
        .filter((p) => cross || p.relation !== 'partner')
        .sort((a, b) => Number(a.relation === 'partner') - Number(b.relation === 'partner'))
        .slice(0, maxWorkers)
    : []
}

export function propose(c: Company, input: Brief, now = Date.now()) {
  const { focus, selected, notes, lead, cross } = input
  if (!Object.hasOwn(focuses, focus)) throw Error('请选择经营目标。')
  const items = notes ? [] : scan(c, focus, now).filter((s) => selected.includes(s.id))
  if (!notes && (!items.length || items.length !== selected.length || items.length > 4))
    throw Error('请选择 1 至 4 条仍待跟进的事项。')
  const source = {
    id: 'preview',
    name: notes ? notes.name.trim() : '公司待办清单.md',
    text: notes
      ? notes.text
      : items
          .map(
            (x, i) =>
              '第 ' +
              (i + 1) +
              ' 项 · ' +
              x.title.replace(/\s+/g, ' ') +
              ' · ' +
              x.reason.replace(/\s+/g, ' ') +
              ' · 建议跟进 ' +
              x.next +
              '。',
          )
          .join('\n'),
  }
  validateSource(source)
  const title = notes ? notes.goal.trim() || '整理材料' : focuses[focus]
  // The generic team planner also treats “提炼” as a standalone summary.
  // “提炼风险” and “总结行动” request just one kind of deliverable.
  const prompt = (notes?.goal.trim() || '').replace(
    /(?:提炼|总结|概述)(?=风险|行动|待办|标题)/g,
    '整理',
  )
  const groups = collect(title, source, true)
  const supported: Skill[] = (['facts', 'actions', 'risks'] as const).filter(
    (k) => groups[k].length,
  )
  if (!supported.length) throw Error('资料缺少正文。请补充完整内容。')
  const wants = infer(prompt)
  const missing = wants.filter((s) => !supported.includes(s === 'titles' ? 'facts' : s))
  if (missing.length)
    throw Error(
      '原文缺少「' + missing.map((k) => skills[k]).join('、') + '」依据，请调整目标或补充资料。',
    )
  const goal = wants.length ? prompt : title + ' · ' + supported.map((k) => skills[k]).join('、')
  const order: Order = {
    lead,
    pool: poolFor(c, lead, cross).map((p) => p.member.id),
    goal,
    engine: 'extract',
    allowSkills: false,
    authorized: true,
    source,
  }
  const { delegation } = scope(c, order)
  const plan = assigned(delegation, { assignments: localAssignments(delegation, goal) })
  const mark = fingerprint([c.id, goal, items.map((s) => s.id), source.text])
  return { company: c.id, order: { ...order, authorized: false }, delegation, plan, mark }
}

export function stateOf(c: Company, id: string) {
  const task = c.tasks.find((t) => t.id === id)
  const team = c.duty?.ledger?.teams?.find((r) => r.id === id)
  const run = c.m13?.runs.find((r) => r.id === id)
  return { task, team, run }
}

// The UI commits this receipt before contacting the service. A lost response
// can be retried with the original ID; SQLite suppresses duplicate deliveries.
export function authorize(
  c: Company,
  input: Brief,
  shown: ReturnType<typeof propose>,
  consent: boolean,
  now = Date.now(),
) {
  if (consent !== true || shown.company !== c.id) throw Error('请核对当前公司和本单授权。')
  const current = propose(c, input, now)
  if (JSON.stringify(shown) !== JSON.stringify(current))
    throw Error('事项或分工已经变化，请重新核对。')
  const history = c.m35?.receipts ?? []
  const old = history.find((r) => r.mark === current.mark)
  if (old) {
    const { task, team, run } = stateOf(c, old.id)
    if (task || team || run?.status === 'review') throw Error('同一份计划已有记录，请打开原单。')
  }
  const reuse = old && !stateOf(c, old.id).run ? old.id : undefined
  const id = reuse || 'm35' + uid()
  const ticket = teamTicket(c, {
    ...current.order,
    authorized: true,
    source: { ...current.order.source, id },
  })
  ticket.id = id
  if (!reuse) {
    c.m35 = { receipts: [{ id, at: now, mark: current.mark }, ...history].slice(0, 40) }
  }
  return ticket
}

export function watchOrder(
  c: Company,
  owner: string,
  time: string,
  id: string,
  consent: boolean,
): ScheduleCommand {
  if (consent !== true) throw Error('请单独确认巡检授权。')
  const employee = c.staff.find((s) => s.id === owner)
  if (!employee || !validClockTime(time)) throw Error('请核对员工与时间。')
  const allowed = profileOf(employee)
  validateAccess(allowed, 'private', 'extract')
  return {
    action: 'schedule',
    operation: 'create',
    id,
    input: {
      owner,
      role: employee.role,
      time,
      weekday: 1,
      cadence: 'daily',
      mode: 'watch',
      title: '值班异常巡检',
      prompt: '按紧急程度核对回执，列出下一步行动。',
      engine: 'extract',
      authorized: true,
      profile: { model: null, system: '', tools: ['build_brief'] },
    },
  }
}
