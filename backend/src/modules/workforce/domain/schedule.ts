import { createHash } from 'node:crypto'
import type { Phase, Receipt } from './receipt.ts'

export interface Timing {
  cadence: 'daily' | 'weekly' | 'workdays'
  time: string
  weekday: number
}
interface PlanBase extends Timing {
  owner: string
  title: string
  prompt: string
  created: number
}
export interface LocalPlan extends PlanBase {
  mode: 'activity' | 'watch' | 'text'
  role: string
  company: string
}
export interface AutonomousPlan extends PlanBase {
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
export type Plan = LocalPlan | AutonomousPlan

export const key = (...values: unknown[]) =>
  'sc' + createHash('sha256').update(JSON.stringify(values)).digest('hex').slice(0, 48)

// One local calendar slot per plan and day. Clock arithmetic in host local time
// avoids slipping by an hour when the offset changes during the night.
export function calendar(plan: Timing, from: number, direction = 1) {
  const date = new Date(from)
  const [hour = NaN, minute = NaN] = plan.time.split(':').map(Number)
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
const stamp = (time: number) => new Date(time).toLocaleString('zh-CN', { hour12: false })
export function digest(rows: readonly Receipt[], owner: string, now: number) {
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
const follow: Partial<Record<Phase, [number, string]>> = {
  uncertain: [0, '先核账，勿直接重试'],
  budget: [1, '核对预算后再决定是否继续'],
  needsInput: [2, '核对缺少的资料并补充授权'],
  failed: [3, '核查失败原因与既有费用'],
}
export function watchDigest(rows: readonly Receipt[], owner: string, now: number) {
  const seen = new Set<string>()
  const issues: Receipt[] = []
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
  issues.sort((a, b) => follow[a.status]![0] - follow[b.status]![0] || a.updated - b.updated)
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
        follow[r.status]![1],
      ].join(' · '),
    )
  const text = [
    '本次巡检共 ' + issues.length + ' 条异常回执，按优先级列出前 ' + lines.length + ' 条。',
    ...lines,
  ].join('\n')
  return { mark, text, count: issues.length }
}
