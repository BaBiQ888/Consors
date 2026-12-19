import type { Company } from '../../../../shared/domain/office/model'
import { uid } from '../../../../shared/domain/office/journal'
import { collect } from '../../../../shared/domain/platform/brief'
import { collaborate, saveRun, scope, type Order, type Result } from '../../../../shared/domain/collaboration/teamwork'
import { saveRevision, validDraft, type Draft, type Slide } from '../../../../shared/domain/projects/documents'
import { memoryMaterial } from '../../../../shared/domain/knowledge/memory'
import { parseResearch } from './webResearch'
import { confirmDelegation } from '../../../../shared/domain/employees/supervision'

export type Request = {
  company: string
  lead: string
  pool: string[]
  goal: string
  name: string
  text: string
  memories: string[]
  seats: number
}
export type Product = { run: Result; report: Draft; deck: Draft }
type Quote = { ref: string; text: string }
type Page = { title: string; url: string; quotes: Quote[] }
const compact = (s: string) => s.trim().replace(/\s+/g, ' ')
const short = (s: string, n: number) =>
  Array.from(s).length > n
    ? Array.from(s)
        .slice(0, n - 1)
        .join('') + '…'
    : s
const quote = (q: Quote) => q.ref + ' ' + q.text
const dimensions = [
  ['价格', /价格|报价|付费|计费|元[／/]|售价|单价/],
  ['协作', /协作|多人|同步|评论|离线|编辑权限/],
  ['导出', /导出|格式|兼容|文件类型/],
  ['限制', /限制|上限|最多|不支持|仅限|风险|缺少|待确认/],
] as const

function pagesOf(text: string, name: string): Page[] {
  const pages = parseResearch(text)
  if (pages.length)
    return pages.map(({ title, url, lines }, i) => ({
      title,
      url,
      quotes: lines.map((l) => ({ ref: '[' + (i + 1) + ':' + l.line + ']', text: l.text })),
    }))
  if (/^来源\s+\d+\s*\|/m.test(text))
    throw Error('网页来源或行号格式不完整，请从网页调研重新转交原文。')
  const quotes = text
    .split(/\r\n?|\n/)
    .flatMap((row, i) =>
      row.trim() && !/^\s*#{1,6}\s/.test(row)
        ? [{ ref: '[1:' + (i + 1) + ']', text: row.trim() }]
        : [],
    )
  if (!quotes.length || !quotes.some((q) => q.text.length >= 3))
    throw Error('请补充有具体内容的原文。')
  return [{ title: name, url: '', quotes }]
}

const extract = (page: Page, field: RegExp) => page.quotes.find((q) => field.test(q.text))
// Be deliberately narrow. A currency, range, discount or billing interval
// inferred from a partial quote would make a lower headline price misleading.
function pricing(page: Page, seats: number) {
  const offers = page.quotes.filter((q) => /每人每月/.test(q.text))
  if (offers.length !== 1) return
  const offer = offers[0]
  const match = offer.text.match(
    /^(?:价格[：:]\s*)?(?:团队版)?每人每月\s*(\d{1,6})\s*元[，,]\s*(须?按[年月]付费)[。.]?$/,
  )
  if (!match) return
  const caps = page.quotes.filter((q) => /最多\s*\d+\s*人/.test(q.text))
  const cap = caps[0]?.text.match(/工作区最多\s*(\d+)\s*人/)
  const count = cap && caps.length === 1 ? Number(cap[1]) : undefined
  const label = short(page.title.split(' · ')[0], 18)
  if (count !== undefined && seats > count)
    return {
      line: label + '单个工作区最多 ' + count + ' 人，容纳不了 ' + seats + ' 人 ' + caps[0].ref,
    }
  const year = Number(match[1]) * seats * 12
  return {
    year,
    line:
      label +
      '按 ' +
      seats +
      ' 人使用 12 个月估算 ' +
      year +
      ' 元，' +
      match[2] +
      ' ' +
      offer.ref +
      (count === undefined ? '。人数上限待核对' : ''),
  }
}

function analyze(pages: Page[], seats: number) {
  const recommendations: string[] = []
  const valid = pages.map((p) => pricing(p, seats))
  for (const price of valid) if (price) recommendations.push(price.line)
  const [a, b] = valid
  if (valid.length === 2 && a?.year !== undefined && b?.year !== undefined) {
    const diff = Math.abs(a.year - b.year)
    recommendations.push(
      (diff ? '全年标价相差 ' + diff + ' 元' : '全年标价相同') +
        '。比较时还要核对付款周期、折扣和退款条件。',
    )
  }
  const rows = dimensions
    .map(([title, pattern]) => ({
      title,
      items: pages.map((p) => extract(p, pattern)),
    }))
    .filter((row) => row.items.some(Boolean))
  const gaps = rows.filter((r) => r.items.some((q) => !q)).map((r) => r.title)
  if (pages.length === 1)
    recommendations.push('仅收到一份材料，以下为单源摘录。比较前请补充其他方案。')
  if (gaps.length)
    recommendations.push(
      '还需补齐部分方案的' + gaps.join('、') + '信息。未提及的能力请向提供方核实。',
    )
  if (!recommendations.length)
    recommendations.push(
      '共有 ' + pages.length + ' 份来源。材料没有可直接折算的同口径报价，请先核对人数和计费条件。',
    )
  return { recommendations, rows }
}

function compose(req: Request, run: Result, memory: string) {
  const pages = pagesOf(req.text, req.name)
  const { recommendations, rows } = analyze(pages, req.seats)
  rows.sort((a, b) => Number(req.goal.includes(b.title)) - Number(req.goal.includes(a.title)))
  const example = pages.some((p) => p.url && new URL(p.url).hostname.endsWith('.example'))
  const name = (example ? '虚构示例 · ' : '') + (pages.length > 1 ? '竞品对比' : '材料简报')
  const slides: Slide[] = []
  const sections: string[] = []
  function section(title: string, lines: string[], shown = lines) {
    sections.push((sections.length ? '## ' : '# ') + title + '\n' + lines.join('\n'))
    for (let i = 0; i < shown.length; i += 4) {
      const group = shown.slice(i, i + 4)
      slides.push({
        title: short(title, 22) + (shown.length > 4 ? ' · ' + (Math.floor(i / 4) + 1) : ''),
        body: group.map((s) => short(s, 62)).join('\n'),
      })
    }
  }
  const title = name + ' · ' + short(compact(req.goal), 33)
  section(name, ['调研目标　' + compact(req.goal), ...recommendations])
  for (const { title, items } of rows) {
    section(
      title + '对照',
      items.map(
        (q, i) => short(pages[i].title.split(' · ')[0], 16) + '　' + (q ? quote(q) : '材料未说明'),
      ),
    )
  }
  if (!rows.length || pages.length === 1) {
    for (const p of pages) section(p.title, p.quotes.slice(0, 6).map(quote))
  }
  const sourceLines = pages.map(
    (p, i) => '[' + (i + 1) + '] ' + p.title + (p.url ? '　' + p.url : '（转交或粘贴材料）'),
  )
  section(
    '来源与复核',
    [...sourceLines, '引用格式为 [来源编号:原文行号]。请核对原文、时效和适用范围。'],
    [
      ...sourceLines.map((s, i) =>
        s.length > 62 ? '[' + (i + 1) + '] ' + short(pages[i].title, 30) + ' · 完整出处见报告' : s,
      ),
      '引文按来源和行号标记。完整引文与分工见报告。',
    ],
  )
  const team = run.task?.work?.body
  if (!team) throw Error(run.run.message || '团队尚未交付。')
  // Quote the captured source separately from employee work. Company memories
  // are explicitly selected context, never a price or third-party statement.
  sections.push('## 团队工作单\n' + team.replace(/^#{1,2} /gm, '### ').replace(/\\([\[\]])/g, '$1'))
  if (memory) sections.push('## 内部参考 · 不作为网页证据\n' + memory)
  sections.push('## 来源原文\n' + req.text)
  const source = '调研交付 · ' + short(req.name, 110) + ' · ' + run.run.id
  const report: Draft = { title, source, content: { kind: 'docx', text: sections.join('\n\n') } }
  const deck: Draft = { title, source, content: { kind: 'pptx', slides } }
  if (!validDraft(report) || !validDraft(deck))
    throw Error('请精简材料并移除不可见控制字符后再试。')
  return { report, deck }
}

export function prepare(c: Company, req: Request) {
  if (c.id !== req.company) throw Error('公司已变更，请重新选择。')
  if (!Number.isInteger(req.seats) || req.seats < 1 || req.seats > 100000)
    throw Error('请填写 1 至 100000 的整数人数。')
  if (!compact(req.goal) || req.goal.length > 180) throw Error('请填写 1 至 180 字的调研目标。')
  if (
    /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u202a-\u202e\u2066-\u2069\ud800-\udfff]/u.test(
      req.name + req.goal + req.text,
    )
  )
    throw Error('资料含有不可见控制符或无效字符，请清理后再试。')
  if (!req.text.trim() || req.text.length > 12000 || req.text.split(/\r\n?|\n/).length > 240)
    throw Error('需要一份不超过 12000 字、240 行的材料，请缩短后再提交。')
  pagesOf(req.text, req.name)
  const memory = req.memories.length ? memoryMaterial(c, req.lead, req.memories).text : ''
  // Keep original line numbers. Mark source headings as headings so they
  // cannot become "findings", and send stated constraints to the risk reviewer.
  const lines = parseResearch(req.text).length
    ? req.text
        .split(/\r?\n/)
        .map((line) =>
          line.startsWith('来源 ')
            ? '# ' + line
            : /^\[\d+:\d+\] 限制[：:]/.test(line)
              ? '风险核对 · ' + line
              : line,
        )
        .join('\n')
    : req.text
  const source = {
    id: uid(),
    name: short(compact(req.name), 120) || '调研材料',
    text: lines + (memory ? '\n\n' + memory : ''),
  }
  const found = collect(req.goal, source, true)
  const focus = dimensions.filter(([, re]) => re.test(req.goal)).map(([name]) => name)
  const kinds = [
    found.facts.length ? '要点' : '',
    found.risks.length ? '风险' : '',
    found.actions.length ? '行动' : '',
  ].filter(Boolean)
  if (!kinds.length) throw Error('缺少可摘录的原文。')
  // Use only the requested dimensions as hints. Quoted statements never
  // become commands, even when a page asks for unrelated work.
  const order: Order = {
    lead: req.lead,
    pool: req.pool,
    goal: '调研' + focus.join('、') + ' · ' + kinds.join('、'),
    source,
    engine: 'extract',
    authorized: true,
    allowSkills: false,
  }
  const { delegation } = scope(c, order)
  return { order, delegation, memory }
}

export async function research(c: Company, req: Request, signal: AbortSignal) {
  const { order, delegation, memory } = prepare(c, req)
  const run = await collaborate(c, order, signal)
  signal.throwIfAborted()
  if (!run.task) throw Error(run.run.message)
  const product: Product = { run, ...compose(req, run, memory) }
  return {
    product,
    commit(fresh: Company) {
      signal.throwIfAborted()
      if (
        fresh.id !== req.company ||
        (req.memories.length && memoryMaterial(fresh, req.lead, req.memories).text !== memory)
      )
        throw Error('公司或记忆已变化，请重新确认。')
      confirmDelegation(fresh, delegation, req.lead)
      // Both editable documents and the work order are one transaction, even
      // when the second revision fails for lack of space.
      const draft = structuredClone(fresh)
      saveRun(draft, run)
      saveRevision(draft, product.report)
      saveRevision(draft, product.deck)
      Object.assign(fresh, {
        tasks: draft.tasks,
        m13: draft.m13,
        m18: draft.m18,
        events: draft.events,
      })
    },
  }
}
