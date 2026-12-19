import { inspectSnapshot, type CloudPreview } from './cloud'
import { uid } from '../../../../shared/domain/office/journal'
import type { DeskFile } from '../../../../shared/domain/projects/documents'
import type { Company } from '../../../../shared/domain/office/model'

export type Choice = 'local' | 'remote' | 'both'
export type Decisions = Record<string, Choice>
export type Difference = {
  key: string
  title: string
  local: string
  remote: string
  base: string
  both: boolean
}
export type MergePlan = {
  conflicts: Difference[]
  changes: string[]
  localChanges: number
  remoteChanges: number
  combine: (decisions: Decisions) => CloudPreview
}

const labels: Record<string, string> = {
  name: '公司名称',
  depts: '部门',
  staff: '员工',
  items: '工位及家具',
  layout: '空间布局',
  tasks: '工作单',
  projects: '项目',
  preferences: '部门偏好',
  m13: '协作记录',
  m14: '技能',
  m15: '知识条目',
  m16: '会议',
  m17: '人事',
  m18: '办公文件',
  m19: '收支',
  m20: '员工生活',
  m21: '楼层',
  m24: '订阅及市场',
  m25: '公司模板',
  m26: '复盘',
  m27: '部门流程',
  portfolio: '交付项目与版本记录',
}

// A task, file with its revision lineage, or member with permissions is one
// decision. Never combine arbitrary nested fields into a new authorization.
const collections = new Map([
  ['tasks', ''],
  ['projects', ''],
  ['staff', ''],
  ['m13', 'runs'],
  ['m15', 'docs'],
  ['m16', 'meetings'],
  ['m18', 'files'],
  ['m19', 'entries'],
  ['m26', 'entries'],
])
type Row = { id: string; name?: string; title?: string; goal?: string }
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
function getRows(value: unknown, key: string) {
  if (value === undefined) return new Map<string, Row>()
  const rows = key ? (value as Record<string, unknown>)[key] : value
  if (!Array.isArray(rows) || (key && Object.keys(value as object).length !== 1)) return
  const byId = new Map<string, Row>()
  for (const row of rows) {
    if (!row || typeof row.id !== 'string' || !row.id || byId.has(row.id)) return
    byId.set(row.id, row)
  }
  return byId
}

function summary(value: unknown) {
  if (value === undefined) return '无此记录'
  if (typeof value === 'string') return value
  const raw = JSON.stringify(value, null, 2)
  return raw.length <= 4000 ? raw : raw.slice(0, 1800) + '\n… 中间内容已省略 …\n' + raw.slice(-1800)
}
function describe(key: string, row?: Row) {
  const title = Object.hasOwn(labels, key) ? labels[key] : key
  if (!row) return title
  const filename = key === 'm18' ? (row as DeskFile).versions.at(-1)?.title : undefined
  const name = filename || row.name || row.title || row.goal
  return (
    title +
    ' · ' +
    (typeof name === 'string' ? name.slice(0, 48) + ' ' : '') +
    '#' +
    row.id.slice(-6)
  )
}

function read(raw: string) {
  inspectSnapshot(raw)
  return JSON.parse(raw).company as Company
}

function secondFile(file: DeskFile): DeskFile {
  // Keep both histories intact, but assign independent identifiers, including
  // for notes whose identifiers must be unique across all files.
  return { ...file, id: uid(), notes: file.notes.map((note) => ({ ...note, id: uid() })) }
}

export function planMerge(baseRaw: string, localRaw: string, remoteRaw: string): MergePlan {
  const base = read(baseRaw),
    local = read(localRaw),
    remote = read(remoteRaw)
  const fields = new Set([...Object.keys(base), ...Object.keys(local), ...Object.keys(remote)])
  const conflicts: Difference[] = [],
    changes: string[] = []
  let localChanges = 0,
    remoteChanges = 0
  const resolve = (
    key: string,
    title: string,
    b: unknown,
    a: unknown,
    r: unknown,
    both = false,
  ) => {
    if (same(a, r)) return () => a
    if (same(a, b)) {
      remoteChanges++
      changes.push('云端 · ' + title + (r === undefined ? '（移除）' : ''))
      return () => r
    }
    if (same(r, b)) {
      localChanges++
      changes.push('本地 · ' + title + (a === undefined ? '（移除）' : ''))
      return () => a
    }
    conflicts.push({ key, title, local: summary(a), remote: summary(r), base: summary(b), both })
    return (choices: Decisions) => {
      const pick = choices[key]
      if (pick === 'remote' || (pick === 'both' && both)) return r
      if (pick === 'local') return a
      throw Error('请先为全部冲突选择保留方式。')
    }
  }
  const produce = new Map<string, (choices: Decisions) => unknown>()
  for (const field of fields) {
    if (field === 'id' || field === 'events') continue
    const k = field as keyof Company
    const b = base[k],
      a = local[k],
      r = remote[k]
    const inner = collections.get(field)
    if (inner !== undefined && !same(a, b) && !same(r, b) && !same(a, r)) {
      const before = getRows(b, inner),
        mine = getRows(a, inner),
        theirs = getRows(r, inner)
      if (before && mine && theirs) {
        const ids = new Set([...theirs.keys(), ...mine.keys(), ...before.keys()])
        const entries = [...ids].map((id) => {
          const key = field + '-' + id
          const l = mine.get(id),
            v = theirs.get(id)
          const both =
            field === 'm18' &&
            !!l &&
            !!v &&
            !same(l, v) &&
            !same(l, before.get(id)) &&
            !same(v, before.get(id))
          const extra = both ? secondFile(l as DeskFile) : undefined
          const select = resolve(key, describe(field, l || v), before.get(id), l, v, both)
          return (choices: Decisions) => {
            const row = select(choices)
            return extra && choices[key] === 'both' ? [row, extra] : row === undefined ? [] : [row]
          }
        })
        produce.set(field, (choices) => {
          const rows = entries.flatMap((entry) => entry(choices))
          if (field === 'm13') {
            const runs = rows as { created: number }[]
            return { runs: runs.sort((x, y) => y.created - x.created).slice(0, 10) }
          }
          // M26 reads the first recap for each delivery as its latest one.
          // Both branches added their recaps after the base, even with clock skew.
          if (field === 'm26') {
            const recaps = rows as { id: string; at: number }[]
            recaps.sort((x, y) => {
              const fromBase = Number(before.has(x.id)) - Number(before.has(y.id))
              return fromBase || y.at - x.at
            })
            return { entries: recaps }
          }
          return inner ? { [inner]: rows } : rows
        })
        continue
      }
    }
    produce.set(field, resolve(field, describe(field), b, a, r))
  }
  return {
    conflicts,
    changes,
    localChanges,
    remoteChanges,
    combine(choices) {
      const company = Object.fromEntries(
        [...produce].map(([field, select]) => [field, select(choices)]),
      )
      company.id = remote.id
      const events = new Map(
        [...remote.events, ...local.events].map((row) => [JSON.stringify(row), row]),
      )
      company.events = [...events.values()].sort((x, y) => y.time - x.time).slice(0, 40)
      const raw = JSON.stringify({ format: 'consors-company', version: 1, company }, null, 2)
      try {
        return inspectSnapshot(raw)
      } catch {
        throw Error('合并后存在失效的关联、权限冲突或容量超限。请更换选择，或保留双方独立副本。')
      }
    },
  }
}
