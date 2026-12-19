// Shared by the browser and the local SQLite service. A workspace is a set of
// UTF-8 virtual files. Names never resolve to paths on the host.
import {
  bytes,
  issue,
  type Job,
  type Package,
  type Language,
  type TextFile,
} from '../tools/runtime'
import { columns, totals } from '../tools/recipe'

export const sampleNote =
  '开放日安排在上午主展厅和下午创意工坊。\n小林负责周四前复核报名表。\n场地消防检查尚未确认，有延期风险。'
export const sampleGoal = '整理开放日的关键数字、行动分工和风险，标注原文行号。'
export const quota = { spaces: 8, files: 12, versions: 6, bytes: 128000 }
export const summaryName = 'report.md'
export function summarize(text: string, index?: number) {
  const choices = columns(text)
  const col = index === undefined ? choices.at(-1) : choices.find((c) => c.index === index)
  if (!col) throw Error('统计列已改变，请核对表格。')
  const [n, total, low, high] = totals(col.values)
  return (
    col.name +
    '合计 ' +
    total +
    '。\n本次统计 ' +
    n +
    ' 条记录，最小值 ' +
    low +
    '，最大值 ' +
    high +
    '。'
  )
}

export type Script = { language: Language; code: string; inputs: string[]; packages: Package[] }
export type Item = TextFile & { kind: 'input' | 'output'; run: string }
export type Version = { version: number; time: number; action: string }
export type Page = Version & { files: Item[]; program: Script | null }
export type Book = { id: string; name: string; pages: Page[] }
export type Archive = { schema: 1; books: Book[] }
export type Directory = { schema: 1; books: { id: string; name: string; pages: Version[] }[] }
export type View = {
  page: Page
  id: string
  head: number
  versions: Version[]
  spaces: { id: string; name: string }[]
}
export type Edit =
  | { action: 'save'; file: TextFile; kind: Item['kind'] }
  | { action: 'summarize'; file: TextFile; index: number }
  | { action: 'program'; script: Script }
  | { action: 'capture'; script: Script; files: TextFile[] }
  | { action: 'restore'; at: number }
  | { action: 'remove'; name: string }
  | { action: 'erase'; confirmed: true }
export type Command =
  | { action: 'open'; id: string; at?: number }
  | { action: 'create'; id: string; name: string }
  | (Edit & { id: string; version: number; run: string })
const validId = (s: unknown) => typeof s === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(s)
const seq = (n: number) => Number.isSafeInteger(n) && n >= 0
function exact(value: unknown, ...fields: string[]): boolean {
  return (
    !!value &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.keys(value).length === fields.length &&
    fields.every((k) => Object.hasOwn(value, k))
  )
}
function check(value: unknown, message = '请检查工作区、文件与版本。'): asserts value {
  if (!value) throw Error(message)
}
function validTitle(s: string) {
  return (
    typeof s === 'string' &&
    s.trim() &&
    s === s.trim() &&
    s.length <= 36 &&
    !/[\x00-\x1f\x7f<>/\\\u202a-\u202e\u2066-\u2069\ud800-\udfff]/u.test(s)
  )
}
function validFile(f: TextFile) {
  return (
    !!f &&
    typeof f.name === 'string' &&
    typeof f.text === 'string' &&
    !issue({ language: 'python', code: 'pass', files: [f], packages: [] })
  )
}
function assertScript(p: Script) {
  check(
    exact(p, 'language', 'code', 'inputs', 'packages') &&
      ['python', 'javascript'].includes(p.language) &&
      typeof p.code === 'string' &&
      Array.isArray(p.inputs) &&
      p.inputs.length <= 4 &&
      p.inputs.every((name) => validFile({ name, text: '' })) &&
      Array.isArray(p.packages) &&
      p.packages.length <= 4 &&
      new Set(p.packages.map((x) => x?.name)).size === p.packages.length &&
      p.packages.every(
        (x) =>
          exact(x, 'name', 'version') &&
          typeof x.name === 'string' &&
          /^[a-z][a-z0-9_-]{0,48}$/.test(x.name) &&
          typeof x.version === 'string' &&
          /^\d{1,5}(?:\.\d{1,5}){1,3}$/.test(x.version),
      ),
    '请核对程序、输入与离线依赖版本。',
  )
  const error = issue({
    language: p.language,
    code: p.code,
    files: p.inputs.map((name) => ({ name, text: '' })),
    packages: p.packages.map((x) => x.name),
  })
  check(!error, error)
}
export function task(page: Page, script: Script): Job {
  assertScript(script)
  const files = script.inputs.map((name) => {
    const f = page.files.find((x) => x.name === name)
    check(f, '所选输入已移除，请重新选择。')
    return { name, text: f.text }
  })
  const job = {
    language: script.language,
    code: script.code,
    files,
    packages: script.packages.map((p) => p.name),
  }
  const error = issue(job)
  check(!error, error)
  return job
}
export function matchVersions(script: Script, available: Package[]) {
  check(
    script.packages.every((p) =>
      available.some((x) => x.name === p.name && x.version === p.version),
    ),
    '所选依赖版本已改变，重新检查本机环境并选择版本。',
  )
}

const empty = (): Page => ({ version: 0, time: 0, action: '初始化', program: null, files: [] })
export function blank(): Archive {
  return { schema: 1, books: [{ id: 'main', name: '默认工作区', pages: [empty()] }] }
}
const labels = [
  '初始化',
  '保存文件',
  '汇总表格',
  '保存运行配置',
  '保存运行结果',
  '恢复版本',
  '移除文件',
  '清空工作区',
]
function validPage(page: Page) {
  check(
    exact(page, 'version', 'action', 'time', 'program', 'files') &&
      seq(page.version) &&
      seq(page.time) &&
      labels.includes(page.action) &&
      Array.isArray(page.files) &&
      page.files.length <= quota.files &&
      page.files.every(
        (f) =>
          exact(f, 'kind', 'name', 'text', 'run') &&
          validFile(f) &&
          ['input', 'output'].includes(f.kind) &&
          validId(f.run),
      ) &&
      new Set(page.files.map((f) => f.name.toLowerCase())).size === page.files.length,
    '请核对文件名与内容。每个工作区最多 12 个不同名的文件。',
  )
  if (page.program !== null) assertScript(page.program)
  check(
    bytes(JSON.stringify(page)) <= quota.bytes,
    '工作区当前版本已超出 128 KB，请移除或缩短材料。',
  )
}
function validateDirectory(all: Directory) {
  check(
    exact(all, 'schema', 'books') &&
      all.schema === 1 &&
      Array.isArray(all.books) &&
      all.books.length > 0 &&
      all.books.length <= quota.spaces &&
      new Set(all.books.map((b) => b.id)).size === all.books.length &&
      all.books[0].id === 'main',
  )
  for (const b of all.books) {
    check(
      exact(b, 'id', 'name', 'pages') &&
        validId(b.id) &&
        validTitle(b.name) &&
        Array.isArray(b.pages) &&
        b.pages.length > 0 &&
        b.pages.length <= quota.versions,
    )
    b.pages.forEach((p, i) => {
      check(seq(p.version) && seq(p.time) && labels.includes(p.action))
      if (i) check(p.version === b.pages[i - 1].version - 1)
    })
  }
}
export function parseArchive(raw: string | null): Archive {
  if (raw === null) return blank()
  try {
    const all: Archive = JSON.parse(raw)
    validateDirectory(all)
    for (const b of all.books) b.pages.forEach(validPage)
    return all
  } catch {
    throw Error('工作区存档无法验证，已保留原数据。请检查本机备份。')
  }
}
function replace(page: Page, file: TextFile, kind: Item['kind'], run: string) {
  check(
    exact(file, 'name', 'text') && validFile(file) && ['input', 'output'].includes(kind),
    '文件名需用英文字母、数字、短横线或下划线，正文应为有效文本且不超过 64 KB。',
  )
  const old = page.files.find((f) => f.name.toLowerCase() === file.name.toLowerCase())
  check(!old || old.name === file.name, '已有同名文件，请核对文件名大小写。')
  page.files = page.files.filter((f) => f.name !== file.name)
  page.files.unshift({ name: file.name, text: file.text, kind, run })
}
const locate = (b: Directory['books'][number], at: number) => {
  const page = b.pages.find((p) => p.version === at)
  check(page, '找不到该版本，请重新读取工作区。')
  return page
}

// Operates on a request-private archive. Commit only after the whole command
// succeeds. Previewing a historical snapshot never makes it the active head.
export function apply(all: Archive, cmd: Command, now = Date.now()): View {
  return applyDirectory(all, cmd, (_, version) => version as Page, now)
}

// A repository can supply version descriptors and materialize just one page.
// Both offline archives and indexed storage follow the same command rules.
export function applyDirectory(
  all: Directory,
  cmd: Command,
  read: (id: string, version: Version) => Page,
  now = Date.now(),
): View {
  validateDirectory(all)
  check(cmd && validId(cmd.id) && seq(now))
  let b = all.books.find((b) => b.id === cmd.id)
  if (cmd.action === 'create') {
    check(exact(cmd, 'id', 'action', 'name') && validTitle(cmd.name), '工作区名称限 1 至 36 字。')
    check(!b && !all.books.some((b) => b.name === cmd.name), '工作区名称或编号已存在。')
    check(all.books.length < quota.spaces, '最多 8 个工作区。')
    b = { id: cmd.id, name: cmd.name, pages: [empty()] }
    all.books.push(b)
  }
  check(b, '工作区不存在或已删除，请重新读取。')
  const head = b.pages[0]
  function load(version: Version) {
    const selected = read(cmd.id, version)
    validPage(selected)
    check(
      selected.version === version.version &&
        selected.time === version.time &&
        selected.action === version.action,
    )
    return selected
  }
  let page: Page
  if (cmd.action === 'open') {
    check(exact(cmd, 'action', 'id') || (exact(cmd, 'action', 'id', 'at') && seq(cmd.at!)))
    page = load(cmd.at === undefined ? head : locate(b, cmd.at))
  } else if (cmd.action === 'create') {
    page = empty()
  } else {
    check(validId(cmd.run) && cmd.version === head.version, '工作区版本已更新，请重新读取后核对。')
    const shape = (...fields: string[]) => exact(cmd, 'id', 'action', 'version', 'run', ...fields)
    page = cmd.action === 'erase' || cmd.action === 'restore' ? empty() : load(head)
    let next: Page = { ...page }
    switch (cmd.action) {
      case 'save':
        check(shape('file', 'kind'))
        replace(next, cmd.file, cmd.kind, cmd.run)
        next.action = '保存文件'
        break
      case 'summarize':
        check(
          shape('file', 'index') &&
            seq(cmd.index) &&
            typeof cmd.file?.name === 'string' &&
            cmd.file.name.endsWith('.csv'),
        )
        replace(next, cmd.file, 'input', cmd.run)
        replace(
          next,
          { name: summaryName, text: summarize(cmd.file.text, cmd.index) },
          'output',
          cmd.run,
        )
        next.action = '汇总表格'
        break
      case 'program':
        check(shape('script'))
        task(page, cmd.script)
        next.program = cmd.script
        next.action = '保存运行配置'
        break
      case 'capture':
        check(
          shape('script', 'files') &&
            Array.isArray(cmd.files) &&
            cmd.files.length > 0 &&
            cmd.files.length <= 4 &&
            new Set(cmd.files.map((f) => f?.name)).size === cmd.files.length,
        )
        task(page, cmd.script)
        for (const file of cmd.files) replace(next, file, 'output', cmd.run)
        next.program = cmd.script
        next.action = '保存运行结果'
        break
      case 'restore':
        check(shape('at') && seq(cmd.at) && cmd.at < head.version)
        next = { ...load(locate(b, cmd.at)), action: '恢复版本' }
        break
      case 'remove':
        check(shape('name') && next.files.some((x) => x.name === cmd.name))
        next.files = next.files.filter((x) => x.name !== cmd.name)
        if (next.program?.inputs.includes(cmd.name))
          next.program = {
            ...next.program,
            inputs: next.program.inputs.filter((name) => name !== cmd.name),
          }
        next.action = '移除文件'
        break
      case 'erase':
        check(shape('confirmed') && cmd.confirmed === true)
        if (b.id === 'main') {
          next = { ...empty(), action: '清空工作区' }
          b.pages = []
        } else {
          all.books = all.books.filter((x) => x !== b)
          return applyDirectory(all, { action: 'open', id: 'main' }, read, now)
        }
        break
      default:
        throw Error('不支持此工作区操作。')
    }
    next.time = now
    next.version = head.version + 1
    validPage(next)
    b.pages = [next, ...b.pages].slice(0, quota.versions)
    page = next
  }
  return {
    page,
    id: b.id,
    head: b.pages[0].version,
    versions: b.pages.map(({ version, time, action }) => ({ version, time, action })),
    spaces: all.books.map(({ id, name }) => ({ id, name })),
  }
}
