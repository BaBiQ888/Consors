import { deskExcerptLimit, deskHistoryLimit, deskReadingLimit, type DeskRow } from '../../../../shared/contracts/work-status'
import type { Company } from '../../../../shared/domain/office/model'
import { occupation, stages, type Route } from '../../../../shared/domain/collaboration/project'
import { versionsOf } from '../../../../shared/domain/projects/fileVersions'
import { currentVersion, headline } from '../../../../shared/domain/projects/review'

export type DeskFile = {
  source: 'task' | 'project' | 'order' | 'step'
  id: string
  title: string
  step: string
  at: number
  body: string
  cover?: Route
  version?: number
  group?: string
  author?: string
  filename?: string
}
export type DeskWork = { active?: DeskFile; result?: DeskFile; files?: DeskFile[] }
export const fileKey = (file: DeskFile) =>
  JSON.stringify([file.source, file.id, file.group, file.version, file.at])

// Keep the last actual delivery separate from a new assignment. Never infer
// a draft from the employee's goal, sources, animation or private messages.
export function deskWork(company: Company, rows: readonly DeskRow[]) {
  const work = new Map<string, DeskWork>(company.staff.map(p => [p.id, {}]))
  function put(owner: string, file: DeskFile) {
    const desk = work.get(owner)
    if (!desk) return
    if (file.body) (desk.files ??= []).push(file)
    const slot = file.body ? 'result' : 'active'
    if (!desk[slot] || desk[slot].at < file.at) desk[slot] = file
  }
  for (const t of company.tasks) {
    const w = t.work
    if (!w || t.state === 'stopped') continue
    if (t.state === 'review' || t.state === 'done') {
      if (!w.body?.trim()) continue
      const versions = versionsOf(t)
      for (let i = versions.length - 1; i >= 0; i--) {
        const v = versions[i]
        const step = i !== versions.length - 1 ? (v.approved ? '曾批准' : '历史稿')
          : t.state === 'review' ? '待验收' : v.approved ? '已批准' : '新版待审'
        put(t.owner, { source: 'task', id: t.id, title: t.title, version: i + 1, filename: w.name,
          step: 'V' + (i + 1) + ' · ' + step, at: v.at, body: v.body,
          author: v.author === 'ceo' ? '人工修订' : '员工交稿' })
      }
    } else {
      put(t.owner, { source: 'task', id: t.id, title: t.title, at: t.started || t.created,
        step: t.state === 'paused' ? '已暂停' : w.step, body: '' })
    }
  }
  for (const p of company.projects ?? []) {
    if (!p.tasks || p.stage === 'cancelled') continue
    const v = currentVersion(p)
    for (const role of ['editor', 'designer'] as const) {
      const job = p.tasks[role]
      const design = role === 'designer'
      const step = p.review?.pending ? (p.review.pending.error ? '修改中断' : '返工中') : stages[p.stage]
      const file = { source: 'project' as const, id: p.id, title: p.title, step, at: job.finished ?? p.created }
      if (job.output) {
        const versions = p.review?.versions.filter(row => !v || row.number <= v.number).reverse() ?? []
        const seen = new Set<number>()
        for (const row of versions.length ? versions : [undefined]) {
          const number = row ? (design ? row.cover : row.number) : 1
          if (seen.has(number)) continue
          seen.add(number)
          put(job.owner, { ...file, group: role, version: number, at: row?.at ?? file.at,
            step: row && row !== v ? '历史稿' : step,
            title: p.title + (design ? ' · 封面' : ' · 正文') + ' V' + number,
            body: row ? (design ? headline(row.body) : row.body) : job.output,
            cover: design ? p.decision?.route : undefined })
        }
      } else {
        put(job.owner, { ...file, step: occupation(company, job.owner) || step, body: '' })
      }
    }
  }
  const phases = { pending: '待执行', review: '待验收', approved: '已批准', returned: '已退回',
    stale: '上游已更新', failed: '执行失败', stopped: '已停止' }
  for (const p of company.portfolio?.projects ?? []) for (const step of p.steps) {
    const state = p.states[step.id]
    if (!state) continue
    for (const v of state.versions.slice().reverse()) {
      put(step.owner, { source: 'step', id: p.id, group: step.id, version: v.number,
        title: p.title + ' · ' + step.title, body: v.body, at: v.at,
        author: v.engine === 'manual' ? '人工修订' : v.engine === 'local' ? '本机规则' : '模型交稿',
        step: 'V' + v.number + ' · ' + (state.versions.at(-1) === v ? phases[state.phase] : '历史稿') })
    }
  }
  for (const row of rows) {
    const heading = row.excerpt?.match(/^#{1,3}[ \t]+([^\r\n]{1,100})$/m)?.[1]
    put(row.owner, { source: 'order', id: row.root, title: heading ?? row.label,
      author: row.label, step: row.step, at: row.updated, body: row.excerpt ?? '' })
  }
  for (const desk of work.values()) desk.files?.sort((a, b) => b.at - a.at)
  return work
}

const id = (v: unknown): v is string => typeof v === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(v)
const label = (v: unknown): v is string => typeof v === 'string' && !!v && v.length <= 160
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object'
export function deskReply(value: unknown, owners: readonly string[], previous?: string, historyOwner?: string) {
  const invalid = '工位数据不匹配'
  if (!record(value) || value.version !== 1 || typeof value.revision !== 'string' ||
    !/^[a-f0-9]{64}$/.test(value.revision)) throw Error(invalid)
  if (value.unchanged === true && value.revision === previous && value.items === undefined) return
  if (value.unchanged !== undefined || !Array.isArray(value.items) || value.items.length > owners.length * 2 +
    (historyOwner ? deskHistoryLimit - 1 : 0))
    throw Error(invalid)
  const seen = new Set<string>()
  let history = 0
  const rows: DeskRow[] = []
  for (const item of value.items) {
    if (!record(item)) throw Error(invalid)
    const { owner, root, label: title, step, updated, excerpt } = item
    if (!id(owner) || !owners.includes(owner) || !id(root) || !label(title) || !label(step) ||
      typeof updated !== 'number' || !Number.isSafeInteger(updated) || updated < 0 || updated > 8640000000000000 ||
      (excerpt !== undefined && (typeof excerpt !== 'string' || !excerpt || excerpt.length > (owner === historyOwner ? deskReadingLimit : deskExcerptLimit))))
      throw Error(invalid)
    const detailed = owner === historyOwner && !!excerpt
    if (detailed && ++history > deskHistoryLimit) throw Error(invalid)
    const key = owner + '/' + !!excerpt + (detailed ? '/' + root : '')
    if (seen.has(key)) throw Error(invalid)
    seen.add(key)
    rows.push({ owner, root, label: title, step, updated, excerpt })
  }
  return { revision: value.revision, rows }
}
