import type { Company, Task } from '../office/model'
import { roles, routes, type Project } from '../collaboration/project'
import { staffRecord, uid } from '../office/journal'
import { currentVersion } from './review'
import { participants, skills } from '../office/people'
import { compareLines } from './diff'

type Kind = 'project' | 'task'
export type Delivery = {
  id: string
  kind: Kind
  title: string
  created: number
  approved: boolean
  version: number
}
export type Event = {
  at?: number
  label: string
  actor: string
  source: string
  detail: string
  body?: string
  parent?: string
}
export type Replay = {
  events: Event[]
  members: string[]
  remarks: string[]
  revisions: number
}
export type Draft = { name: string; note: string; steps: string[] }
export type Recap = Draft & { id: string; kind: Kind; target: string; version: number; at: number }
export type M26Data = { entries: Recap[] }

const validTime = (n: number) => Number.isSafeInteger(n) && n >= 0 && n <= 8640000000000000
const field = (s: string, n: number) =>
  typeof s === 'string' && s.length <= n && s.length > 0 && s.trim() === s && !/[\0\uFFFD]/.test(s)
const line = (s: string, n: number) => field(s, n) && !/[\u0000-\u001f\u007f\u2028\u2029]/.test(s)
const id = (s: string) => typeof s === 'string' && /^[A-Za-z0-9]{1,64}$/.test(s)
const exact = (obj: unknown, keys: string[]) =>
  !!obj &&
  typeof obj === 'object' &&
  !Array.isArray(obj) &&
  Object.keys(obj).length === keys.length &&
  keys.every((key) => Object.hasOwn(obj, key))
const validDraft = (d: Draft) =>
  line(d.name, 60) &&
  field(d.note, 800) &&
  Array.isArray(d.steps) &&
  d.steps.length >= 1 &&
  d.steps.length <= 12 &&
  new Set(d.steps).size === d.steps.length &&
  d.steps.every((s) => line(s, 120))
const limit = 300

// Only approved work can be cited. An article may later have been reopened,
// so historical approvals, not its current stage, identify valid references.
export function validM26(data: unknown, c: Company): boolean {
  const d = data as M26Data
  if (!exact(d, ['entries']) || !Array.isArray(d.entries) || d.entries.length > limit) return false
  const tasks = new Map(c.tasks.map((t) => [t.id, t]))
  const projects = new Map((c.projects ?? []).map((p) => [p.id, p]))
  const seen = new Set<string>()
  for (const r of d.entries) {
    if (
      !exact(r, ['id', 'kind', 'target', 'version', 'at', 'name', 'note', 'steps']) ||
      !id(r.id) ||
      seen.has(r.id) ||
      !id(r.target) ||
      !Number.isSafeInteger(r.version) ||
      r.version < 1 ||
      !validTime(r.at) ||
      !validDraft(r)
    )
      return false
    seen.add(r.id)
    if (r.kind === 'task') {
      const t = tasks.get(r.target)
      if (t?.state !== 'done' || !t.work?.body || r.version !== t.round) return false
    } else if (r.kind === 'project') {
      if (!projects.get(r.target)?.review?.approvals.some((a) => a.version === r.version))
        return false
    } else return false
  }
  return true
}
export function hasRecap(c: Company, taskId: string) {
  return !!c.m26?.entries.some((e) => e.kind === 'task' && e.target === taskId)
}
export function deliveries(c: Company) {
  const rows: Delivery[] = []
  for (const t of c.tasks) {
    if (t.work?.body && (t.state === 'done' || t.state === 'review'))
      rows.push({
        id: t.id,
        kind: 'task',
        title: t.title,
        created: t.created,
        approved: t.state === 'done',
        version: t.round,
      })
  }
  for (const p of c.projects ?? []) {
    const version = currentVersion(p)
    if (version && (p.stage === 'review' || p.stage === 'archived'))
      rows.push({
        id: p.id,
        kind: 'project',
        title: p.title,
        created: p.created,
        approved: p.stage === 'archived',
        version: version.number,
      })
  }
  return rows.sort((a, b) => b.created - a.created)
}
function taskReplay(c: Company, t: Task): Replay {
  const w = t.work!
  const run = c.m13?.runs.find((r) => r.id === t.id && r.status === 'review' && w.attempt === r.id)
  const names = new Map<string, string>()
  const remember = (key: string, name?: string) =>
    names.set(key, name || staffRecord(c, key)?.name || '未记录姓名')
  remember(t.owner)
  if (w.plan) for (const s of participants(w.plan)) remember(s.id, s.name)
  for (const key of w.collaboration?.workers ?? []) remember(key)
  const events: Event[] = [],
    remarks: string[] = []
  for (const m of c.m16?.meetings ?? []) {
    const issue = m.issues.find((i) => i.resolution?.task === t.id)
    if (!issue) continue
    events.push({
      at: m.created,
      label: '发起会议',
      actor: '发起人未记录',
      source: '会议 · ' + m.title,
      detail: issue.title,
    })
    for (const p of issue.posts) {
      const speaker = m.members.find((s) => s.id === p.by)
      if (speaker) remember(speaker.id, speaker.name)
      events.push({
        at: p.at,
        label: p.kind,
        actor: speaker?.name ?? 'CEO',
        source: '会议发言',
        detail: p.text,
      })
    }
    const d = issue.resolution!
    events.push({
      at: d.at,
      label: '决定并派工',
      actor: 'CEO',
      source: '议题决议',
      detail: [d.note, d.format, d.due].filter(Boolean).join(' · '),
    })
  }
  if (run) for (const s of run.steps) remember(s.who, s.name)
  const owner = names.get(t.owner)!
  events.push({
    at: t.created,
    label: '任务建立',
    actor: '负责人 · ' + owner,
    source: '任务记录',
    detail: w.prompt + '\n资料 · ' + w.sourceName,
  })
  if (run) {
    for (const s of run.steps)
      events.push({
        at: s.at,
        label: s.action,
        actor: s.name,
        source: '协作记录',
        detail: s.detail,
      })
  } else {
    if (w.collaboration || t.id === w.attempt)
      remarks.push('详细协作记录已不可用，以下根据交付回执回放。')
    if (w.trace.length)
      events.push({
        label: '执行摘要',
        actor: '负责人 · ' + owner,
        source: '任务回执',
        detail: w.trace.join('\n'),
      })
    if (w.plan)
      for (const part of w.plan.parts) {
        const body = w.parts?.find((p) => p.kind === part.kind)?.body
        if (body)
          events.push({
            label: skills[part.kind],
            actor: part.member.name,
            source: '分工回执',
            detail: body,
          })
      }
  }
  if (w.citations?.length)
    events.push({
      label: '核对来源',
      actor: owner,
      source: '引用记录',
      detail: w.citations.map((v) => v.name + ' · 第 ' + v.line + ' 行\n' + v.text).join('\n\n'),
    })
  events.push({
    at: w.finished,
    label: '提交交付',
    actor: owner,
    source: '交付回执',
    detail: w.name + ' · 第 ' + t.round + ' 轮',
    body: w.body,
  })
  const link = c.m27?.links.find((l) => l.task === t.id)
  const routine = link && c.m27?.routines.find((r) => r.id === link.id)?.versions[link.version - 1]
  if (link && routine)
    events.push({
      label: routine.name + ' · V' + link.version,
      actor: '检查人未记录',
      source: '部门流程当前自查状态',
      detail: routine.steps
        .map((v, i) => (link.checked.includes(i) ? '已检查' : '待检查') + ' · ' + v)
        .join('\n'),
    })
  if (t.state === 'done')
    events.push({
      label: '验收通过',
      actor: 'CEO',
      source: '任务状态',
      detail: '当前任务已归档，未单独记录验收时间。',
    })
  remarks.push('工作单保留当前正文。提交后如有手动编辑，不保留逐次改动。')
  return {
    events,
    members: [...names.values()],
    remarks,
    revisions:
      w.collaboration?.revisions ??
      run?.steps.filter((s) => s.action.startsWith('退回第')).length ??
      0,
  }
}
function projectReplay(p: Project): Replay {
  const events: Event[] = [
    {
      at: p.created,
      label: '项目建立',
      actor: '负责人 · ' + p.members.lead.name,
      source: '项目记录',
      detail: p.goal + '\n资料 · ' + p.sourceName,
    },
  ]
  for (const post of p.posts) {
    events.push({
      at: post.time,
      label: '项目发言',
      actor: post.by === 'CEO' ? 'CEO' : p.members[post.by].name,
      source: '项目群聊',
      detail: post.text,
    })
  }
  const d = p.decision
  if (d)
    events.push({
      at: d.time,
      label: '选定' + routes[d.route],
      actor: 'CEO',
      source: '项目决策',
      detail: [d.reason, d.evidence, d.waivedCase ? '已取消真实案例要求' : '']
        .filter(Boolean)
        .join('\n'),
    })
  const review = p.review!
  const kinds = {
    initial: '提交初稿',
    revision: '按批注返工',
    restore: '恢复旧稿',
    edit: '手动编辑',
  }
  for (const v of review.versions) {
    const f = v.feedback
    const note = f
      ? '批注 · ' + (f.line ? '原稿第 ' + f.line + ' 行' : '全文') + '\n' + f.note + '\n'
      : ''
    events.push({
      at: v.at,
      label: kinds[v.kind] + ' · V' + v.number,
      actor: v.kind === 'edit' || v.kind === 'restore' ? 'CEO' : p.members.editor.name,
      source: '正文版本 · 封面 V' + v.cover,
      detail: note + v.note + (v.parent ? '\n基于正文 V' + v.parent : ''),
      body: v.body,
      parent: v.parent ? review.versions[v.parent - 1].body : undefined,
    })
  }
  const cover = p.tasks?.designer
  if (cover?.output)
    events.push({
      at: cover.finished,
      label: '封面交付',
      actor: p.members.designer.name,
      source: '设计回执',
      detail: cover.output,
    })
  for (const a of review.approvals) {
    events.push({
      at: a.at,
      label: '批准 V' + a.version,
      actor: 'CEO',
      source: '验收记录',
      detail: '正文 V' + a.version + ' · 封面 V' + review.versions[a.version - 1].cover,
    })
  }
  events.sort((a, b) => (a.at ?? Infinity) - (b.at ?? Infinity))
  return {
    events,
    members: roles.map((k) => p.members[k].name),
    remarks: [
      '项目发言与版本记录分别保留。同一时间的记录按来源顺序显示。旧档补建的首版和验收时间可能沿用交付或群聊时间。',
    ],
    revisions: review.versions.filter((v) => v.kind === 'revision').length,
  }
}
export function replay(c: Company, row: Delivery): Replay {
  if (row.kind === 'task') {
    const t = c.tasks.find((t) => t.id === row.id)
    if (t?.work?.body && (t.state === 'review' || t.state === 'done')) return taskReplay(c, t)
  } else {
    const p = c.projects?.find((p) => p.id === row.id)
    if (p?.review && currentVersion(p)) return projectReplay(p)
  }
  throw Error('当前公司未找到这份交付。')
}
export function changes(event: Event) {
  if (!event.parent || !event.body) return []
  return compareLines(event.parent, event.body)
    .filter((d) => d.kind !== 'same')
    .map((d) => (d.kind === 'add' ? '＋ ' + d.right : '－ ' + d.left) + ' · ' + d.value)
}
export function suggest(row: Delivery, revisions: number): Draft {
  return {
    name: row.kind === 'task' ? '协作交付检查' : '文章交付检查',
    note: '',
    steps: [
      '核对资料与本次授权范围',
      '逐条检查原文行号与结论',
      ...(revisions ? ['对照退回意见逐项复核修改结果'] : []),
      ...(row.kind === 'project' ? ['核对正文与封面的标题及批准版本'] : ['标出风险和待确认事项']),
    ],
  }
}
export function record(
  c: Company,
  row: Delivery,
  draft: Draft,
  previous: string,
  now = Date.now(),
) {
  const live = deliveries(c).find((x) => x.id === row.id && x.kind === row.kind)
  if (!live?.approved || !row.approved || live.version !== row.version)
    throw Error('只能复盘当前已验收版本，请重新选择。')
  const entries = c.m26?.entries ?? []
  const latest = entries.find((e) => e.target === row.id)
  if ((latest?.id ?? '') !== previous) throw Error('已保存过新复盘，请刷新查看。')
  // A project can approve an older version again. Check staleness across the
  // project, but compare the draft only to the most recent recap for this version.
  const active = entries.find((e) => e.target === row.id && e.version === row.version)
  if (!validDraft(draft))
    throw Error('请填写流程名、改进意见与 1 至 12 条不重复的验收步骤，每条最多 120 字。')
  if (entries.length >= limit) throw Error('复盘已达 300 份上限，请先下载记录。')
  if (
    active &&
    active.name === draft.name &&
    active.note === draft.note &&
    active.steps.join('\n') === draft.steps.join('\n')
  )
    throw Error('本版已保存相同复盘。')
  const entry: Recap = {
    id: uid(),
    kind: row.kind,
    target: row.id,
    version: row.version,
    at: now,
    name: draft.name,
    note: draft.note,
    steps: [...draft.steps],
  }
  const next = { entries: [entry, ...entries] }
  if (!validM26(next, c)) throw Error('复盘记录未通过校验。')
  c.m26 = next
  return entry
}
export function transfer(e: Recap, destination: 15 | 27) {
  // No implicit source title, text, names, original inputs or credentials.
  return destination === 27
    ? { name: e.name, text: e.steps.join('\n') }
    : {
        name: '工作复盘 · ' + e.name + '.md',
        text: [
          '# ' + e.name,
          '## 改进意见',
          e.note,
          '## 下次验收清单',
          e.steps.map((s) => '- ' + s).join('\n'),
        ].join('\n\n'),
      }
}
