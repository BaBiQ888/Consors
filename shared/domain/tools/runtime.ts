import type { Seed } from '../../contracts/handoff'

export type Language = 'python' | 'javascript'
export type TextFile = { name: string; text: string }
export type Package = { name: string; version: string }
export type Program = { code: string; packages: string[] }
export type Job = Program & { language: Language; files: TextFile[] }
export type Environment = {
  image: string
  ready: boolean
  packages: Package[]
  reason?: string
  imageId?: string
}
export type Preview = {
  token: string
  expires: number
  image: string
  imageId: string
  packages: Package[]
}
export type Outcome = {
  ok: boolean
  duration: number
  stdout: string
  stderr: string
  files: TextFile[]
}
export const languages = { python: 'Python', javascript: 'JavaScript' }
export const builtIn = (lang: Language) => (lang === 'python' ? 'consors_stats' : 'consors-stats')
export const initial = {
  name: 'orders.json',
  text: '[\n  { "team": "设计", "fee": 120 },\n  { "team": "编辑", "fee": 180 },\n  { "team": "设计", "fee": 120 }\n]',
}
export function example(language: Language): Program {
  const code =
    language === 'python'
      ? `import json
from pathlib import Path
from consors_stats import summary

orders = json.loads(Path("input/orders.json").read_text())
result = summary(row["fee"] for row in orders)
print("费用合计", result["total"], "元")
Path("output/summary.json").write_text(
    json.dumps(result, ensure_ascii=False, indent=2)
)`
      : `const fs = require("node:fs")
const { summary } = require("consors-stats")

const orders = JSON.parse(fs.readFileSync("input/orders.json", "utf8"))
const result = summary(orders.map(row => row.fee))
console.log("费用合计", result.total, "元")
fs.writeFileSync("output/summary.json", JSON.stringify(result, null, 2))`
  return { code, packages: [builtIn(language)] }
}
const validName = (s: string) =>
  /^[a-zA-Z0-9_-]{1,42}\.(txt|md|json|csv|tsv|ndjson)$/.test(s) &&
  !/^(stdout|stderr)\.txt$/i.test(s)
const valid = (s: string) =>
  !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u202a-\u202e\u2066-\u2069\ud800-\udfff\ufffd]/u.test(s)
export function firstFile(seed?: Seed) {
  return seed ? { name: validName(seed.name) ? seed.name : 'source.txt', text: seed.text } : initial
}
export function fromSeed(lang: Language, seed?: Seed): Program {
  if (!seed) return example(lang)
  // Never interpolate transferred data into source code. The virtual name
  // contains only a safe basename with one of the listed text extensions.
  const name = firstFile(seed).name
  const code =
    lang === 'python'
      ? `from pathlib import Path
text = Path("input/@file").read_text(encoding="utf8")
rows = [row for row in text.splitlines() if row.strip()]
print("非空行", len(rows))
Path("output/notes.txt").write_text("\\n".join(rows), encoding="utf8")`
      : `const fs = require("node:fs")
const text = fs.readFileSync("input/@file", "utf8")
const rows = text.split(/\\r\\n?|\\n/).filter(row => row.trim())
console.log("非空行", rows.length)
fs.writeFileSync("output/notes.txt", rows.join("\\n"))`
  return { code: code.replace('@file', name), packages: [] }
}
export const bytes = (s: string) => new TextEncoder().encode(s).length
export function issue(job: Job) {
  if (!job.code.trim() || job.code.length > 10000 || !valid(job.code))
    return '请填写 1 至 10000 字符的程序，删除无效或隐藏字符。'
  if (job.packages.length > 4) return '一次最多选择 4 个依赖。'
  if (job.files.length > 4 || job.files.some((f) => !validName(f.name)))
    return '最多 4 个文件。文件名使用英文字母、数字、短横线或下划线，扩展名可用 txt、md、json、csv、tsv、ndjson，不能使用 stdout.txt 或 stderr.txt。'
  if (new Set(job.files.map((f) => f.name.toLowerCase())).size < job.files.length)
    return '虚拟文件名不能重复。'
  if (
    job.files.some((f) => !valid(f.text)) ||
    job.files.reduce((n, f) => n + bytes(f.text), 0) > 64000
  )
    return '输入需要有效的 UTF-8 文本，合计最多 64000 字节。'
  if (bytes(JSON.stringify(job)) > 154000) return '请求内容过长，请精简程序或减少输入文件。'
  return ''
}

export function importName(filename: string, files: TextFile[]) {
  const ext = filename.split('.').pop()?.toLowerCase()
  if (!validName('input.' + ext))
    throw Error('请选择 TXT、Markdown、JSON、CSV、TSV 或 NDJSON 文本。')
  let name = validName(filename) ? filename : 'input.' + ext
  let n = 0
  while (files.some((f) => f.name.toLowerCase() === name.toLowerCase()))
    name = 'input' + ++n + '.' + ext
  return name
}

function files(out: Outcome) {
  return [
    ...out.files,
    ...(out.stdout ? [{ name: 'stdout.txt', text: out.stdout }] : []),
    ...(out.stderr ? [{ name: 'stderr.txt', text: out.stderr }] : []),
  ]
}
export function artifacts(out: Outcome) {
  if (
    !out ||
    typeof out.ok !== 'boolean' ||
    !Array.isArray(out.files) ||
    out.files.length > 4 ||
    out.files.some((f) => !f || typeof f.name !== 'string' || !validName(f.name)) ||
    new Set(out.files.map((f) => f.name.toLowerCase())).size !== out.files.length ||
    !Number.isFinite(out.duration) ||
    out.duration < 0 ||
    (!out.ok && out.files.length) ||
    typeof out.stdout !== 'string' ||
    typeof out.stderr !== 'string'
  )
    throw Error('运行结果格式不正确。')
  const list = files(out)
  if (
    list.some((f) => typeof f.text !== 'string' || !valid(f.text)) ||
    list.reduce((n, f) => n + bytes(f.text), 0) > 64000
  )
    throw Error('输出文件过大或编码无效。')
  return list
}
