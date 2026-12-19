import { validateSource, type Material } from '../platform/work'
import type { Company } from '../office/model'
import { currentVersion } from '../projects/review'

export type Document = Pick<Material, 'name' | 'text'>
export const maxFiles = 4
export const auditPrompt = '谁负责初稿和封面？分别什么时候交？'
export function library(c: Company) {
  const files: Document[] = []
  for (const p of c.projects || []) {
    const v = currentVersion(p)
    if (v) files.push({ name: p.title + ' · 正文 V' + v.number + '.md', text: v.body })
    files.push({ name: p.title + ' · 立项摘录.md', text: p.brief })
  }
  for (const t of c.tasks)
    if (t.work?.body)
      files.push({
        name: t.title + (t.work.plan ? ' · 团队简报.md' : ' · 私聊稿.md'),
        text: t.work.body,
      })
  return files
}

// Only the selected text snapshots travel with the grant. No internal ids,
// paths, or other workspace entries are visible to the tools or provider.
export function pack(files: Document[], id: string): Material {
  if (!files.length || files.length > maxFiles) throw Error('请提供 1 到 4 份资料')
  const text = JSON.stringify(
    files.map(({ name, text }) => {
      if (typeof name !== 'string' || !name.trim() || name.length > 150 || typeof text !== 'string')
        throw Error('请检查文件名与内容')
      validateSource({ id, name, text })
      return { name, text }
    }),
  )
  const source = { id, text, name: files.length === 1 ? files[0].name : files.length + ' 份核查资料' }
  if (text.length > 30000) throw Error('含文件名和分隔符最多 30,000 字符，请减少资料')
  return source
}
export function unpack(source: Material): Document[] {
  let files: Document[]
  try {
    files = JSON.parse(source.text)
  } catch {
    throw Error('核查资料格式无效')
  }
  if (!Array.isArray(files) || files.some((f) => !f) || pack(files, source.id).text !== source.text)
    throw Error('核查资料格式无效')
  return files
}

const reasons = {
  missing: '没有找到能直接回答问题的原文。请补充包含相关事实的资料，或把问题改得更具体。',
  conflict: '几份材料的说法不一致。请补充最终确认的版本，或注明以哪份为准。',
  incomplete: '现有材料只回答了部分问题。请补充缺少的时间、负责人或原始记录。',
}
export const auditTools = [
  {
    name: 'cite_lines',
    description:
      '选择能回答问题的原文行。格式为文件序号:行号，均从 1 起算，空行也计入行号。每项形如 1:3。最多 8 行。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['lines'],
      properties: {
        lines: {
          type: 'array',
          minItems: 1,
          maxItems: 8,
          items: { type: 'string', pattern: '^[1-4]:[1-9][0-9]{0,4}$' },
        },
      },
    },
  },
  {
    name: 'request_material',
    description: '若无直接依据、内容冲突或信息不全，请求 CEO 补充资料。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['reason'],
      properties: { reason: { type: 'string', enum: Object.keys(reasons) } },
    },
  },
] as const
type Choice =
  | { name: 'cite_lines'; arguments: { lines: string[] } }
  | { name: 'request_material'; arguments: { reason: keyof typeof reasons } }
const ref = /^[1-4]:[1-9][0-9]{0,4}$/
export function choice(input: unknown): Choice {
  const bad = Error('核查工具或参数无效，本次未生成文件。')
  if (!input || typeof input !== 'object' || Object.keys(input).length !== 2) throw bad
  const action = input as Choice
  if (
    !action.arguments ||
    typeof action.arguments !== 'object' ||
    Object.keys(action.arguments).length !== 1
  )
    throw bad
  if (
    action.name === 'request_material' &&
    typeof action.arguments.reason === 'string' &&
    Object.hasOwn(reasons, action.arguments.reason)
  )
    return action
  if (action.name === 'cite_lines') {
    const a = action.arguments.lines
    if (
      Array.isArray(a) &&
      a.length > 0 &&
      a.length <= 8 &&
      a.every((v) => typeof v === 'string' && ref.test(v)) &&
      new Set(a).size === a.length
    )
      return action
  }
  throw bad
}
const lines = (f: Document) => f.text.split(/\r\n?|\n/)
const ignorable = (s: string) => !s.trim() || /^\s*(?:#|\x60\x60\x60|> 本地|[-*] .+（\d+ 字符）)/.test(s)
function terms(s: string) {
  const keys = new Set<string>()
  for (const w of s.toLowerCase().match(/[a-z0-9][a-z0-9._-]*|[\u3400-\u9fff]+/g) || []) {
    if (!/^[\u3400-\u9fff]/.test(w)) keys.add(w)
    else {
      for (let i = 0; i < w.length - 1; i++) keys.add(w.slice(i, i + 2))
    }
  }
  return keys
}
// Deterministic retrieval uses keyword overlap only. Removing generic verbs
// prevents a line containing just "负责" from answering an unrelated question.
export function selectLocal(files: Document[], prompt: string): Choice {
  const focus = terms(
    prompt.replace(
      /请问|请帮我|帮我|核对|查找|核查|关于|资料|文档|谁来|负责人|负责|什么时候|为什么|什么|时候|怎么|哪些|是否|如何|分别|多少|哪里|提交|交给|安排|何时|哪个|时间是/g,
      ' ',
    ),
  )
  const hits: { key: string; score: number; text: string; file: number }[] = []
  files.forEach((file, i) =>
    lines(file).forEach((line, j) => {
      if (ignorable(line)) return
      const words = terms(line.replace(/〔第 \d+ 行〕/g, ''))
      let n = 0
      for (const w of words) if (focus.has(w)) n++
      if (n >= Math.max(1, Math.min(3, Math.ceil(focus.size * 0.2))))
        hits.push({
          key: i + 1 + ':' + (j + 1),
          score: n / Math.sqrt(8 + words.size),
          text: line.trim(),
          file: i,
        })
    }),
  )
  const ranked = hits.sort((a, b) => b.score - a.score)
  const best = new Map<number, (typeof ranked)[number]>()
  for (const hit of ranked) if (!best.has(hit.file)) best.set(hit.file, hit)
  const picked = new Map<string, string>()
  for (const hit of [...best.values(), ...ranked]) {
    // Preserve independent sources even when they quote the same sentence.
    const origin = hit.file + ':' + hit.text
    if (!picked.has(origin)) picked.set(origin, hit.key)
    if (picked.size === 8) break
  }
  return picked.size
    ? { name: 'cite_lines', arguments: { lines: [...picked.values()] } }
    : { name: 'request_material', arguments: { reason: 'missing' } }
}

function safe(s: string) {
  return s.replace(/[\r\n]/g, ' ').replace(/([\\`*_[\]<>])/g, '\\$1')
}
export function report(files: Document[], prompt: string, action: Choice) {
  if (action.name === 'request_material') return { need: true, body: reasons[action.arguments.reason] }
  const citations = action.arguments.lines.map((raw) => {
    const [i, n] = raw.split(':').map(Number)
    const file = files[i - 1]
    const text = file && lines(file)[n - 1]
    if (!text || ignorable(text)) throw Error('引用的文件或行号无效，已拒绝生成核查结果。')
    return { file: i, name: file.name, line: n, text: text.trim() }
  })
  const quotes = citations.map(
    (c) => '### 资料 ' + c.file + ' · ' + safe(c.name) + ' · 第 ' + c.line + ' 行\n\n> ' + safe(c.text),
  )
  return {
    need: false,
    citations,
    body:
      [
        '# 资料核查',
        safe(prompt),
        ...quotes,
        '共核查 ' + files.length + ' 份资料，以上是原文摘引。请对照上下文判断是否足以回答问题。',
      ].join('\n\n') + '\n',
  }
}

// Number the lines before sending. The provider can select an existing key
// without guessing line numbers or providing the quoted text itself.
export function numberedSource(text: string) {
  return unpack({ id: 'scope', name: '核查资料', text }).map((file, i) => ({
    name: file.name,
    lines: lines(file).flatMap((s, n) => (s.trim() ? [[i + 1 + ':' + (n + 1), s]] : [])),
  }))
}
