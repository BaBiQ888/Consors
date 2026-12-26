import { uid } from '../../../../shared/domain/office/journal'
import { reader, allowedFor, focusTerms } from '../../../../shared/domain/knowledge/library'
import type { Company } from '../../../../shared/domain/office/model'

type Material = { name: string; text: string }
type Source = Material | { m15: string }
type Scope = { company: string; person: string }
type Vector = { space: string; values: number[] }
type Data = {
  source: Source
  version: number
  expires: number
  sparse: number[][]
  embedding?: { space: string; rows: number[][] }
}
// A revoked entry is a tombstone with no text, vector or M15 reference.
export type MemoryRecord = Scope & { id: string; data: Data | null }
export type MemoryEvidence = {
  id: string
  doc: string
  name: string
  line: number
  text: string
  sparse: number[]
  vector?: Vector
  relation?: { from: string; via: string; to: string }
}
export type MemoryHit = Omit<MemoryEvidence, 'sparse' | 'vector'> & { score: number; reason: string }
export type MemoryInput = Material & { goal: string }
const isText = (value: unknown, max: number): value is string =>
  typeof value === 'string' && !!value.trim() && value.length <= max && !/\0/.test(value)
const lines = (text: string) =>
  text
    .split(/\r\n?|\n/)
    .map((text, i) => ({ text, line: i + 1 }))
    .filter((r) => r.text.trim())
const norm = (s: string) => s.normalize('NFKC').toLowerCase().trim()

// Feature hashing, not a model. Persist only numeric features for linked documents.
function hash(s: string) {
  let n = 2166136261
  for (let i = 0; i < s.length; i++) n = Math.imul(n ^ s.charCodeAt(i), 16777619)
  return n >>> 0
}
const aliases = [
  /退款|退钱|返款|退回款项|refund/i,
  /退货|退换|退商品|return(s)?\b/i,
  /刻字|定制|客制|engraving/i,
  /费用|收费|价格|价钱|price/i,
  /发货|出库|寄出|shipping/i,
  /保修|质保|保固|warranty/i,
]
function features(text: string) {
  const ids = new Set([...focusTerms(text)].map(hash))
  aliases.forEach((re, i) => {
    if (re.test(text)) ids.add(-i - 1)
  })
  return [...ids]
}

function validVector(a: number[]) {
  return (
    Array.isArray(a) &&
    a.length >= 2 &&
    a.length <= 4096 &&
    a.every((x) => Number.isFinite(x) && Math.abs(x) <= 1e20) &&
    Math.hypot(...a) > 1e-12
  )
}
function validateEmbedding(data: Data['embedding'], length: number) {
  if (data === undefined) return
  if (
    !data ||
    !isText(data.space, 80) ||
    !Array.isArray(data.rows) ||
    data.rows.length !== length ||
    !data.rows.every((row) => validVector(row) && row.length === data.rows[0].length)
  )
    throw Error('请填写向量空间名，并为每个非空行提供一个等长非零向量（2 至 4096 维）。')
}

function build(
  source: Source,
  doc: Material,
  expires: number,
  embedding?: Data['embedding'],
): Data {
  if (!isText(doc.name, 160) || !isText(doc.text, 30000))
    throw Error('请填写资料名与原文，每份最多 30,000 字符。')
  const rows = lines(doc.text)
  if (rows.length > 2000) throw Error('请拆分资料，每份最多 2,000 个非空行。')
  validateEmbedding(embedding, rows.length)
  return {
    source,
    version: hash(doc.text),
    expires,
    sparse: rows.map((r) => features(r.text)),
    embedding,
  }
}

export function memoryAvailable(c: Company, person: string) {
  const staff = reader(c, person)
  return (c.m15?.docs ?? []).filter((d) => allowedFor(staff, d))
}
export function indexMemoryStore(
  c: Company,
  person: string,
  source: Source,
  expires = 0,
  embedding?: Data['embedding'],
): MemoryRecord {
  const docs = memoryAvailable(c, person)
  const doc = 'm15' in source ? docs.find((d) => d.id === source.m15) : source
  if (!doc) throw Error('该资料已撤回或不在员工的读取范围内。')
  if (
    !Number.isSafeInteger(expires) ||
    (expires !== 0 && (expires <= Date.now() || expires > 8640000000000000))
  )
    throw Error('有效期必须晚于当前时间。')
  return { company: c.id, person, id: uid(), data: build(source, doc, expires, embedding) }
}

// Use a deliberately small rule set. An explicit triple is useful when the
// language in an arbitrary business document has no predictable structure.
function extract(text: string) {
  const triple =
    text.match(/^\s*([^|\n]{1,50})\|([^|\n]{1,32})\|([^|\n]{1,80})$/) ??
    text.match(
      /^([^。！？；，|]{1,30}?)(不支持|不属于|不负责|属于|负责|支持|依赖|隶属|包含|位于|归属|对接|由|在)([^。！？；，|]{1,60})[。！？；]?$/,
    )
  if (!triple) return
  const [, from, via, to] = triple.map((t) => t.trim())
  if (from && via && to) return { from, via, to }
}
function evidence(id: string, doc: Material, data: Data): MemoryEvidence[] {
  const rows = lines(doc.text)
  if (data.sparse.length !== rows.length || hash(doc.text) !== data.version) return []
  return rows.map(({ line, text }, i) => ({
    id: id + '/' + line,
    doc: id,
    name: doc.name,
    line,
    text,
    sparse: data.sparse[i],
    vector: data.embedding && { space: data.embedding.space, values: data.embedding.rows[i] },
    relation: extract(text.trim()),
  }))
}

// Resolve only authorized, current originals, before either graph traversal or ranking.
export function resolveMemoryStore(c: Company, person: string, entries: MemoryRecord[], now = Date.now()) {
  const docs = memoryAvailable(c, person)
  return entries
    .filter((m) => m.company === c.id && m.person === person)
    .map(({ id, data }) => {
      if (!data) return { id, state: '已撤回', rows: [] }
      if (data.expires && data.expires <= now) return { id, state: '已过期', rows: [] }
      const source = data.source
      const doc = 'm15' in source ? docs.find((d) => d.id === source.m15) : source
      const rows = doc ? evidence(id, doc, data) : []
      return { id, state: rows.length ? ('m15' in source ? '企业知识库' : '个人') : '来源失效', rows }
    })
}

function cosine(a: number[], b: number[]) {
  return a.reduce((sum, v, i) => sum + v * b[i], 0) / (Math.hypot(...a) * Math.hypot(...b))
}
export function queryMemoryStore(rows: MemoryEvidence[], goal: string, vector?: Vector): MemoryHit[] {
  if (!isText(goal, 1200)) throw Error('请输入 1 至 1,200 字的查询。')
  if (vector) {
    if (!isText(vector.space, 80) || !validVector(vector.values))
      throw Error('请填写向量空间名和有效的查询向量。')
    if (
      !rows.some(
        (r) => r.vector?.space === vector.space && r.vector.values.length === vector.values.length,
      )
    )
      throw Error('没有与查询向量同空间、同维度的资料。')
  }
  const q = norm(goal),
    keys = new Set(features(q))
  const mentioned = (node: string) => node === q || (node.length >= 2 && q.includes(node))
  // One extra hop from a named entity, with the first line of evidence
  // recorded on each path. Avoid joins on coincidental substrings.
  const paths = new Map<string, string>()
  for (const { relation, name, line } of rows) {
    if (!relation) continue
    const { from, to } = relation
    for (const [a, b] of [
      [from, to],
      [to, from],
    ])
      if (mentioned(norm(a)) && !paths.has(norm(b)))
        paths.set(norm(b), a + ' → ' + b + '（' + name + ' 第 ' + line + ' 行）')
  }
  const hits: MemoryHit[] = []
  for (const { sparse, vector: v, ...r } of rows) {
    let score = 0,
      reason = '本地向量'
    if (vector) {
      if (v?.space === vector.space && v.values.length === vector.values.length) {
        score = cosine(vector.values, v.values)
        reason = '导入向量'
      }
    } else {
      const shared = sparse.filter((k) => keys.has(k))
      if (shared.length && (keys.size <= 5 || shared.length >= 2 || shared.some((k) => k < 0)))
        score = shared.length / Math.sqrt(keys.size * sparse.length)
    }
    const rel = r.relation
    if (rel) {
      const nodes = [norm(rel.from), norm(rel.to)]
      const direct = nodes.some(mentioned)
      const path = paths.get(nodes[0]) ?? paths.get(nodes[1])
      if (direct) {
        score = Math.max(score, 0.75)
        reason = '实体匹配'
      } else if (path) {
        score = Math.max(score, 0.32)
        reason = '经 ' + path
      }
    }
    if (score > 0) hits.push({ ...r, score: Math.min(1, score), reason })
  }
  return hits.sort((a, b) => b.score - a.score).slice(0, 12)
}

export function packMemoryHits(rows: MemoryEvidence[], hits: MemoryHit[], selected: string[]) {
  const ids = new Set(selected)
  const chosen = rows.filter(
    (r) =>
      ids.has(r.id) &&
      hits.some((hit) => hit.id === r.id && hit.text === r.text && hit.name === r.name),
  )
  if (!ids.size || chosen.length !== ids.size) throw Error('请选择有效依据，若来源有变请重新召回。')
  const text = chosen.map((r) => r.text).join('\n')
  if (text.length > 30000) throw Error('转交内容超过 30,000 字符，请减少勾选。')
  return text
}

export function previewMemoryDocument(doc: Material) {
  return evidence('preview', doc, build(doc, doc, 0))
}
export function recallFromMemoryStore({ name, text, goal }: MemoryInput) {
  const rows = previewMemoryDocument({ name, text })
  const hits = queryMemoryStore(rows, goal)
  return {
    name,
    text: hits.length
      ? packMemoryHits(
          rows,
          hits,
          hits.map((h) => h.id),
        )
      : '',
    goal,
    hits,
  }
}

export const memoryStoreKey = (c: Company, person: string) =>
  'consors:m54:v1:' + encodeURIComponent(c.id) + ':' + encodeURIComponent(person)
type Store = Pick<Storage, 'getItem' | 'setItem'>
function validate(entries: MemoryRecord[], c: Company, person: string) {
  if (
    !Array.isArray(entries) ||
    entries.length > 60 ||
    new Set(entries.map((m) => m.id)).size !== entries.length
  )
    throw Error()
  for (const m of entries) {
    if (m.company !== c.id || m.person !== person || !isText(m.id, 64)) throw Error()
    const d = m.data
    if (d === null) continue
    if (
      !Number.isSafeInteger(d.expires) ||
      d.expires < 0 ||
      d.expires > 8640000000000000 ||
      !Number.isInteger(d.version) ||
      !Array.isArray(d.sparse) ||
      !d.sparse.length ||
      d.sparse.length > 2000 ||
      !d.sparse.every((row) => Array.isArray(row) && row.every(Number.isInteger))
    )
      throw Error()
    if (
      'm15' in d.source
        ? !isText(d.source.m15, 64)
        : !isText(d.source.name, 160) ||
          !isText(d.source.text, 30000) ||
          hash(d.source.text) !== d.version
    )
      throw Error()
    validateEmbedding(d.embedding, d.sparse.length)
  }
}
export function readMemoryStore(c: Company, person: string, storage: Store = localStorage): MemoryRecord[] {
  reader(c, person)
  try {
    const raw = storage.getItem(memoryStoreKey(c, person))
    if (raw === null) return []
    const data = JSON.parse(raw)
    validate(data, c, person)
    return data
  } catch {
    throw Error('本地记忆无法读取，已停止写入，请检查浏览器存储。')
  }
}
export function writeMemoryStore(
  c: Company,
  person: string,
  previous: MemoryRecord[],
  next: MemoryRecord[],
  storage: Store = localStorage,
) {
  const current = readMemoryStore(c, person, storage)
  if (JSON.stringify(current) !== JSON.stringify(previous))
    throw Error('记忆已在其他页面更新，请刷新。')
  const raw = JSON.stringify(next)
  if (next.length > 60 || raw.length > 1600000) throw Error('记忆库已满，请删除旧资料或减少向量。')
  try {
    validate(next, c, person)
    storage.setItem(memoryStoreKey(c, person), raw)
  } catch {
    throw Error('记忆未保存，请检查数据和浏览器剩余空间。')
  }
}
