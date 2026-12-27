import { deskExcerptLimit, type DeskRow } from '../../../../shared/contracts/work-status'
import type { Company } from '../../../../shared/domain/office/model'
import { occupation, stages, type Route } from '../../../../shared/domain/collaboration/project'
import { currentVersion, headline } from '../../../../shared/domain/projects/review'

export type DeskFile = {
  source: 'task' | 'project' | 'order'
  id: string
  title: string
  step: string
  at: number
  body: string
  cover?: Route
}
export type DeskWork = { active?: DeskFile; result?: DeskFile }

// Keep the last actual delivery separate from a new assignment. Never infer
// a draft from the employee's goal, sources, animation or private messages.
export function deskWork(company: Company, rows: readonly DeskRow[]) {
  const work = new Map<string, DeskWork>(company.staff.map(p => [p.id, {}]))
  function put(owner: string, file: DeskFile) {
    const desk = work.get(owner)
    if (!desk) return
    const slot = file.body ? 'result' : 'active'
    if (!desk[slot] || desk[slot].at < file.at) desk[slot] = file
  }
  for (const t of company.tasks) {
    const w = t.work
    if (!w || t.state === 'stopped') continue
    if (t.state === 'review' || t.state === 'done') {
      if (!w.body?.trim()) continue
      const head = t.fileVersions?.at(-1)
      const step = t.state === 'review' ? '待验收' : head && !head.approved ? '新版待审' : '已批准'
      put(t.owner, {
        source: 'task', id: t.id, title: t.title,
        step: head ? 'V' + t.fileVersions!.length + ' · ' + step : step,
        at: head?.at ?? w.finished ?? t.created, body: head?.body ?? w.body,
      })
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
        put(job.owner, { ...file, at: v?.at ?? file.at,
          title: p.title + (design ? ' · 封面' : ' · 正文') + (v ? ' V' + (design ? v.cover : v.number) : ''),
          body: v ? (design ? headline(v.body) : v.body) : job.output,
          cover: design ? p.decision?.route : undefined })
      } else {
        put(job.owner, { ...file, step: occupation(company, job.owner) || step, body: '' })
      }
    }
  }
  for (const row of rows) put(row.owner, { source: 'order', id: row.root, title: row.label,
    step: row.step, at: row.updated, body: row.excerpt ?? '' })
  return work
}

const id = (v: unknown): v is string => typeof v === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(v)
const label = (v: unknown): v is string => typeof v === 'string' && !!v && v.length <= 160
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object'
export function deskReply(value: unknown, owners: readonly string[], previous?: string) {
  const invalid = '工位数据不匹配'
  if (!record(value) || value.version !== 1 || typeof value.revision !== 'string' ||
    !/^[a-f0-9]{64}$/.test(value.revision)) throw Error(invalid)
  if (value.unchanged === true && value.revision === previous && value.items === undefined) return
  if (value.unchanged !== undefined || !Array.isArray(value.items) || value.items.length > owners.length * 2)
    throw Error(invalid)
  const seen = new Set<string>()
  const rows: DeskRow[] = []
  for (const item of value.items) {
    if (!record(item)) throw Error(invalid)
    const { owner, root, label: title, step, updated, excerpt } = item
    if (!id(owner) || !owners.includes(owner) || !id(root) || !label(title) || !label(step) ||
      typeof updated !== 'number' || !Number.isSafeInteger(updated) || updated < 0 || updated > 8640000000000000 ||
      (excerpt !== undefined && (typeof excerpt !== 'string' || !excerpt || excerpt.length > deskExcerptLimit)))
      throw Error(invalid)
    const key = owner + '/' + !!excerpt
    if (seen.has(key)) throw Error(invalid)
    seen.add(key)
    rows.push({ owner, root, label: title, step, updated, excerpt })
  }
  return { revision: value.revision, rows }
}
