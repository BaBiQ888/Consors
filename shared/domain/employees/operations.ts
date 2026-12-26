import type { Company, Staff, Task } from '../office/model'
import type { Profile } from './agent'
import type { Receipt } from '../../application/duty'
import type { Delivery } from '../../contracts/runtime/contracts'
import { involved } from '../office/people'
import { log } from '../office/journal'
import { stages } from '../collaboration/project'

export const cadence = { daily: '每天', workdays: '周一至周五', weekly: '每周' }
export const week = ['日', '一', '二', '三', '四', '五', '六']
export const isCadence = (value: unknown): value is keyof typeof cadence =>
  typeof value === 'string' && Object.hasOwn(cadence, value)
export type ScheduleBase = {
  owner: string
  title: string
  prompt: string
  cadence: keyof typeof cadence
  time: string
  weekday: number
  mode: 'activity' | 'text' | 'watch'
}
type ScheduleTiming = { id: string; created: number; next: number | null }
export type AutonomousSchedule = Omit<ScheduleBase, 'mode'> &
  ScheduleTiming & {
    mode: 'autonomous'
    version: string
    count: number
    remaining: number
    expires: number
    limit: number
    last?: string
    issue?: string
    locked?: boolean
  }
export type AutonomousScheduleInput = {
  cadence?: ScheduleBase['cadence']
  weekday?: number
  mode: 'autonomous'
  engine: 'model'
  authorized: true
  title: string
  time: string
  count: number
  order: {
    owner: string
    engine: 'model'
    approved: true
    goal: string
    source: string
    limit: number
    grants: unknown[]
    employees: { id: string; name: string; role: string; profile: Profile }[]
    routes: { owner: string; alias: string; model: string; destination: string }[]
    preferences: { owner: string; text: string }[]
  }
}
export type Schedule = (ScheduleBase & ScheduleTiming) | AutonomousSchedule
export type Cycle = Pick<ScheduleBase, 'title' | 'prompt'> & {
  id: string
  slot: number
  manual: boolean
  sourceName: string
  sourceSize: number
}
export type ScheduleCommand = { action: 'schedule'; id: string } & (
  | { operation: 'pause' | 'resume' | 'revoke' }
  | { operation: 'preview'; run: string }
  | { operation: 'create'; input: AutonomousScheduleInput }
  | {
      operation: 'create'
      input: ScheduleBase & {
        authorized: boolean
        text?: string
        profile: Profile
        role: string
        engine: 'extract'
      }
    }
)

// A local extract schedule runs without a model. The panel and the company
// assistant submit the same command shape for it.
export function extractScheduleInput(
  person: Pick<Staff, 'id' | 'role'> & { profile: Pick<Profile, 'tools'> },
  plan: Omit<ScheduleBase, 'owner'>,
  text: string | undefined,
  authorized: boolean,
) {
  return {
    ...plan,
    owner: person.id,
    title: plan.title.trim(),
    prompt: plan.prompt.trim(),
    role: person.role,
    engine: 'extract' as const,
    authorized,
    profile: { model: null, system: '', tools: person.profile.tools },
    text: plan.mode === 'text' ? text : undefined,
  }
}

export const day = (time: number) => {
  const d = new Date(time)
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()]
    .map((n) => String(n).padStart(2, '0'))
    .join('-')
}
export const stamp = (time: number) =>
  new Date(time).toLocaleString('zh-CN', {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
export const repetition = (s: Pick<ScheduleBase, 'time' | 'cadence' | 'weekday'>) =>
  cadence[s.cadence] + (s.cadence === 'weekly' ? week[s.weekday] : '') + ' ' + s.time

// Browser-side pending records don't exist for runs started by the server.
// Persist a terminal task once, then let DutyClient acknowledge the same save.
export function receiveCycle(c: Company, r: Receipt, result?: Delivery) {
  const cycle = r.cycle
  const owner = c.staff.find((s) => s.id === r.owner)
  if (
    !cycle ||
    !owner ||
    r.kind !== 'private' ||
    r.engine !== 'extract' ||
    c.tasks.some((t) => t.id === r.target) ||
    c.tasks.length >= 10000
  )
    return
  const success = r.status === 'done' && !!result?.output.body
  if (!success && r.status !== 'failed') return
  const title = (cycle.manual ? '手动' : '定时') + ' · ' + cycle.title + ' · ' + stamp(cycle.slot)
  const task: Task = {
    id: r.target,
    owner: r.owner,
    title,
    round: 1,
    state: success ? 'review' : 'failed',
    created: r.created,
    started: r.started || r.created,
    elapsed: 0,
    work: {
      name: r.name,
      attempt: r.id,
      prompt: cycle.prompt,
      sourceName: cycle.sourceName,
      sourceSize: cycle.sourceSize,
      engine: 'extract',
      finished: r.updated,
      step: success ? '等待验收' : '执行失败',
      trace: [
        cycle.manual ? '手动执行' : '周期触发',
        '本地 Pi 摘录',
        success ? '已提交 Markdown' : '执行失败',
      ],
      message: success ? undefined : r.message || '请核对周期资料',
      body: result?.output.body,
      usage: result?.output.usage,
    },
  }
  c.tasks.unshift(task)
  const note = owner.name + (success ? ' 提交了' : ' 未完成') + '「' + title + '」'
  log(c, note)
  return note
}

const states = {
  doing: '进行中',
  paused: '暂停',
  review: '待验收',
  done: '已验收',
  blocked: '待补资料',
  failed: '执行失败',
  stopped: '已停止',
}
type Entry = { text: string; task?: string; at: number; scheduled?: boolean }
export function daily(c: Company, now = Date.now()) {
  const today = day(now)
  const plans = c.duty?.ledger?.schedules || []
  const receipts = c.duty?.ledger?.jobs || []
  const tasks = c.tasks.filter((t) => !!t.work)
  const projects = c.projects || []
  const onDay = (time?: number) => !!time && day(time) === today && time <= now
  const since = now - 86400000
  const recent = (time?: number) => !!time && time > since && time <= now
  const shipped = tasks.filter((t) => t.work?.body && recent(t.work.finished))
  const calls = receipts.filter((r) => recent(r.called))
  const pending: Entry[] = [
    ...tasks
      .filter((t) => ['review', 'failed', 'blocked'].includes(t.state))
      .map((t) => ({
        text: states[t.state] + ' · ' + t.title,
        task: t.id,
        at: t.work!.finished || t.created,
      })),
    ...projects
      .filter((p) => ['review', 'decision', 'failed'].includes(p.stage))
      .map((p) => ({
        text: stages[p.stage] + ' · ' + p.title,
        at: p.posts.at(-1)?.time || p.created,
      })),
    ...receipts
      .filter((r) => r.status === 'budget' || r.status === 'uncertain')
      .map((r) => ({
        text:
          (r.status === 'budget' ? '需追加额度' : '需核对账单') +
          ' · ' +
          (tasks.find((t) => t.id === r.target)?.title ||
            projects.find((p) => p.id === r.target)?.title ||
            r.name),
        at: r.updated,
      })),
  ].sort((a, b) => b.at - a.at)
  const staff = c.staff.map((s) => {
    const entries: Entry[] = []
    for (const t of tasks) {
      if (!involved(t, s.id)) continue
      if (
        onDay(t.work!.finished) ||
        onDay(t.created) ||
        ['doing', 'blocked', 'failed'].includes(t.state)
      ) {
        entries.push({
          text: states[t.state] + ' · ' + t.title,
          task: t.id,
          at: t.work!.finished || t.created,
          scheduled: ['doing', 'blocked', 'failed'].includes(t.state),
        })
      }
    }
    for (const p of projects) {
      if (!Object.values(p.members).some((m) => m.id === s.id)) continue
      const updated = p.posts.at(-1)?.time || p.created
      if (onDay(updated) || !['archived', 'cancelled'].includes(p.stage)) {
        entries.push({
          text: stages[p.stage] + ' · ' + p.title,
          at: updated,
          scheduled: !['review', 'archived', 'cancelled'].includes(p.stage),
        })
      }
    }
    for (const plan of plans) {
      if (plan.owner === s.id && plan.next && day(plan.next) === today)
        entries.push({
          text: '计划 ' + plan.time + ' · ' + plan.title,
          at: plan.next,
          scheduled: true,
        })
    }
    const attempts = receipts.filter((r) => r.owner === s.id && onDay(r.called)).length
    return { id: s.id, name: s.name, entries: entries.sort((a, b) => a.at - b.at), attempts }
  })
  const upcoming = plans.filter((s) => s.next !== null).sort((a, b) => a.next! - b.next!)
  const output = [
    '# ' + c.name + ' · CEO 晨报 · ' + today,
    '截至 ' +
      stamp(now) +
      '，近 24 小时的任务交稿 ' +
      shipped.length +
      ' 份，模型请求 ' +
      calls.length +
      ' 次。当前待处理 ' +
      pending.length +
      ' 项。',
    '## 需要处理',
    ...(!pending.length ? ['没有待处理事项。'] : pending.map((e) => '- ' + e.text)),
    '## 近 24 小时交稿',
    ...(!shipped.length
      ? ['暂无任务交稿。']
      : shipped.map(
          (t) => '- ' + (c.staff.find((s) => s.id === t.owner)?.name || '原员工') + ' · ' + t.title,
        )),
    '## 接下来执行',
    ...(!upcoming.length
      ? ['没有启用的周期计划。']
      : upcoming.map(
          (plan) =>
            '- ' +
            stamp(plan.next!) +
            ' · ' +
            (c.staff.find((s) => s.id === plan.owner)?.name || '原员工') +
            ' · ' +
            plan.title,
        )),
    '## 员工日报',
    ...staff.flatMap((s) => [
      '### ' + s.name + ' · 今日模型请求 ' + s.attempts + ' 次',
      ...(s.entries.length ? s.entries.map((e) => '- ' + e.text) : ['暂无工作记录。']),
    ]),
  ].join('\n\n')
  return { today, staff, shipped, calls, pending, upcoming, output }
}
