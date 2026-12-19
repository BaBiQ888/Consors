import type { Company } from '../../../../shared/domain/office/model'
import { profileOf, validateAccess } from '../../../../shared/domain/employees/agent'
import {
  allowedFor,
  chunks,
  evidence,
  focusTerms,
  formatEvidence,
  lexical,
  reader,
  tokens,
  type Entry,
  type Excerpt,
  type Search,
} from '../../../../shared/domain/knowledge/library'

// Offline concept dimensions. These names are exposed in the result inspector.
// Phrases augment, but never replace, the original literal text and its offsets.
const dictionary: string[][] = [
  ['退款', '退钱', '退费', '退回款项', '返还货款', '退还费用', 'refund', 'reimbursement'],
  ['退货', '退换货', '商品退回', '退回商品', 'return goods'],
  ['发货', '出库', '寄出', '发出货物', '配送', '快递', '寄送', '物流', 'shipping', 'delivery'],
  [
    '费用',
    '开支',
    '花费',
    '成本',
    '资费',
    '计价',
    '收费',
    '价格',
    '报价',
    '定价',
    '多少钱',
    'price',
    'cost',
    'pricing',
  ],
  ['折扣', '优惠', '打折', '满减', '减免', 'discount'],
  ['客户', '客人', '顾客', '买家', '消费者', 'customer', 'client'],
  ['审批', '批准', '同意', '核准', '审核', '审查', '复核', '签字', 'approval', 'review'],
  ['授权', '许可', '允许', '权限', '准许', 'permission', 'consent'],
  ['公开', '发布', '上线', '刊登', '对外披露', '发表', 'publish', 'release'],
  ['故障', '异常', '报错', '宕机', '出错', '不可用', '中断', 'outage', 'failure', 'error'],
  ['回滚', '回退', '恢复旧版', '恢复上一版', '撤回版本', 'rollback', 'revert'],
  ['期限', '截止', '到期', '最晚', '交期', '最后期限', 'deadline', 'due date'],
  ['取消', '终止', '撤销', '关闭订阅', '退订', 'cancel', 'unsubscribe'],
  ['合同', '协议', '合约', '契约', 'agreement', 'contract'],
  ['差旅', '出差', '商务旅行', 'business trip'],
  ['报销', '费用报支', '核销费用', '报账', 'expense claim'],
  ['发票', '开票', '票据', 'invoice'],
  ['假期', '休假', '请假', '年假', '调休', 'vacation', 'leave'],
  ['入职', '新人报到', '新员工', '新同事', 'onboarding'],
  ['薪资', '薪水', '工资', '薪酬', 'salary', 'payroll'],
  ['会议', '开会', '例会', '讨论会', 'meeting'],
  ['备份', '副本', '存档', '归档', 'backup', 'archive'],
  ['保密', '隐私', '敏感信息', '机密', 'privacy', 'confidential'],
  ['账号', '账户', '登录名', '用户名', 'account'],
  ['密码', '口令', '密钥', 'password', 'credential'],
  ['引语', '引述', '引用', '原话', 'quote'],
  ['维护', '保修', '维修', '售后', '修理', 'warranty'],
  ['库存', '存货', '余量', '备货', 'inventory', 'stock'],
  ['培训', '训练', '学习课程', '训练营', 'training'],
  ['负责人', '对接人', '联系人', '经办人', '联络人', 'contact', 'owner'],
]
const concepts = dictionary.map(([label, ...rest]) => ({
  label,
  pattern: new RegExp(
    [label, ...rest].map((t) => (/^[a-z]/.test(t) ? '\\b' + t + '\\b' : t)).join('|'),
    'i',
  ),
}))

type Sparse = Map<string, number>
function features(text: string, terms?: string[]) {
  const vector: Sparse = new Map()
  const normalized = text.normalize('NFKC').toLowerCase()
  for (const group of concepts)
    if (group.pattern.test(normalized)) vector.set('概念/' + group.label, 3)
  const words = terms ?? tokens(normalized)
  for (const t of words) {
    if (t.length === 1 && /^[\u3400-\u9fff]$/.test(t) && words.length > 1) continue
    const key = '词/' + t
    vector.set(key, 1)
  }
  const norm = Math.sqrt([...vector.values()].reduce((sum, w) => sum + w * w, 0))
  for (const [k, w] of vector) vector.set(k, w / norm)
  return vector
}
function cosine(q: Sparse, v: Sparse) {
  const common: string[] = []
  let dot = 0
  for (const [term, weight] of q) {
    const value = v.get(term)
    if (!value) continue
    if (term.startsWith('概念/')) common.push(term.slice(3))
    dot += weight * value
  }
  return { score: Math.min(1, dot), common }
}
export const demoQuestion = '怎么退钱'
export function demoCorpus(c: Company): Company {
  const doc = (id: string, name: string, text: string): Entry => ({
    id,
    name,
    text,
    added: 1,
    origin: '示例资料',
    disabled: false,
    audience: { kind: 'company' },
  })
  return {
    ...c,
    m15: {
      docs: [
        doc(
          'sample38sales',
          '售后政策（虚构）.md',
          '商品签收后七天内可申请退货。\n退款将在审核通过后 3 个工作日内原路退回。\n维修服务须提供购买凭证。',
        ),
        doc(
          'sample38ship',
          '物流说明（虚构）.md',
          '仓库每周一至周五出库，节假日另行通知。\n包裹寄出后可在订单页面查看运单号。',
        ),
      ],
    },
  }
}

export type Ranked = Excerpt & {
  score: number
  bm25: number
  semantic: number
  concepts: string[]
  embedding?: number
  companyOnly: boolean
}
export type Hybrid = Omit<Search, 'hits'> & {
  hits: Ranked[]
  chunks: number
  docs: number
  lexical: number
  semantic: number
  scored: number
}
export type Batch = {
  person: string
  company: string
  question: string
  candidates: Excerpt[]
  input: string[]
  total: number
}
type Scoped = { company: string; person: string }
const bindings = new WeakMap<Scoped, string>()

function allowed(c: Company, person: string) {
  const employee = reader(c, person)
  return { employee, docs: (c.m15?.docs ?? []).filter((d) => allowedFor(employee, d)) }
}
// This revision is never logged or persisted. The WeakMap keeps it out of any
// transferable evidence. An inaccessible document never affects the revision.
function signature(c: Company, person: string) {
  const { employee, docs } = allowed(c, person)
  return JSON.stringify([c.id, employee.id, employee.dept, profileOf(employee).model, docs])
}
export function current(c: Company, result: Scoped) {
  try {
    return result.company === c.id && bindings.get(result) === signature(c, result.person)
  } catch {
    return false
  }
}
function check(c: Company, result: Scoped) {
  if (!current(c, result)) throw Error('资料或授权已变动，请重新检索。')
}
const code = (hit: Excerpt) => hit.doc + '/' + hit.line + '/' + hit.column
const overlap = (a: Excerpt, b: Excerpt) =>
  a.doc === b.doc && a.line === b.line && Math.abs(a.column - b.column) < 360
const isDuplicate = (a: Excerpt, b: Excerpt) => overlap(a, b) || a.text.trim() === b.text.trim()
type Row = {
  hit: Excerpt
  companyOnly: boolean
  bm25: number
  semantic: number
  concepts: string[]
  embedding?: number
}
function rank(rows: Row[], q: string, limit: number): Ranked[] {
  // Reciprocal-rank fusion puts heterogeneous scores on a common scale.
  // Re-rank for literal phrases, independent signals and direct concept hits.
  const total = new Map<Row, number>()
  const withModel = rows.some((r) => r.embedding !== undefined)
  for (const key of ['bm25', 'semantic', 'embedding'] as const) {
    const order = rows
      .filter((r) => (r[key] ?? 0) > (key === 'embedding' ? 0.2 : 0))
      .sort((a, b) => b[key]! - a[key]!)
    order.forEach((row, n) => total.set(row, (total.get(row) ?? 0) + 1 / (21 + n)))
  }
  const literal = q.trim().normalize('NFKC').toLowerCase()
  const ranked = [...total]
    .map(([row, rrf]) => {
      const exact =
        literal.length >= 2 && row.hit.text.normalize('NFKC').toLowerCase().includes(literal)
      const score =
        ((rrf * 21) / (withModel ? 3 : 2)) * 0.5 +
        0.15 * row.semantic +
        (exact ? 0.15 : 0) +
        (row.concepts.length ? 0.05 : 0) +
        (row.embedding && row.embedding > 0.2 ? 0.15 * row.embedding : 0)
      const { hit, ...extra } = row
      return { ...hit, ...extra, score }
    })
    .sort((a, b) => b.score - a.score)
  const result: Ranked[] = []
  for (const row of ranked) {
    if (result.some((r) => isDuplicate(row, r))) continue
    result.push(row)
    if (result.length === limit) break
  }
  return result
}
function scan(c: Company, person: string, question: string) {
  const stats = lexical(c, person, question)
  const keyword = new Map(stats.map((s) => [code(s.hit), s.score]))
  const { docs } = allowed(c, person)
  const terms = [...focusTerms(question)]
  const query = features(question, terms)
  const candidates: Row[] = []
  let count = 0,
    semantic = 0
  for (const doc of docs)
    for (const hit of chunks(doc)) {
      count++
      const similarity = cosine(query, features(hit.text))
      if (similarity.score > 0) semantic++
      const bm25 = keyword.get(code(hit)) ?? 0
      if (!bm25 && !similarity.score) continue
      candidates.push({
        hit,
        bm25,
        concepts: similarity.common,
        semantic: similarity.score,
        companyOnly: doc.audience.kind === 'company',
      })
    }
  return { docs: docs.length, count, candidates, lexical: stats.length, semantic }
}

export function hybrid(
  c: Company,
  person: string,
  question: string,
  batch?: Batch,
  scores?: number[],
): Hybrid {
  question = question.trim()
  const { docs, count, candidates, lexical, semantic } = scan(c, person, question)
  if (batch || scores) {
    if (
      !batch ||
      !scores ||
      batch.person !== person ||
      batch.question !== question ||
      !Array.isArray(scores) ||
      scores.length !== batch.candidates.length ||
      !scores.every((n) => Number.isFinite(n) && n >= -1 && n <= 1)
    )
      throw Error('向量结果与本轮不一致，请重新检索。')
    check(c, batch)
    const fresh = prepareBatch(c, person, question)
    if (JSON.stringify(batch) !== JSON.stringify(fresh)) throw Error('向量预览已过期，请重新核对。')
    const index = new Map(candidates.map((r) => [code(r.hit), r]))
    batch.candidates.forEach((hit, i) => {
      const row = index.get(code(hit))
      if (row) row.embedding = scores[i]
      else
        candidates.push({
          hit,
          bm25: 0,
          semantic: 0,
          concepts: [],
          companyOnly: true,
          embedding: scores[i],
        })
    })
  }
  const result: Hybrid = {
    company: c.id,
    person,
    question,
    hits: rank(candidates, question, 6),
    docs,
    chunks: count,
    lexical,
    semantic,
    scored: scores?.length ?? 0,
  }
  bindings.set(result, signature(c, person))
  return result
}

function masked(text: string) {
  return text
    .replace(/(?:https?:\/\/|www\.)\S+/gi, '[网址]')
    .replace(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi, '[邮箱]')
    .replace(/(?:\+?86[- ]?)?1[3-9]\d{9}|\d{13,}/g, '[号码]')
    .replace(
      /(?:Bearer\s+|sk-|ghp_|github_pat_|(?:api[_-]?key|token|secret|密码|口令|密钥)\s*[=:：]\s*)\S+/gi,
      '[凭据]',
    )
    .replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g, ' ')
}
export function prepareBatch(c: Company, person: string, question: string): Batch {
  const { employee, docs } = allowed(c, person)
  validateAccess(profileOf(employee), 'audit', 'model')
  const eligible = docs.filter((d) => d.audience.kind === 'company')
  if (!eligible.length) throw Error('本机向量模型只处理已授权给全公司的知识。')
  const { candidates: pool } = scan({ ...c, m15: { docs: eligible } }, person, question)
  const selected: Excerpt[] = rank(pool, question, 24).map(({ doc, name, line, column, text }) => ({
    doc,
    name,
    line,
    column,
    text,
  }))
  let total = 0
  for (const doc of eligible)
    for (const hit of chunks(doc)) {
      total++
      if (selected.length < 24 && !selected.some((s) => isDuplicate(s, hit))) selected.push(hit)
    }
  if (!selected.length) throw Error('资料中没有可用正文。')
  const batch = {
    company: c.id,
    person,
    question: question.trim(),
    total,
    candidates: selected,
    input: [masked(question.trim()), ...selected.map((h) => masked(h.text))],
  }
  bindings.set(batch, signature(c, person))
  return batch
}

export function handoff(c: Company, result: Hybrid, indexes: number[]) {
  check(c, result)
  const selected = evidence(c, result, indexes)
  if (selected.some((h) => c.m15?.docs.find((d) => d.id === h.doc)?.audience.kind !== 'company'))
    throw Error('仅全公司范围的摘录可转交。')
  return { name: '知识摘录.md', text: formatEvidence(selected) }
}
