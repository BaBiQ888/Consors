import {
  descendants,
  type DeliveryProject,
  type EventType,
  type Phase,
  type ProjectEvent,
} from '../../../../shared/domain/projects/deliveryProject'

export const playbackEvents: Record<EventType, string> = {
  create: '建立项目',
  plan: '调整排期',
  start: '开始执行',
  submit: '提交成果',
  fail: '执行失败',
  stop: '停止执行',
  edit: '人工修订',
  approve: '审批通过',
  return: '退回修改',
  invalidate: '上游变更',
  export: '导出交付包',
}

type ReplayPhase = Phase | 'running'
export const playbackPhases: Record<ReplayPhase, string> = {
  pending: '待执行',
  running: '执行中',
  review: '待审批',
  approved: '已通过',
  returned: '已退回',
  stale: '需重做',
  failed: '失败',
  stopped: '已停止',
}
const transition: Partial<Record<EventType, ReplayPhase>> = {
  start: 'running',
  submit: 'review',
  edit: 'review',
  fail: 'failed',
  stop: 'stopped',
  approve: 'approved',
  return: 'returned',
  invalidate: 'stale',
}
type Mark = { step: number; phase: ReplayPhase }
export type ReplayRow = {
  id: string
  phase: ReplayPhase
  version: number
  marks: Mark[]
}

function elapsed(start: number, end: number) {
  const delta = end - start
  return Number.isSafeInteger(delta) && delta >= 0 ? delta : null
}
function versionOf(event: ProjectEvent) {
  return event.version && Number.isSafeInteger(event.version) && event.version > 0
    ? event.version
    : null
}

// Positions are one-based inclusive event counts. Never infer a past status from
// the latest task state. Even identical timestamps may straddle a decision.
export function replayProject(project: DeliveryProject, position = project.events.length) {
  const total = project.events.length
  const step =
    total && Number.isFinite(position) ? Math.min(total, Math.max(1, Math.trunc(position))) : total
  const rows: ReplayRow[] = project.steps.map(({ id }) => ({
    id,
    phase: 'pending',
    version: 0,
    marks: [],
  }))
  const byId = new Map(rows.map((row) => [row.id, row]))
  const running = new Set<string>()
  const reviewed = new Set<string>()
  const affected = new Set<string>()
  let firstPass = 0,
    returns = 0,
    invalidations = 0,
    attempts = 0,
    peak = 0,
    exports = 0
  let deliveryMs: number | null = null
  for (let i = 0; i < step; i++) {
    const event = project.events[i]
    const type = event.type
    if (type === 'export') {
      if (++exports === 1) deliveryMs = elapsed(project.created, event.at)
      continue
    }
    const row = event.step && byId.get(event.step)
    const phase = transition[type]
    if (!row || !phase) continue
    const { id } = row
    row.phase = phase
    row.marks.push({ step: i + 1, phase })
    if (type === 'start') {
      attempts++
      running.add(id)
      peak = Math.max(peak, running.size)
    } else {
      running.delete(id)
    }
    if (type === 'submit' || type === 'edit') row.version = versionOf(event) ?? row.version + 1
    if (type === 'invalidate') {
      invalidations++
      affected.add(id)
    }
    if (type === 'return') returns++
    if ((type === 'approve' || type === 'return') && !reviewed.has(id)) {
      reviewed.add(id)
      if (type === 'approve' && (versionOf(event) ?? row.version) === 1) firstPass++
    }
  }
  const summary = {
    tasks: rows.length,
    approved: rows.filter((row) => row.phase === 'approved').length,
    attempts,
    peakParallel: peak || null,
    firstPass,
    reviewed: reviewed.size,
    firstPassRate: reviewed.size ? firstPass / reviewed.size : null,
    returns,
    invalidations,
    affected: affected.size,
    exports,
    deliveryMs,
  }
  return { step, total, rows, summary }
}

// invalidate() appends one contiguous batch. Link only when the originating
// action, timestamp and dependency graph agree, including indirect dependents.
export function playbackCause(p: DeliveryProject, position: number) {
  const event = p.events[position - 1]
  if (event?.type !== 'invalidate' || !event.step) return
  let i = position - 2
  while (p.events[i]?.type === 'invalidate') i--
  const origin = p.events[i]
  if (
    !origin?.step ||
    origin.at !== event.at ||
    !['return', 'edit', 'submit'].includes(origin.type)
  )
    return
  const source = p.steps.find((s) => s.id === origin.step)
  if (source && descendants(p, source.id).includes(event.step))
    return { step: i + 1, title: source.title }
}

export function playbackDuration(ms: number | null) {
  if (ms == null) return '—'
  if (ms < 1000) return ms + ' 毫秒'
  if (ms < 60000) return Math.floor(ms / 100) / 10 + ' 秒'
  const minutes = Math.floor(ms / 60000)
  if (minutes < 60) return minutes + ' 分 ' + (Math.floor(ms / 1000) % 60) + ' 秒'
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return hours + ' 时 ' + (minutes % 60) + ' 分'
  return Math.floor(hours / 24) + ' 天 ' + (hours % 24) + ' 时'
}

// Only deterministic ordinal references, fixed enums and aggregates cross the
// export boundary. Never copy an event, a task or untrusted notes into the file.
export function playbackReport(project: DeliveryProject): string {
  const { summary, rows } = replayProject(project)
  const workers = new Map<string, number>()
  const numbers = new Map<string, number>()
  const tasks = project.steps.map(({ id, owner }, i) => {
    if (!workers.has(owner)) workers.set(owner, workers.size + 1)
    numbers.set(id, i + 1)
    return {
      task: i + 1,
      worker: workers.get(owner),
      phase: rows[i].phase,
      version: rows[i].version || null,
    }
  })
  const events = project.events.map((event, i) => {
    if (!Object.hasOwn(playbackEvents, event.type)) throw Error('存在无法识别的项目事件。')
    return {
      number: i + 1,
      type: event.type,
      task: event.step ? (numbers.get(event.step) ?? null) : null,
      version: versionOf(event),
      offsetMs: elapsed(project.created, event.at),
    }
  })
  return JSON.stringify({ schema: 'consors-replay-v1', summary, tasks, events }, null, 2)
}
