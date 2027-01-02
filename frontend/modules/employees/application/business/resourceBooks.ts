import {
  answerFrom, evidence, formatEvidence, remember, retrieve, reviseAccess, updateText, type Audience,
  type Excerpt,
} from '../../../../../shared/domain/knowledge/library'
import { library as sources } from '../../../../../shared/domain/knowledge/audit'
import type { Company } from '../../../../../shared/domain/office/model'
import { handoff, hybrid, prepareBatch, current } from '../../../knowledge/application/retrieval'
import { embeddingsRequest } from '../../../../infrastructure/transport/connectors'
import { byName } from '../companyTools'
import { currentModel, gateway } from '../pi'
import { type BusinessContext, type BusinessModule, action, change } from './contracts'
import { copy, live, material, page, selection, show, sourceHint, type Fields } from './resourceSupport'

function scope(c: Company, a: Fields): Audience {
  if (a.scope === 'company' && !a.reader) return { kind: 'company' }
  if (a.scope === 'department' && c.depts.includes(a.reader)) return { kind: 'department', dept: a.reader }
  if (a.scope === 'employee' && a.reader) return { kind: 'employee', id: byName(c, a.reader).id }
  throw Error('请明确全公司、指定部门或在岗员工的资料权限。')
}
function audience(c: Company, a: Audience) {
  if (a.kind === 'company') return '全公司'
  if (a.kind === 'department') return '部门 · ' + a.dept
  return '个人 · ' + (c.staff.find(s => s.id === a.id)?.name ?? '已离岗')
}
function doc(c: Company, id: string) {
  const row = c.m15?.docs.find(s => s.id === id)
  if (!row) throw Error('找不到本机知识编号。')
  return row
}
const audienceHint = 'scope 为 company 全公司，department 或 employee 需 reader 部门名或员工名。'
const positions = (hits: Excerpt[]) => hits.map(({ doc, name, line, column }, i) => ({ rank: i+1, doc, name, line, column }))

type Answer = { at: number; selection: string; text: string }
const answers = new WeakMap<object, Answer>()
function signature(c: Company, owner: string, query: string, hits: Excerpt[]) {
  return JSON.stringify([c.id, owner, query, hits])
}
function answerBody(ctx: BusinessContext, selection: string) {
  const row = answers.get(ctx.ports.session ?? ctx.ports.storage)
  const now = Date.now()
  if (!row || row.selection !== selection || row.at > now || now - row.at >= 600000)
    throw Error('没有本次对话十分钟内同一员工、问题与引用的答复。')
  return row.text
}

export const library: BusinessModule = {
  id: 15, name: '企业知识库', related: [34],
  scope: '本机知识。员工长期记忆另有独立台账和检索，不能在知识库查找或停用。收录用户提供的原文用 add（title、body、scope，指定个人要填 reader），查看可收录的任务稿件用 sources，无参数，返回稿名和序号 rank。按稿件序号收录快照用 collect，填 rank、title、scope。list 只列已经入库的知识。查标题、编号、读者和停用版本用 list，可按 keyword 筛选。按员工查原文位置用 search，需 owner 和 query。授权用 grant，必填从 list 获取的 id 和授权范围 scope（company、department 或 employee）。修订用 revise，只提交原 id 和新版 body，自动沿用读者。永久移除已停用旧版用 retire，填旧 id 和 mode=forget。问答用 answer，已有答复整理成文档用 excerpts，复用 owner、query、ranks，另填 title 和 answer=yes',
  actions: {
    list: action('查浏览器本机知识目录与授权，keyword 按标题筛选。服务端知识使用 knowledge_list。', 'keyword? offset?', ({ c }, a) =>
      page((c.m15?.docs ?? []).filter(r => !a.keyword || r.name.includes(a.keyword))
        .map(r => ({ id: r.id, name: r.name, disabled: r.disabled, scope: audience(c, r.audience) })), a.offset)),
    sources: action('列出可收录的项目正文、立项摘录与任务稿件的序号。','offset?', ({ c }, a) =>
      page(sources(c).map(({ name }, i) => ({ rank: i+1, name })), a.offset)),
    collect: action('按 sources 序号将当前项目或任务稿件收录为知识快照。' + audienceHint, 'rank title scope reader?', (ctx, a) => {
      const source = sources(ctx.c)[Number(a.rank)-1]
      if (!/^[1-9]\d*$/.test(a.rank) || !source) throw Error('请核对当前项目或任务稿件的序号。')
      const permit = scope(ctx.c, a)
      const id = remember(ctx.c, { name: a.title, text: source.text, audience: permit, origin: '文件中心' })
      return change(ctx.draft, '收录本机知识 · ' + a.title,
        [source.name, audience(ctx.c, permit), source.text, '独立资料快照，原稿删除后仍保留。'], { id, staged: true }, 'local')
    }),
    add: action('本机收录。' + sourceHint + audienceHint, 'title scope reader? body? file?', async (ctx, a) => {
      const { c, draft } = ctx
      const text = await material(ctx, a)
      const permit = scope(c, a)
      const id = remember(c, { name: a.title, text, audience: permit,
        origin: a.file === 'attachment' ? '本机文件' : a.file ? '文件中心' : '手写笔记' })
      return change(draft, '收录本机知识 · ' + a.title, [audience(c, permit), text], { id, staged: true }, 'local')
    }),
    revise: action('替换原文，停用旧版，沿用授权。' + sourceHint, 'id body? file?', async (ctx, a) => {
      const old = doc(ctx.c, a.id)
      const text = await material(ctx, a)
      const id = updateText(ctx.c, old, text)
      // The old version is kept as a disabled entry and keeps its readers.
      return change(ctx.draft, '修订本机知识 · ' + old.name, [old.id, audience(ctx.c, old.audience), text], { id, staged: true }, 'local')
    }),
    grant: action('变更授权并启用。' + audienceHint, 'id scope reader?', ({ c, draft }, a) => {
      const row = doc(c, a.id)
      const permit = scope(c, a)
      reviseAccess(c, row.id, permit)
      // Changing who may read existing knowledge is a permission change.
      return change(draft, '授权本机知识 · ' + row.name, [row.id, audience(c, permit), row.text], undefined, 'authority')
    }),
    retire: action('mode 为 disable 撤权或 forget 永久移除已停用资料。','id mode', ({ c, draft }, a) => {
      if (a.mode !== 'disable' && a.mode !== 'forget') throw Error('请指定撤权或永久移除。')
      const row = doc(c, a.id)
      reviseAccess(c, row.id, a.mode)
      return change(draft, (a.mode === 'disable' ? '停用' : '永久移除') + '本机知识 · ' + row.name, [row.id], undefined,
        a.mode === 'disable' ? 'local' : 'delete')
    }),
    search: action('按员工名 owner 和原文关键词 query 查本机知识，返回命中位置和序号。标题及读者权限用 list。', 'owner query', ({ c }, a) =>
      ({ observation: positions(retrieve(c, byName(c, a.owner).id, a.query).hits) })),
    excerpts: action('核对引用，ranks 从1起，逗号分隔。提供 title 可转交全公司摘录为独立文档。连同问答存档须填 answer=yes，复用作答时相同的员工、原查询词和引用序号。','owner query ranks title? answer?', (ctx, a) => {
      if (a.answer && (!a.title || a.answer !== 'yes')) throw Error('收录答复需提供文档标题和 answer=yes。')
      const owner = byName(ctx.c, a.owner).id
      const r = retrieve(ctx.c, owner, a.query)
      const hits = evidence(ctx.c, r, selection(a.ranks, r.hits.length))
      const text = formatEvidence(hits)
      if (!a.title) return show('核对本机摘引 · ' + a.owner, text)
      if (hits.some(h => doc(ctx.c, h.doc).audience.kind !== 'company')) throw Error('仅全公司范围的摘录可转交。')
      const answer = a.answer ? answerBody(ctx, signature(ctx.c, owner, a.query, hits)) : ''
      return copy(ctx, a.title, [a.query, answer, text].filter(Boolean).join('\n\n'), '知识摘引')
    }),
    answer: action('授权员工模型依据本机知识作答，ranks 命中序号从1起，逗号分隔。确认发送内容和费用。','owner query ranks', (ctx, a) => {
      const person = byName(ctx.c, a.owner)
      const route = gateway(person, 'draft_markdown')
      if (!route) throw Error('该员工尚未配置可用的写稿模型。')
      const r = retrieve(ctx.c, person.id, a.query)
      const indexes = selection(a.ranks, r.hits.length)
      const text = formatEvidence(evidence(ctx.c, r, indexes))
      return { observation: { staged: true }, preview: [a.owner + ' · 一次计费问答 · ' + route.model + ' · ' + route.destination, person.role, route.system || '默认系统指令', a.query, text],
        effect: 'spend', spend: { route: route.model, turns: 1 },
        execute: async signal => {
          const fresh = live(ctx, signal)
          if (!currentModel(route)) throw Error('模型连接已变化。')
          const answer = await answerFrom(fresh, r, indexes, true, signal, ctx.ports.decide)
          const hits = evidence(live(ctx, signal), r, indexes)
          if (hits.every(h => doc(fresh, h.doc).audience.kind === 'company')) {
            const selection = signature(fresh, person.id, a.query, hits)
            answers.set(ctx.ports.session ?? ctx.ports.storage, { at: Date.now(), selection, text: answer })
          }
          return answer + '\n\n' + text
        } }
    }),
  },
}

const vectors = new WeakMap<object, { at: number; result: ReturnType<typeof hybrid> }>()
function ranking(ctx: BusinessContext, a: Fields) {
  const person = byName(ctx.c, a.owner).id
  if (!a.embedded) return hybrid(ctx.c, person, a.query)
  const last = vectors.get(ctx.ports.session ?? ctx.ports.storage)
  const now = Date.now()
  if (a.embedded !== 'yes' || !last || last.at > now || now - last.at >= 600000 ||
    last.result.person !== person || last.result.question !== a.query.trim() || !current(ctx.c, last.result))
    throw Error('请先为同一员工和问题核准本机向量排序，十分钟有效。')
  return last.result
}

export function hybridExcerpt(ctx: BusinessContext, a: Fields) {
  const r = ranking(ctx, a)
  return handoff(ctx.c, r, selection(a.ranks, r.hits.length))
}

export const retrieval: BusinessModule = {
  id: 38, name: '混合检索',
  scope: '本机向量服务首次排序用 embed，传员工姓名 owner 和问题原词 query。search 用相同字段查询命中。转为独立文档用 extract，另传从 1 起的 ranks 和新文档标题 title。复用刚才的向量排序时，search 和 extract 都要加 embedded=yes 并沿用原员工和问题，十分钟有效。',
  actions: {
    search: action('按员工权限融合关键词、语义和原文位置。提供 embedded=yes 复用最近核准的向量排序。','owner query embedded?', (ctx, a) =>
      ({ observation: positions(ranking(ctx, a).hits) })),
    extract: action('选取混合检索命中项，ranks 从1起用逗号分隔。不填 title 时仅本人回看，填入则将全公司可见的命中转为独立文档。embedded=yes 复用向量排序。','owner query ranks title? embedded?', (ctx, a) => {
      const r = ranking(ctx, a)
      const indexes = selection(a.ranks, r.hits.length)
      if (!a.title) return show('混合检索 · ' + a.owner, formatEvidence(evidence(ctx.c, r, indexes)))
      return copy(ctx, a.title, handoff(ctx.c, r, indexes).text, '知识摘录')
    }),
    embed: action('使用已配置的本机向量服务排序。仅发送预览脱敏后的全公司资料和问题。','owner query', async (ctx, a) => {
      const person = byName(ctx.c, a.owner).id
      const batch = prepareBatch(ctx.c, person, a.query)
      const meta = await embeddingsRequest({ action: 'preview', input: batch.input }, AbortSignal.any([ctx.signal, AbortSignal.timeout(10000)]))
      if (!meta?.nonce || !meta.endpoint || !meta.model || !Number.isSafeInteger(meta.expires))
        throw Error('未收到可核对的向量服务预览。')
      // The embedding service is restricted to loopback and non-billable; this only ranks.
      return { observation: { staged: true, count: batch.candidates.length },
        preview: [a.owner + ' · ' + meta.model + ' · ' + meta.endpoint, ...batch.input],
        effect: 'read',
        execute: async signal => {
          if (Date.now() >= meta.expires || !current(live(ctx, signal), batch)) throw Error('授权过期或知识已变化。')
          const response = await embeddingsRequest({ action: 'embed', input: batch.input, nonce: meta.nonce, confirmed: true },
            AbortSignal.any([signal, AbortSignal.timeout(30000)]))
          const fresh = live(ctx, signal)
          if (!current(fresh, batch)) throw Error('知识或员工已变更，结果已丢弃。')
          const r = hybrid(fresh, person, a.query, batch, response.scores)
          vectors.set(ctx.ports.session ?? ctx.ports.storage, { at: Date.now(), result: r })
          return '本机向量排序 · ' + r.hits.length + ' 条\n' + formatEvidence(r.hits)
        } }
    }),
  },
}
