import type { Company } from '../office/model'
import { log, uid } from '../office/journal'
import { currentVersion } from './review'

export type Sheet = { name: string; rows: string[][] }
export type Slide = { title: string; body: string }
export type Content =
  | { kind: 'docx'; text: string }
  | { kind: 'xlsx'; sheets: Sheet[] }
  | { kind: 'pptx'; slides: Slide[] }
export type Draft = { title: string; source: string; content: Content }
type Revision = Draft & { parent: number; at: number }
type Note = {
  id: string
  at: number
  version: number
  assignee: string
  note: string
  resolved: boolean
}
export type DeskFile = { id: string; versions: Revision[]; notes: Note[] }
export type M18Data = { files: DeskFile[] }
export const bounds = { rows: 200, cols: 26, cells: 6000, sheets: 12, slides: 60, text: 80000 }
export const labels = { docx: '文档', xlsx: '表格', pptx: '演示' }
export const col = (i: number) => String.fromCharCode(65 + i)
export const titleOf = (name: string) =>
  name
    .replace(/\.(?:docx|pptx|xlsx|txt|md|csv|tsv)$/i, '')
    .slice(0, 90)
    .trim() || '未命名'
export const sheetName = (s: string) => !!s.trim() && !/[\\/:*?\[\]]/.test(s) && !/^'|'$/.test(s)
export function blank(kind: Content['kind']): Draft {
  const content: Content =
    kind === 'docx'
      ? { kind, text: '' }
      : kind === 'pptx'
        ? { kind, slides: [{ title: '', body: '' }] }
        : {
            kind,
            sheets: [{ name: 'Sheet1', rows: Array.from({ length: 5 }, () => ['', '', '', '']) }],
          }
  return { title: '未命名' + labels[kind], source: '', content }
}

const str = (s: unknown, n: number): s is string =>
  typeof s === 'string' && s.length <= n && !/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/.test(s)
const list = (a: unknown, max: number): a is any[] =>
  Array.isArray(a) && a.length > 0 && a.length <= max
const stamp = (n: unknown) =>
  Number.isSafeInteger(n) && Number(n) > 0 && Number(n) < 8640000000000000
const code = (s: unknown) => str(s, 64) && /^[a-z0-9]+$/i.test(s)

export function validDraft(d: Draft) {
  if (!str(d?.title, 90) || !d.title.trim() || !str(d.source, 200) || !d.content) return false
  const x = d.content
  if (x.kind === 'docx') return str(x.text, bounds.text)
  if (x.kind === 'pptx')
    return (
      list(x.slides, bounds.slides) &&
      x.slides.every((s) => str(s?.title, 300) && str(s?.body, 12000)) &&
      x.slides.reduce((n, s) => n + s.title.length + s.body.length, 0) <= bounds.text
    )
  if (x.kind !== 'xlsx' || !list(x.sheets, bounds.sheets)) return false
  const names = new Set<string>()
  let cells = 0,
    size = 0
  for (const s of x.sheets) {
    if (!str(s?.name, 31) || !sheetName(s.name) || names.has(s.name.toLowerCase())) return false
    names.add(s.name.toLowerCase())
    if (!list(s.rows, bounds.rows)) return false
    for (const row of s.rows) {
      if (!list(row, bounds.cols) || row.length !== s.rows[0].length) return false
      cells += row.length
      for (const value of row) {
        if (!str(value, 4000)) return false
        size += value.length
      }
    }
  }
  return cells <= bounds.cells && size <= bounds.text
}

export function validM18(data: unknown, _company: Company): data is M18Data {
  const x = data as M18Data
  if (!Array.isArray(x?.files) || x.files.length > 36 || JSON.stringify(x).length > 600000)
    return false
  const ids = new Set<string>()
  for (const f of x.files) {
    if (!code(f?.id) || ids.has(f.id) || !list(f.versions, 40)) return false
    ids.add(f.id)
    for (const [i, v] of f.versions.entries()) {
      if (
        !validDraft(v) ||
        !stamp(v.at) ||
        v.content.kind !== f.versions[0].content.kind ||
        !Number.isInteger(v.parent) ||
        v.parent > i ||
        v.parent < (i ? 1 : 0)
      )
        return false
    }
    if (!Array.isArray(f.notes) || f.notes.length > 100) return false
    for (const n of f.notes) {
      if (
        !code(n?.id) ||
        ids.has(n.id) ||
        !stamp(n.at) ||
        !str(n.assignee, 40) ||
        !str(n.note, 500) ||
        !n.note.trim() ||
        typeof n.resolved !== 'boolean' ||
        !Number.isInteger(n.version) ||
        n.version < 1 ||
        n.version > f.versions.length
      )
        return false
      ids.add(n.id)
    }
  }
  return true
}
function commit(c: Company, file: DeskFile, text: string) {
  const next = { files: [file, ...(c.m18?.files || []).filter((f) => f.id !== file.id)] }
  if (!validM18(next, c))
    throw Error(
      '已达办公区容量或版本上限，请先下载文件。每家公司最多 36 份文件、每份 40 版、合计 60 万字符。',
    )
  c.m18 = next
  log(c, text.slice(0, 150))
}
export function saveRevision(c: Company, draft: Draft, id = '', expected = 0, parent = expected) {
  const file = id ? c.m18?.files.find((x) => x.id === id) : { id: uid(), versions: [], notes: [] }
  if (!file || file.versions.length !== expected)
    throw Error('已有新版本，请另存副本或重新打开最新版本。')
  if (!validDraft(draft)) throw Error('请检查标题、工作表名称、字数或文件大小。')
  const { title, content, source } = draft
  const v = {
    title: title.trim(),
    source,
    content: structuredClone(content),
    at: Date.now(),
    parent,
  }
  const versions = [...file.versions, v]
  commit(c, { ...file, versions }, '保存办公文件「' + v.title + '」V' + versions.length)
  return file.id
}
export function addNote(c: Company, id: string, version: number, staff: string, note: string) {
  const file = c.m18?.files.find((f) => f.id === id)
  const assignee = staff ? c.staff.find((s) => s.id === staff)?.name : 'CEO'
  if (!assignee || !file?.versions[version - 1] || !note.trim() || note.length > 500)
    throw Error('请选择有效的版本和审阅人，并补充批注。')
  const entry = { id: uid(), at: Date.now(), version, assignee, note: note.trim(), resolved: false }
  commit(
    c,
    { ...file, notes: [entry, ...file.notes] },
    '办公文件 V' + version + ' · 新增给' + assignee + '的批注',
  )
}
export function toggleNote(c: Company, id: string, noteId: string) {
  const file = c.m18?.files.find((f) => f.id === id)
  if (!file?.notes.some((n) => n.id === noteId)) throw Error('未找到批注')
  const notes = file.notes.map((n) => (n.id === noteId ? { ...n, resolved: !n.resolved } : n))
  commit(c, { ...file, notes }, '更新办公文件的批注状态')
}
export const taskMaterialId = (task: { id: string }) => 'task:' + task.id
export const acceptedTaskSource = (task: { id: string; round: number }) => 'task/' + task.id + '/' + task.round

export function materials(c: Company) {
  return [
    ...c.tasks
      .filter((t) => t.work?.body)
      .map((t) => ({
        id: taskMaterialId(t),
        name: t.title,
        text: t.work!.body!,
        source: '任务 · ' + t.title,
      })),
    ...(c.projects || []).flatMap((p) => {
      const v = currentVersion(p)
      return v
        ? [
            {
              id: 'project:' + p.id,
              name: p.title,
              text: v.body,
              source: '项目 · ' + p.title + ' V' + v.number,
            },
          ]
        : []
    }),
  ]
}

// Only these whole expressions have spreadsheet semantics. Everything else is text.
export const formula =
  /^=(SUM|AVERAGE|COUNT|MIN|MAX)\(([A-Z])([1-9]\d{0,2}):([A-Z])([1-9]\d{0,2})\)$/i
export const numeric = (s: string) =>
  /^-?(0|[1-9]\d*)(\.\d+)?$/.test(s) && s.replace(/\D/g, '').length <= 15
export function calculate(rows: string[][]) {
  const values = rows.map((r) => r.slice())
  const seen = new Map<number, string>()
  let budget = 200000
  const visit = (r: number, c: number, depth: number): string => {
    const text = rows[r][c],
      m = text.toUpperCase().match(formula)
    if (!m) return text
    const key = r * bounds.cols + c
    if (seen.has(key)) return seen.get(key)!
    if (depth > 32 || budget <= 0) return '#LIMIT!'
    seen.set(key, '#CYCLE!')
    const start = m[2].charCodeAt(0) - 65,
      end = m[4].charCodeAt(0) - 65
    let result = '#REF!'
    if (start <= end && +m[3] <= +m[5] && end < rows[0].length && +m[5] <= rows.length) {
      const input: number[] = []
      let error = ''
      for (let y = +m[3] - 1; y < +m[5] && !error; y++) {
        for (let x = start; x <= end; x++) {
          if (--budget < 0) {
            error = '#LIMIT!'
            break
          }
          const s = visit(y, x, depth + 1)
          if (formula.test(rows[y][x]) && s.startsWith('#')) {
            error = s
            break
          }
          if (numeric(s) || formula.test(rows[y][x])) input.push(+s)
        }
      }
      const sum = input.reduce((a, b) => a + b, 0)
      result =
        error ||
        (m[1] === 'AVERAGE' && !input.length
          ? '#DIV/0!'
          : String(
              m[1] === 'COUNT'
                ? input.length
                : m[1] === 'AVERAGE'
                  ? sum / input.length
                  : m[1] === 'MAX' && input.length
                    ? Math.max(...input)
                    : m[1] === 'MIN' && input.length
                      ? Math.min(...input)
                      : sum,
            ))
    }
    seen.set(key, result)
    return result
  }
  values.forEach((row, y) => row.forEach((_, x) => (row[x] = visit(y, x, 0))))
  return values
}
export function asText(x: Content, results = false) {
  if (x.kind === 'docx') return x.text
  if (x.kind === 'pptx')
    return x.slides.map((s) => '# ' + s.title + '\n' + s.body).join('\n\n---\n\n')
  return x.sheets
    .map(
      (s) =>
        '# ' +
        s.name +
        '\n' +
        (results ? calculate(s.rows) : s.rows).map((r) => r.join('\t')).join('\n'),
    )
    .join('\n\n')
}
