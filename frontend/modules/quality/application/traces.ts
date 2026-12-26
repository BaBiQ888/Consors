// Project the current company's data into a read-only timeline. A receipt is
// the unit of billing. Task summaries, team steps and project versions can all
// describe the same call, so they never add debits or tokens themselves.
import { kinds, phases, type Receipt } from '../../platform/application/duty'
import type { Company, Task } from '../../../../shared/domain/office/model'
import type { TeamStatus } from '../../../../shared/domain/platform/backgroundTeams'
import type { Run } from '../../../../shared/domain/collaboration/teamwork'
import type { Project } from '../../../../shared/domain/collaboration/project'
import type { Usage } from '../../../../shared/domain/platform/work'
import type { TraceEvent } from './trace'

export const modules = {
  task: '员工任务',
  team: '团队协作',
  project: '文章项目',
  duty: '其他值班',
  43: '自主规划',
  44: '代码运行',
  45: '浏览器助手',
  46: '技能进化',
  48: '模型决策',
  49: '动态浏览器',
  50: '持久工作区',
  51: '团队通信',
  52: '质量评估',
  53: '上下文引擎',
  54: '企业记忆',
  55: '插件中心',
  56: '可视化工作流',
  57: 'Agent 评测',
  58: '桌面操作',
  59: '企业组织',
  60: '分布式调度',
  61: '订阅与计费',
  62: 'Mac 客户端',
  63: '项目排期',
  64: '并行执行',
  65: '版本审批',
  66: '交付打包',
  67: '项目回放',
}
export const tracePhases = {
  running: '进行中',
  review: '待验收',
  blocked: '待处理',
  failed: '异常',
  done: '已完成',
  stopped: '已停止',
  skipped: '已跳过',
}
export const windows = { all: '全部时间', hour: '近 1 小时', day: '近 24 小时', week: '近 7 天' }
export type Phase = keyof typeof tracePhases
type Origin = keyof typeof modules
type PointKind = 'receipt' | 'milestone' | 'step'
type Charge = {
  input: number | null
  output: number | null
  actual: number | null
  estimate: number | null
}
type Point = {
  kind: PointKind
  label: string
  owner?: string
  start: number
  end?: number
  state: Phase
  reason?: string
  fault?: keyof typeof failures
  model?: string
  charge?: Charge
  dispatched?: number
}
type Group = {
  id: string
  task?: Task
  project?: Project
  team?: TeamStatus
  run?: Run
  jobs: Receipt[]
}
type Source = { type: 'task' | 'project' | 'team'; id: string }
export type Chain = {
  key: string
  run: string
  module: Origin
  title: string
  state: Phase
  start: number
  last: number
  end?: number
  points: Point[]
  source?: Source
  parent?: string
  operations?: string[]
  unlinked: boolean
  accounting: boolean
}
export type Filters = {
  period: keyof typeof windows
  module: string
  state: Phase | 'all'
  query: string
}
export const defaults: Filters = { period: 'all', module: 'all', state: 'all', query: '' }
const time = (x?: number): x is number =>
  typeof x === 'number' && Number.isSafeInteger(x) && x >= 0 && x <= 8640000000000000
const value = (n?: number | null) => (n != null && Number.isSafeInteger(n) && n >= 0 ? n : null)
const phasesOf: Record<Receipt['status'], Phase> = {
  queued: 'running',
  running: 'running',
  calling: 'running',
  designing: 'running',
  done: 'done',
  uncertain: 'failed',
  failed: 'failed',
  cancelled: 'stopped',
  needsInput: 'blocked',
  budget: 'blocked',
}
const taskPhase: Record<Task['state'], Phase> = {
  doing: 'running',
  paused: 'blocked',
  blocked: 'blocked',
  done: 'done',
  failed: 'failed',
  review: 'review',
  stopped: 'stopped',
}
const projectPhase: Record<Project['stage'], Phase> = {
  meeting: 'running',
  decision: 'blocked',
  writing: 'running',
  designing: 'running',
  failed: 'failed',
  review: 'review',
  archived: 'done',
  cancelled: 'stopped',
}
function charge(r: Receipt): Charge | undefined {
  if (r.engine !== 'model' || !time(r.called)) return
  const actual = value(r.actual)
  return {
    input: value(r.usage?.input),
    output: value(r.usage?.output),
    actual,
    estimate: actual == null ? value(r.estimate) : null,
  }
}
const failures = {
  budget: '预算不足，请在秘书简报检查额度。',
  uncertain: '返回状态不明，请先核对账单再决定是否重试。',
  checked: '返回状态不明，费用已核对。',
  input: '资料不足，请补充授权材料。',
  authorization: '请核对模型密钥、接口与员工授权。',
  rate: '模型服务限流或额度不足。',
  interrupted: '服务中断或超时，请先检查回执。',
  length: '模型输入或输出超限，请精简资料。',
  invalid: '返回内容或工具参数不符合要求。',
  execution: '工作未交付，请核对员工权限、资料及服务回执。',
  cancelled: '请求发出后已停止，请核对用量。',
}
// Never echo server diagnostics. Match only failure text, never a needsInput
// receipt (which can contain user documents or the model's free-form reply).
function faultOf(r: Receipt, cost?: Charge): keyof typeof failures | undefined {
  if (r.status === 'budget') return 'budget'
  if (r.status === 'uncertain') return cost?.actual != null ? 'checked' : 'uncertain'
  if (r.status === 'needsInput') return 'input'
  if (r.status === 'cancelled' && cost) return 'cancelled'
  if (r.status !== 'failed') return
  const hint = r.message || ''
  if (/限流|额度不足/.test(hint)) return 'rate'
  if (/密钥|授权|权限|找不到模型/.test(hint)) return 'authorization'
  if (/超时|未响应|连接模型失败|服务中断/.test(hint)) return 'interrupted'
  if (/上限|上下文|过长/.test(hint)) return 'length'
  if (/无效|没有返回|未返回|工具参数/.test(hint)) return 'invalid'
  return 'execution'
}
function receipt(r: Receipt): Point {
  const state = phasesOf[r.status]
  const cost = charge(r)
  const fault = faultOf(r, cost)
  return {
    kind: 'receipt',
    start: r.created,
    end: state === 'running' || r.status === 'budget' ? undefined : r.updated,
    label: kinds[r.kind] + ' · ' + phases[r.status],
    state,
    owner: r.owner,
    reason: fault ? failures[fault] : undefined,
    fault,
    charge: cost,
    dispatched: cost ? r.called : undefined,
    model: r.engine === 'model' ? r.name : undefined,
  }
}
const latest = (p: Point) => p.end ?? p.start
const byTime = (a: Point, b: Point) => a.start - b.start
function groupRow({ id, task, run, team, project, jobs }: Group, meeting?: string): Chain {
  jobs.sort((a, b) => a.updated - b.updated || a.created - b.created)
  const points = jobs.map(receipt)
  const last = jobs.at(-1)
  const active = task?.work?.attempt ?? project?.review?.pending?.id ?? project?.attempt
  const activeJob = active ? jobs.find((j) => j.id === active) : last
  const teamRun = run ?? team
  const source: Source | undefined = task
    ? { type: 'task', id }
    : project
      ? { type: 'project', id }
      : teamRun
        ? { type: 'team', id }
        : undefined
  const module: Origin =
    teamRun || last?.teamRun || task?.work?.collaboration
      ? 'team'
      : task
        ? 'task'
        : project
          ? 'project'
          : 'duty'
  let state: Phase = last ? phasesOf[last.status] : 'running'
  let start = task?.created ?? project?.created ?? teamRun?.created ?? jobs[0].created
  let end: number | undefined
  function milestone(at: number | undefined, label: string, owner?: string, phase: Phase = 'done') {
    if (time(at)) points.push({ kind: 'milestone', label, start: at, state: phase, owner })
  }
  if (teamRun) {
    milestone(teamRun.created, '团队接单', teamRun.lead)
    for (const step of teamRun.steps) milestone(step.at, step.action, step.who)
    state =
      run?.status ??
      (team?.status === 'budget'
        ? 'blocked'
        : team?.status === 'interrupted'
          ? 'failed'
          : 'running')
    if (run) {
      end = run.ended
      milestone(end, '团队交付 · ' + tracePhases[state], run.lead, state)
    }
  }
  if (task) {
    state = taskPhase[task.state]
    if (!teamRun) milestone(task.created, '创建任务', task.owner)
    // Work.trace carries no timestamps. Never invent durations for its entries.
    if (time(task.work?.finished) && state !== 'running') {
      end = task.work.finished
      if (!teamRun) milestone(end, '执行结束', task.owner, state)
    }
  }
  if (project) {
    const p = project
    state = p.review?.pending
      ? p.review.pending.error
        ? 'failed'
        : 'running'
      : projectPhase[p.stage]
    milestone(p.created, '项目立项', p.members.lead.id)
    milestone(p.decision?.time, '选题确认', p.members.lead.id)
    milestone(p.tasks?.editor.finished, '编辑交稿', p.members.editor.id)
    milestone(p.tasks?.designer.finished, '封面交稿', p.members.designer.id)
    for (const v of p.review?.versions ?? [])
      milestone(v.at, '保存第 ' + v.number + ' 版', p.members.editor.id)
    for (const a of p.review?.approvals ?? []) milestone(a.at, '验收第 ' + a.version + ' 版')
    if (state === 'done') end = p.review?.approvals.at(-1)?.at
    if (state === 'review')
      end =
        Math.max(p.review?.versions.at(-1)?.at ?? 0, p.tasks?.designer.finished ?? 0) || undefined
  }
  if (
    state === 'running' &&
    activeJob &&
    ['budget', 'uncertain', 'failed', 'needsInput'].includes(activeJob.status)
  )
    state = phasesOf[activeJob.status]
  if (!source && last) {
    if (jobs.some((j) => phasesOf[j.status] === 'running')) state = 'running'
    else if (last.status !== 'budget') end = last.updated
  }
  if (state === 'running') end = undefined
  let activity = start
  for (const p of points) {
    start = Math.min(p.start, start)
    activity = Math.max(activity, latest(p))
  }
  for (const job of jobs) activity = Math.max(activity, job.updated)
  if (project)
    activity = Math.max(activity, project.posts.at(-1)?.time ?? 0, project.review?.pending?.at ?? 0)
  const count = points.filter((p) => p.charge).length
  // Local editing produces an explicit zero-token receipt even offline.
  const metered = (usage?: Usage) => !!usage && (usage.input !== 0 || usage.output !== 0)
  const unlinked =
    (teamRun?.calls ?? 0) > count ||
    (!teamRun && task?.work?.engine === 'model' && !!task.work.usage && !activeJob) ||
    (!!project &&
      !count &&
      (metered(project.usage) ||
        project.posts.some((p) => p.model && p.usage) ||
        !!project.review?.versions.some((v) => metered(v.usage))))
  const title =
    task?.title ??
    project?.title ??
    teamRun?.goal ??
    meeting ??
    (last ? kinds[last.kind] + ' · ' + last.id.slice(-6) : '值班回执')
  return {
    key: 'local:' + id,
    run: id,
    module,
    title,
    state,
    start,
    last: activity,
    end: time(end) && end >= start ? end : undefined,
    points: points.sort(byTime),
    source,
    operations: !teamRun && task?.work?.trace.length ? task.work.trace.slice() : undefined,
    unlinked,
    accounting: jobs.length > 0,
  }
}

function eventRows(events: TraceEvent[]) {
  // readTrace supplies oldest writes first. For a repeated ID, keep only the
  // final snapshot, in its final position even when timestamps tie.
  const snapshots = new Map<string, TraceEvent>()
  for (const e of events) {
    if (!time(e.start) || (e.end != null && (!time(e.end) || e.end < e.start))) continue
    const id = JSON.stringify([e.module, e.run, e.id])
    snapshots.delete(id)
    snapshots.set(id, e)
  }
  const groups = new Map<string, Chain>()
  for (const e of snapshots.values()) {
    const key = 'event:' + e.module + ':' + e.run
    const point: Point = {
      kind: 'step',
      start: e.start,
      end: e.end,
      label: e.step,
      state: e.status,
      owner: e.owner,
      reason: e.code,
    }
    let row = groups.get(key)
    if (!row) {
      row = {
        key,
        run: e.run,
        module: e.module,
        title: modules[e.module] + ' · ' + e.run.slice(-6),
        state: e.status,
        start: e.start,
        last: e.start,
        points: [],
        unlinked: false,
        accounting: false,
      }
      groups.set(key, row)
    }
    if (e.parent) row.parent = e.parent
    row.points.push(point)
    row.start = Math.min(row.start, point.start)
    if (latest(point) >= row.last) {
      row.last = latest(point)
      row.state = e.status
      row.end = e.end
      row.title = modules[e.module] + ' · ' + e.step
    }
  }
  for (const row of groups.values()) row.points.sort(byTime)
  return [...groups.values()]
}
export function chains(c: Company, events: TraceEvent[]): Chain[] {
  const groups = new Map<string, Group>()
  function group(id: string) {
    const row: Group = groups.get(id) ?? { id, jobs: [] }
    groups.set(id, row)
    return row
  }
  for (const t of c.tasks) group(t.id).task = t
  for (const p of c.projects ?? []) group(p.id).project = p
  for (const r of c.m13?.runs ?? []) group(r.id).run = r
  for (const team of c.duty?.ledger?.teams ?? []) group(team.id).team = team
  const jobs = new Map<string, Receipt>()
  for (const r of c.duty?.ledger?.jobs ?? []) {
    if (!r.id || !r.target || !time(r.created) || !time(r.updated) || r.updated < r.created)
      continue
    const previous = jobs.get(r.id)
    if (
      !previous ||
      r.updated > previous.updated ||
      (r.updated === previous.updated && r.actual != null && previous.actual == null)
    )
      jobs.set(r.id, r)
  }
  for (const r of jobs.values()) group(r.teamRun || r.target).jobs.push(r)
  const meetings = new Map(c.m16?.meetings.map((m) => [m.id, m.title]))
  const rows = eventRows(events)
  // A model decision, assignment or review can have several billed calls.
  // Keep the receipt as the sole source of usage, but show it on the step's
  // timeline instead of creating an unrelated second run for the same work.
  const executions = new Map(
    rows
      .filter((row) => [48, 51, 52, 57].includes(Number(row.module)))
      .map((row) => [row.run, row]),
  )
  for (const g of groups.values()) {
    const execution = executions.get(g.id)
    if (
      execution &&
      !g.task &&
      !g.team &&
      !g.project &&
      !g.run &&
      !meetings.has(g.id) &&
      g.jobs.every((j) => j.kind === 'private' && j.engine === 'model' && !j.teamRun)
    ) {
      execution.accounting = true
      for (const job of g.jobs) {
        const point = receipt(job)
        execution.points.push(point)
        execution.start = Math.min(execution.start, point.start)
        execution.last = Math.max(execution.last, job.updated)
        if (execution.end !== undefined && point.end !== undefined)
          execution.end = Math.max(execution.end, point.end)
      }
      execution.points.sort(byTime)
    } else {
      rows.push(groupRow(g, meetings.get(g.id)))
    }
  }
  return rows.sort((a, b) => b.last - a.last)
}
export function select(rows: Chain[], filters: Filters, now = Date.now()) {
  const span = { hour: 3600000, day: 86400000, week: 604800000, all: Infinity }[filters.period]
  const q = filters.query.trim().toLocaleLowerCase()
  return rows.filter(
    (row) =>
      row.last >= now - span &&
      (filters.module === 'all' || String(row.module) === filters.module) &&
      (filters.state === 'all' || row.state === filters.state) &&
      (!q ||
        row.title.toLocaleLowerCase().includes(q) ||
        row.run.toLocaleLowerCase().includes(q) ||
        row.points.some((p) => p.label.toLocaleLowerCase().includes(q))),
  )
}
export function measure(rows: Chain[]) {
  let calls = 0,
    input = 0,
    output = 0,
    inputs = 0,
    outputs = 0,
    partial = 0,
    actual = 0,
    estimated = 0,
    paid = 0,
    priced = 0,
    unknown = 0,
    unlinked = 0,
    failed = 0,
    blocked = 0,
    duration = 0,
    timed = 0
  for (const r of rows) {
    if (r.state === 'failed') failed++
    if (r.state === 'blocked') blocked++
    if (r.unlinked) unlinked++
    if (r.end != null) {
      timed++
      duration += r.end - r.start
    }
    for (const p of r.points) {
      const b = p.charge
      if (!b) continue
      calls++
      if (b.input == null || b.output == null) partial++
      if (b.input != null) inputs++
      if (b.output != null) outputs++
      input += b.input ?? 0
      output += b.output ?? 0
      if (b.actual != null) {
        paid++
        actual += b.actual
      } else if (b.estimate != null) {
        priced++
        estimated += b.estimate
      } else unknown++
    }
  }
  return {
    chains: rows.length,
    failed,
    blocked,
    calls,
    input,
    output,
    inputs,
    outputs,
    partial,
    actual,
    paid,
    estimated,
    priced,
    unknown,
    unlinked,
    timed,
    meanMs: timed ? Math.round(duration / timed) : null,
  }
}
export function duration(ms?: number | null) {
  if (ms == null || !Number.isFinite(ms) || ms < 0) return '未知'
  if (ms < 1000) return ms + ' ms'
  if (ms < 60000) return (ms / 1000).toFixed(2) + ' 秒'
  if (ms < 3600000) return (ms / 60000).toFixed(1) + ' 分钟'
  return (ms / 3600000).toFixed(1) + ' 小时'
}
// Construct by allow-list. No timestamps, free text, names, models or IDs.
export function safeReport(rows: Chain[], demo = false) {
  const positions = new Map<string, number>()
  rows.forEach((row, i) => {
    if (typeof row.module === 'number') positions.set(row.run, i + 1)
  })
  return JSON.stringify(
    {
      format: 'consors-observation-v1',
      demo,
      currency: 'micro-USD',
      summary: measure(rows),
      traces: rows.map((row, i) => ({
        index: i + 1,
        parent: row.parent ? positions.get(row.parent) : undefined,
        module: row.module,
        status: row.state,
        unlinked: row.unlinked,
        elapsedMs: row.end == null ? null : row.end - row.start,
        steps: row.points.map((p) => ({
          type: p.kind,
          status: p.state,
          fault: p.fault,
          dispatchMs:
            time(p.dispatched) && p.dispatched >= p.start ? p.dispatched - p.start : undefined,
          offsetMs: p.start - row.start,
          elapsedMs: p.end == null ? null : p.end - p.start,
          usage: p.charge ?? null,
        })),
      })),
    },
    null,
    2,
  )
}
export function example(now = Date.now()): Chain[] {
  const start = now - 60000
  const jobs: Receipt[] = [
    {
      id: 'example1',
      kind: 'private',
      target: 'order',
      owner: 'lead',
      name: '演练模型',
      engine: 'model',
      teamRun: 'order',
      status: 'done',
      created: start,
      updated: start + 5000,
      called: start + 400,
      usage: { input: 1000, output: 200 },
      actual: 15000,
    },
    {
      id: 'example2',
      kind: 'private',
      target: 'order',
      owner: 'editor',
      name: '演练模型',
      engine: 'model',
      teamRun: 'order',
      status: 'done',
      created: start + 1000,
      updated: start + 3000,
      called: start + 1000,
      usage: { input: 400, output: 100 },
      estimate: 6000,
    },
    {
      id: 'example3',
      kind: 'audit',
      target: 'audit',
      owner: 'editor',
      name: '演练模型',
      engine: 'model',
      status: 'uncertain',
      created: start - 85000,
      updated: start - 67000,
      called: start - 84000,
    },
    {
      id: 'example4',
      kind: 'reply',
      target: 'reply',
      owner: 'editor',
      name: '演练模型',
      engine: 'model',
      status: 'budget',
      created: start - 3600000,
      updated: start - 3600000,
    },
  ]
  return [
    ...eventRows([
      {
        id: 'p',
        module: 43,
        run: 'sample',
        step: '拆分目标',
        status: 'done',
        start,
        end: start + 240,
      },
      {
        id: 'q',
        module: 43,
        run: 'sample',
        step: '核对依据',
        status: 'done',
        start: start + 240,
        end: start + 900,
      },
    ]),
    groupRow({ id: 'order', jobs: jobs.slice(0, 2) }, '并行整理 · 两位成员'),
    groupRow({ id: 'audit', jobs: [jobs[2]] }, '资料核查 · 未收到回执'),
    groupRow({ id: 'reply', jobs: [jobs[3]] }, '会议发言 · 等待额度'),
  ].sort((a, b) => b.last - a.last)
}
