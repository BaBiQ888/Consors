import type { Company } from '../office/model'
import type { Project } from '../collaboration/project'
import { uid, log } from '../office/journal'
import { validateSource, type Usage } from '../platform/work'

export const openings = {
  question: '问题开场',
  summary: '要点先行',
} as const
export type Opening = keyof typeof openings
export const instruction = {
  question: '用一个与当前读者困难相关的问题开场，再给出具体做法。',
  summary: '开头先用一句话概括读者能得到什么，再展开细节。',
}
export type Preference = {
  id: string
  dept: string
  origin: string
  version: number
  style: Opening
  created: number
  revoked?: number
}
export type Feedback = {
  note: string
  action: Opening | 'replace' | 'model'
  line: number
  replacement: string
  title: string
}
export type Revision = {
  id: string
  parent: number
  feedback: Feedback
  engine: string
  at: number
  error?: string
}
export type Version = {
  number: number
  parent: number
  task: string
  at: number
  body: string
  cover: number
  kind: 'initial' | 'edit' | 'revision' | 'restore'
  note: string
  engine: string
  usage?: Usage
  feedback?: Feedback
}
export type Review = {
  versions: Version[]
  approvals: { version: number; at: number }[]
  pending?: Revision
}

export function headline(article: string) {
  const title = article.match(/^#[ \t]+(.{1,160})$/m)?.[1]?.trim()
  if (!title) throw Error('正文需要一行以 # 和空格开头的标题')
  const chars = Array.from(title)
  return chars.length > 48 ? chars.slice(0, 47).join('') + '…' : title
}
export function currentVersion(p: Project) {
  const r = p.review
  if (!r) return
  return p.stage === 'archived' ? r.versions[r.approvals.at(-1)!.version - 1] : r.versions.at(-1)
}
export function version(p: Project, n: number): Version {
  const v = p.review?.versions[n - 1]
  if (!v || v.number !== n) throw Error('请重新选择本项目中的版本')
  return v
}
// Keep the original M3 task receipts intact. Older saves did not carry a
// review ledger. Reconstruct their first version from the actual delivery.
export function initReview(p: Project) {
  if (p.review || !p.tasks?.editor.output || !p.tasks.designer.output) return
  const t = p.tasks.editor
  const at = t.finished ?? p.created
  p.review = {
    versions: [
      {
        number: 1,
        parent: 0,
        task: t.id,
        at,
        body: t.output!,
        cover: 1,
        kind: 'initial',
        note: '编辑提交初稿',
        engine: p.engine || '原始交付',
        usage: p.usage,
      },
    ],
    approvals: p.stage === 'archived' ? [{ version: 1, at: p.posts.at(-1)?.time ?? at }] : [],
  }
}
export function assertProject(c: Company, p: Project) {
  if (!c.projects?.includes(p) || !p.review) throw Error('项目或交付物已变更')
}
export function approve(c: Company, p: Project, n: number, now: number) {
  assertProject(c, p)
  if (p.stage !== 'review' || p.review!.pending) throw Error('当前无法审批，请先处理待办的返工')
  const v = version(p, n)
  p.review!.approvals.push({ version: v.number, at: now })
  p.stage = 'archived'
  p.posts.push({
    by: 'CEO',
    text: '验收正文 V' + n + ' 和封面 V' + v.cover + '，仅归档，不发布。',
    time: now,
  })
  log(c, '验收了「' + p.title + '」正文 V' + n + ' 和封面 V' + v.cover)
}
export function appendVersion(
  c: Company,
  p: Project,
  parent: number,
  change: Pick<Version, 'kind' | 'body' | 'note' | 'engine' | 'at'> &
    Partial<Pick<Version, 'task' | 'feedback' | 'usage'>>,
) {
  assertProject(c, p)
  const r = p.review!,
    base = version(p, parent)
  if ((p.stage !== 'review' && !(p.stage === 'archived' && change.kind === 'restore')) || r.pending)
    throw Error('请先完成当前审阅或返工')
  validateSource({ id: p.id, name: '正文.md', text: change.body })
  const title = headline(change.body)
  if (change.kind !== 'restore' && change.body.trim() === base.body.trim())
    throw Error('正文没有变化，请调整修改内容')
  const number = r.versions.length + 1
  const cover = title === headline(base.body) ? base.cover : number
  const next: Version = { ...change, number, parent, task: change.task || uid(), cover }
  r.versions.push(next)
  p.stage = 'review'
  const text =
    (change.kind === 'restore'
      ? '恢复了'
      : change.kind === 'revision'
        ? '按批注修改了'
        : '编辑了') +
    '正文 V' +
    parent +
    '，已生成 V' +
    number +
    '。' +
    (cover === number ? '已按新标题重排封面。' : '沿用封面 V' + cover + '。')
  p.posts.push({ by: change.kind === 'revision' ? 'editor' : 'CEO', time: next.at, text })
  log(c, '「' + p.title + '」' + text)
  return next
}
export function edit(
  c: Company,
  p: Project,
  parent: number,
  body: string,
  note: string,
  at: number,
) {
  if (note.length > 260) throw Error('修改说明过长')
  return appendVersion(c, p, parent, {
    kind: 'edit',
    body,
    note: note.trim() || 'CEO 编辑正文',
    engine: '手动编辑',
    at,
  })
}
export function restoreVersion(c: Company, p: Project, parent: number, at: number) {
  if (Object.values(p.members).some((m) => !c.staff.some((s) => s.id === m.id)))
    throw Error('原团队已有员工离岗，请在专业办公中另存新稿。')
  return appendVersion(c, p, parent, {
    kind: 'restore',
    body: version(p, parent).body,
    note: '从 V' + parent + ' 恢复，须重新验收',
    engine: '恢复旧稿',
    at,
  })
}

export function activePreference(c: Company, dept: string) {
  return c.preferences?.find((x) => x.dept === dept && x.revoked === undefined)
}
export function usedPreference(c: Company, p: Project) {
  return p.preference
    ? c.preferences?.find((x) => x.id === p.preference && x.dept === p.members.editor.dept)
    : undefined
}
export function remember(c: Company, p: Project, n: number, style: Opening, at: number) {
  assertProject(c, p)
  if (!Object.hasOwn(openings, style) || p.stage !== 'archived' || currentVersion(p)?.number !== n)
    throw Error('只能采用本次验收版本的偏好')
  const dept = p.members.editor.dept,
    old = activePreference(c, dept)
  if (old?.origin === p.id && old.version === n && old.style === style) return old
  if (old) old.revoked = at
  const rule: Preference = { id: uid(), dept, style, origin: p.id, version: n, created: at }
  ;(c.preferences ??= []).unshift(rule)
  log(c, dept + ' 已确认「' + openings[style] + '」，从下个项目开始生效')
  return rule
}
export function revoke(c: Company, id: string, now: number) {
  const rule = c.preferences?.find((x) => x.id === id)
  if (!rule || rule.revoked !== undefined) throw Error('该偏好已撤销')
  rule.revoked = now
  log(c, '撤销了' + rule.dept + '的「' + openings[rule.style] + '」')
}
export function preferenceSource(c: Company, rule: Preference) {
  const p = c.projects?.find((v) => v.id === rule.origin)
  if (!p) return ''
  return '《' + p.title + '》V' + rule.version
}

// Local writing recipes use only the selected article. No names, quotations
// or customer stories are copied from the preference's original project.
export function openingSentence(body: string, style: Opening) {
  const topic = headline(body).split(' · ')[0]
  const material = body.split(/\n## (?:资料出处|参考资料)/)[0]
  if (style === 'question') {
    if (/采访/.test(material) && /行号/.test(material))
      return '想核对一句引语，难道要把整份采访记录再读一遍吗？'
    if (/批注/.test(material) && /返工/.test(material))
      return '如果只想改第一段，怎么让编辑知道具体要改哪一句？'
    return '第一次了解「' + topic + '」，最容易卡在哪一步？'
  }
  if (/采访/.test(material) && /行号/.test(material))
    return '先看能解决的问题。拿到采访摘录后，你可以按行号回到原文，核对每一句引语。'
  return '先看重点。这份「' + topic + '」整理了材料中的关键内容，方便你逐条核对。'
}
export function withOpening(body: string, style: Opening) {
  const title = /^#[ \t]+[^\r\n]+/m.exec(body)
  if (!title) throw Error('请先补充正文标题')
  const end = title.index + title[0].length
  let rest = body.slice(end).trimStart()
  for (const key of ['summary', 'question'] as const) {
    const prev = openingSentence(body, key)
    if (rest.startsWith(prev + '\n')) rest = rest.slice(prev.length).trimStart()
  }
  return body.slice(0, end) + '\n\n' + openingSentence(body, style) + '\n\n' + rest
}
export function reviseLocally(body: string, f: Feedback) {
  if (f.action === 'model') throw Error('本次返工需要模型授权')
  let next = body
  if (f.action === 'replace') {
    const lines = body.split('\n')
    if (!lines[f.line - 1]?.trim() || !f.replacement.trim())
      throw Error('请选择原文行并填写替换内容')
    lines[f.line - 1] = f.replacement.trim()
    next = lines.join('\n')
  } else next = withOpening(body, f.action)
  if (f.title.trim()) next = next.replace(/^#[ \t]+[^\r\n]+/m, () => '# ' + f.title.trim())
  return next
}
export function validFeedback(f: Feedback, source: string) {
  return (
    !!f &&
    text(f.note, 500) &&
    ['question', 'summary', 'replace', 'model'].includes(f.action) &&
    typeof f.title === 'string' &&
    f.title.length <= 80 &&
    !/[\r\n]/.test(f.title) &&
    typeof f.replacement === 'string' &&
    f.replacement.length <= 5000 &&
    Number.isInteger(f.line) &&
    f.line >= 0 &&
    (f.line === 0 || !!source.split('\n')[f.line - 1]?.trim()) &&
    (f.action !== 'replace' || (f.line > 0 && !!f.replacement.trim()))
  )
}
function text(s: unknown, max: number) {
  return typeof s === 'string' && s.length <= max && !!s.trim()
}
function validTime(n: number) {
  return Number.isSafeInteger(n) && n >= 0 && n <= 8640000000000000
}
function id(x: string) {
  return text(x, 64) && /^[a-zA-Z0-9]+$/.test(x)
}
function validUsage(u: Usage) {
  return !!u && [u.input, u.output].every((x) => x === null || (Number.isSafeInteger(x) && x >= 0))
}
export function validReview(p: Project) {
  const r = p.review
  if (r === undefined) return true
  if (
    !r ||
    !p.tasks?.editor.output ||
    !p.tasks.designer.output ||
    !['review', 'archived'].includes(p.stage) ||
    !Array.isArray(r.versions) ||
    !r.versions.length ||
    !Array.isArray(r.approvals)
  )
    return false
  const jobs = new Set<string>()
  for (const [index, v] of r.versions.entries()) {
    if (
      !v ||
      v.number !== index + 1 ||
      !Number.isInteger(v.parent) ||
      v.parent < 0 ||
      v.parent > index ||
      !id(v.task) ||
      jobs.has(v.task) ||
      !text(v.body, 30000) ||
      !text(v.engine, 128) ||
      !text(v.note, 500) ||
      !validTime(v.at) ||
      (v.usage !== undefined && !validUsage(v.usage))
    )
      return false
    jobs.add(v.task)
    if (index === 0) {
      if (
        v.feedback !== undefined ||
        v.parent !== 0 ||
        v.kind !== 'initial' ||
        v.body !== p.tasks.editor.output ||
        v.cover !== 1 ||
        v.task !== p.tasks.editor.id
      )
        return false
    } else {
      const base = r.versions[v.parent - 1]
      if (!base || !['revision', 'edit', 'restore'].includes(v.kind)) return false
      if (v.kind === 'restore' && base.body !== v.body) return false
      if (v.kind === 'revision' ? !validFeedback(v.feedback!, base.body) : v.feedback !== undefined)
        return false
      try {
        if (v.cover !== (headline(base.body) === headline(v.body) ? base.cover : v.number))
          return false
      } catch {
        return false
      }
    }
  }
  if (
    !r.approvals.every(
      (a) => a && Number.isInteger(a.version) && r.versions[a.version - 1] && validTime(a.at),
    )
  )
    return false
  if (p.stage === 'archived' && !r.approvals.length) return false
  if (r.pending !== undefined) {
    const t = r.pending
    if (
      !t ||
      p.stage !== 'review' ||
      !id(t.id) ||
      jobs.has(t.id) ||
      !Number.isInteger(t.parent) ||
      !r.versions[t.parent - 1] ||
      !text(t.engine, 128) ||
      !validTime(t.at) ||
      !validFeedback(t.feedback, r.versions[t.parent - 1].body) ||
      (t.error !== undefined && !text(t.error, 500))
    )
      return false
  }
  return true
}
export function validPreferences(c: Company) {
  if (c.preferences !== undefined && !Array.isArray(c.preferences)) return false
  const ids = new Set<string>(),
    active = new Set<string>()
  for (const r of c.preferences || []) {
    if (
      !r ||
      !id(r.id) ||
      ids.has(r.id) ||
      !validTime(r.created) ||
      typeof r.style !== 'string' ||
      !Object.hasOwn(openings, r.style) ||
      (r.revoked !== undefined && !validTime(r.revoked))
    )
      return false
    const original = c.projects?.find((x) => x.id === r.origin)
    if (
      !original ||
      r.dept !== original.members.editor.dept ||
      !original.review?.approvals.some((a) => a.version === r.version)
    )
      return false
    if (r.revoked === undefined) {
      if (active.has(r.dept)) return false
      active.add(r.dept)
    }
    ids.add(r.id)
  }
  return (c.projects || []).every((p) => {
    if (p.preference === undefined) return true
    const r = usedPreference(c, p)
    return (
      !!r &&
      r.origin !== p.id &&
      r.created <= p.created &&
      (r.revoked === undefined || p.created <= r.revoked)
    )
  })
}
