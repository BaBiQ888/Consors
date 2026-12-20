import type { Company } from '../../../../shared/domain/office/model'
import { kinds, phases } from '../../platform/application/duty'
import { staffRecord } from '../../../../shared/domain/office/journal'

export type RemoteNotice = {
  id: string
  module: 40 | 41
  target?: string
  title: string
  detail: string
  at: number
  level: 'info' | 'action' | 'warning'
}
type Destination =
  | { kind: 'task' | 'project' | 'work'; id: string }
  | { kind: 'budget' | 'team' }
  | { kind: 'remote'; module: 40 | 41; target?: string }
type Message = Pick<RemoteNotice, 'at' | 'level' | 'title' | 'detail'> & {
  source: string
  destination: Destination
}
export type Notice = Message & { scope: string; id: string }
export type Entry = Notice & { read: boolean }
export type Filter = 'all' | 'unread' | 'read' | Notice['level']

export const keyPrefix = 'consors:inbox:v1:'
// Opaque, deterministic lookup keys only. No session, titles, text or timestamps
// enter browser storage. These are local UI markers, never authentication data.
function marker(...parts: unknown[]) {
  const value = JSON.stringify(parts)
  let a = 2166136261,
    b = 5381
  for (let i = 0; i < value.length; i++) {
    a = Math.imul(a ^ value.charCodeAt(i), 16777619)
    b = Math.imul(b, 33) ^ value.charCodeAt(i)
  }
  return [a, b].map((n) => (n >>> 0).toString(16).padStart(8, '0')).join('')
}

const tasks = {
  review: ['待验收', 'action'],
  blocked: ['待补资料', 'action'],
  failed: ['执行失败', 'warning'],
  stopped: ['已停止', 'info'],
  paused: ['已暂停', 'info'],
  done: ['已归档', 'info'],
} as const
const projects = {
  decision: ['待决策', 'action'],
  review: ['待验收', 'action'],
  failed: ['执行中断', 'warning'],
  archived: ['已完成', 'info'],
  cancelled: ['已取消', 'info'],
} as const

// Only the server's attention view can assert these actions. A successful
// model invocation alone says nothing about the outcome of the work.
type PendingWork = {
  source: string
  root: string
  id: string
  owner: string
  label: string
  state: string
  step: string
  updated: number
}
const rank: Record<string, number> = { uncertain: 5, approval: 4, help: 3, waiting: 2, done: 1 }
export function workNotices(c: Company, rows: readonly PendingWork[]): Notice[] {
  const scope = keyPrefix + marker('company', c.id)
  const roots = new Map<string, PendingWork>()
  for (const row of rows) {
    if (row.source !== 'harness' || !Object.hasOwn(rank, row.state)) continue
    if ((row.state === 'done' || row.state === 'help') && row.id !== row.root) continue
    const current = roots.get(row.root)
    if (!current || rank[row.state] > rank[current.state]) roots.set(row.root, row)
  }
  return Array.from(roots.values(), (row) => ({
    id: marker(scope, 'work', row.root, row.id, row.state, row.updated),
    scope,
    at: row.updated,
    source: '员工工作',
    level: 'action',
    title: (staffRecord(c, row.owner)?.name || '原员工') + ' · ' + row.step,
    detail: row.label,
    destination: { kind: 'work', id: row.root },
  }))
}

export function companyNotices(c: Company): Notice[] {
  const scope = keyPrefix + marker('company', c.id)
  const items: Notice[] = []
  const by = (id: string) => staffRecord(c, id)?.name || '原员工'
  function add(key: unknown[], message: Message) {
    const at =
      Number.isFinite(message.at) && message.at >= 0 && message.at <= 8640000000000000
        ? message.at
        : 0
    items.push({ ...message, at, scope, id: marker(scope, ...key) })
  }

  const ledger = c.duty?.ledger
  const taskIds = new Map(c.tasks.map((t) => [t.id, t]))
  const projectIds = new Set(c.projects?.map((p) => p.id))
  const teams = new Set(ledger?.teams?.map((t) => t.id))
  const billing = new Set<string>()
  // A live task or project takes precedence over its execution receipt. A pending
  // charge needs a separate destination even if the task has since been retried.
  for (const r of ledger?.jobs ?? []) {
    const t = taskIds.get(r.target)
    const uncertain = r.status === 'uncertain' && r.actual == null
    const budget = r.status === 'budget'
    if (r.teamRun && !uncertain) continue
    if (budget || uncertain) {
      if (r.teamRun) billing.add(r.teamRun)
      if (!t?.work || t.work.attempt === r.id) billing.add(r.target)
      add(['charge', r.id, r.status], {
        source: '秘书简报',
        at: r.updated,
        level: 'warning',
        title: budget ? '等待预算额度' : '费用待核对',
        detail: by(r.owner) + ' · ' + r.name,
        destination: { kind: 'budget' },
      })
    } else if (
      !t &&
      !projectIds.has(r.target) &&
      // Direct chats and individual loop receipts stay in the usage ledger.
      !['agent', 'private', 'reply'].includes(r.kind) &&
      ['needsInput', 'failed', 'cancelled', 'done'].includes(r.status)
    ) {
      add(['receipt', r.id, r.status], {
        source: '员工回执',
        at: r.updated,
        level: r.status === 'needsInput' ? 'action' : r.status === 'failed' ? 'warning' : 'info',
        title: phases[r.status] + ' · ' + r.name,
        detail: by(r.owner) + ' · ' + kinds[r.kind],
        destination: { kind: 'budget' },
      })
    }
  }

  for (const t of c.tasks) {
    if (!t.work || t.state === 'doing' || (billing.has(t.id) && t.state === 'failed')) continue
    const [label, level] = tasks[t.state]
    add(['task', t.id, t.round, t.work.attempt, t.state], {
      source: '员工回执',
      at: t.work.finished ?? t.started,
      level,
      title: label + ' · ' + t.title,
      detail: by(t.owner) + ' · ' + t.work.name,
      destination: { kind: 'task', id: t.id },
    })
  }
  for (const p of c.projects ?? []) {
    if (
      p.stage === 'meeting' ||
      p.stage === 'writing' ||
      p.stage === 'designing' ||
      (p.stage === 'failed' && billing.has(p.id))
    )
      continue
    const [label, level] = projects[p.stage]
    const version = p.review?.versions.at(-1)
    const at = Math.max(
      p.posts.at(-1)?.time ?? p.created,
      p.tasks?.designer.finished ?? 0,
      version?.at ?? 0,
      p.review?.approvals.at(-1)?.at ?? 0,
    )
    add(['project', p.id, p.round, p.stage, version?.number, at], {
      source: '项目',
      at,
      level,
      title: label + ' · ' + p.title,
      detail: p.members.lead.name + '主持',
      destination: { kind: 'project', id: p.id },
    })
  }
  for (const team of ledger?.teams ?? []) {
    if (team.status === 'running' || billing.has(team.id)) continue
    add(['team', team.id, team.status, team.calls, team.phase], {
      source: '团队协作',
      at: team.created,
      level: 'warning',
      title: team.status === 'budget' ? '团队等待预算额度' : '团队执行中断',
      detail: by(team.lead) + ' · ' + team.goal,
      destination: { kind: 'budget' },
    })
  }
  for (const run of c.m13?.runs ?? []) {
    if (taskIds.has(run.id) || teams.has(run.id) || billing.has(run.id)) continue
    const [label, level] = tasks[run.status]
    add(['run', run.id, run.status], {
      source: '团队协作',
      at: run.ended,
      level,
      title: label + ' · ' + run.goal,
      detail: by(run.lead) + ' · ' + run.steps.length + ' 个步骤',
      destination: { kind: 'team' },
    })
  }
  return items
}

export function accountNotices(username: string, items: RemoteNotice[]): Notice[] {
  if (!Array.isArray(items)) throw Error('消息列表无效')
  const scope = keyPrefix + marker('account', username)
  return items.map((r) => {
    if (
      !r ||
      (r.module !== 40 && r.module !== 41) ||
      typeof r.id !== 'string' ||
      !r.id ||
      r.id.length > 256 ||
      typeof r.title !== 'string' ||
      !r.title.trim() ||
      typeof r.detail !== 'string' ||
      !Number.isSafeInteger(r.at) ||
      r.at < 0 ||
      r.at > 8640000000000000 ||
      !['info', 'action', 'warning'].includes(r.level) ||
      (r.target !== undefined &&
        (typeof r.target !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(r.target)))
    )
      throw Error('消息格式无效')
    return {
      scope,
      id: marker(scope, r.module, r.id),
      at: r.at,
      level: r.level,
      title: r.title,
      detail: r.detail,
      source: r.module === 40 ? '云端任务' : '跨账号协作',
      destination: { kind: 'remote', module: r.module, target: r.target },
    }
  })
}

export function entries(items: Notice[], markers: (scope: string) => Set<string>): Entry[] {
  const unique = new Map<string, Notice>()
  for (const item of items) {
    const prev = unique.get(item.id)
    if (!prev || prev.at < item.at) unique.set(item.id, item)
  }
  return [...unique.values()]
    .sort((a, b) => b.at - a.at || a.id.localeCompare(b.id))
    .map((item) => ({ ...item, read: markers(item.scope).has(item.id) }))
}

export function select(items: Entry[], filter: Filter, origin: 'all' | 'company' | 'account') {
  return items.filter(
    (item) =>
      (origin === 'all' || (origin === 'account') === (item.destination.kind === 'remote')) &&
      (filter === 'all' ||
        (filter === 'read' ? item.read : filter === 'unread' ? !item.read : item.level === filter)),
  )
}
