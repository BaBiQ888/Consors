import { action, type BusinessContext, type BusinessModule } from './contracts'
import { byName, expiresAt } from '../companyTools'
import { createContextCache } from '../../../knowledge/application/context'
import {
  indexMemoryStore, packMemoryHits, previewMemoryDocument, queryMemoryStore, readMemoryStore, resolveMemoryStore, writeMemoryStore, type MemoryRecord,
} from '../../../knowledge/application/memoryStore'
import { hybridExcerpt } from './resourceBooks'
import { copy, live, material, page, selection, show, sourceHint, type Fields } from './resourceSupport'
import type { Prepared } from '../companyOrders'
import type { Effect } from '../../../../../shared/application/autonomy'

function numbers(v: unknown): v is number[] {
  return Array.isArray(v) && v.length > 0 && v.every(n => typeof n === 'number' && Number.isFinite(n))
}
function vector(raw: string) {
  try { return JSON.parse(raw) as unknown }
  catch { throw Error('请提供有效的向量数组。') }
}

function embedding(a: Fields) {
  if (!a.space && !a.vectors) return
  const rows = vector(a.vectors)
  if (!a.space || !Array.isArray(rows) || !rows.every(numbers)) throw Error('请指定向量空间和逐行向量。')
  return { space: a.space, rows }
}

function entries(ctx: BusinessContext, owner: string, fresh = false) {
  const c = fresh ? live(ctx, ctx.signal) : ctx.c
  const book = readMemoryStore(c, owner, ctx.ports.storage)
  return resolveMemoryStore(c, owner, book)
}
function search(ctx: BusinessContext, owner: string, a: Fields, fresh = false) {
  const rows = entries(ctx, owner, fresh).flatMap(e => e.rows)
  const values = a.vector && vector(a.vector)
  if ((a.space || a.vector) && !(a.space && numbers(values))) throw Error('请指定向量空间和查询向量。')
  const hits = queryMemoryStore(rows, a.query, a.space && numbers(values) ? { space: a.space, values } : undefined)
  return { rows, hits }
}
function write(ctx: BusinessContext, owner: string, book: MemoryRecord[], next: MemoryRecord[], label: string, details: string[],
  effect: Effect): Prepared {
  return {
    preview: [label, ...details], observation: { staged: true }, effect,
    execute: async (signal: AbortSignal) => {
      const c = live(ctx, signal)
      const added = next.find(e => !book.some(old => old.id === e.id))
      if (added && !resolveMemoryStore(c, owner, [added])[0]?.rows.length) throw Error('记忆来源已失效。')
      writeMemoryStore(c, owner, book, next, ctx.ports.storage)
      return label + (added ? ' · ' + added.id : '')
    },
  }
}

export const store: BusinessModule = {
  id: 54, name: '企业记忆',
  scope: '按员工管理企业记忆。临时检索 temporary 需 owner、goal 和原材料 body，不建立索引。独立材料用 index 建索引，需 owner、title 和 body。查命中用 search，需 owner 和 query。核对依据用 extract，需 owner、原 query 和命中序号 ranks。查编号及撤回状态用 list，撤回用 retire，需 owner、id 和 mode=revoke',
  actions: {
    list: action('按员工查看本机索引状态，不返回私有原文。','owner offset?', (ctx, a) =>
      page(entries(ctx, byName(ctx.c, a.owner).id).map(({ id, state, rows }) => ({ id, state, lines: rows.length })), a.offset)),
    index: action('添加员工专有资料或 M15 编号 doc 引用。可填 until 时区时间、space 和逐行 vectors 数组。非引用需 title。' + sourceHint,
      'owner title? body? file? doc? until? space? vectors?', async (ctx, a) => {
        if (a.doc ? a.title || a.body || a.file : !a.title) throw Error('请选择本机知识引用或有标题的独立材料。')
        const owner = byName(ctx.c, a.owner).id
        const book = readMemoryStore(ctx.c, owner, ctx.ports.storage)
        const source = a.doc ? { m15: a.doc } : { name: a.title, text: await material(ctx, a) }
        const row = indexMemoryStore(ctx.c, owner, source, expiresAt(a.until), embedding(a))
        if (book.some(e => e.data && (!e.data.expires || e.data.expires > Date.now()) &&
          JSON.stringify(e.data.source) === JSON.stringify(source))) throw Error('已存在相同资料，请核对原条目。')
        return write(ctx, owner, book, [...book, row], '建立企业记忆 · ' + a.owner,
          [a.until ?? '长期有效', JSON.stringify(source), ...(a.space ? [a.space, a.vectors] : [])], 'local')
      }),
    temporary: action('临时检索，不写入记忆。材料可用 M38 的 query 和 ranks 及可选 embedded=yes，或' + sourceHint +
      'goal 为本次召回目标，提供 hits 指定召回序号给本人核对，budget 可压缩。','owner goal query? ranks? embedded? body? file? hits? budget?', async (ctx, a) => {
        const owner = byName(ctx.c, a.owner).id
        if ((a.query ? (!a.ranks || a.body || a.file) : (a.ranks || a.embedded)) || (a.budget && !a.hits))
          throw Error('请核对引用范围和召回序号。')
        const doc = a.query ? hybridExcerpt(ctx, a) : { name: '本次资料', text: await material(ctx, a) }
        const rows = previewMemoryDocument(doc)
        const hits = queryMemoryStore(rows, a.goal)
        if (!a.hits) return { observation: hits.map((row, i) => ({ rank: i+1, line: row.line, score: row.score })) }
        const text = packMemoryHits(rows, hits, selection(a.hits, hits.length).map(i => hits[i].id))
        const shown = a.budget ? compact(ctx, owner, a.goal, text, a.budget, false).result.text : text
        return show('仅本人核对临时检索 · ' + a.owner, shown)
      }),
    search: action('按员工查本机关系与向量命中，可填 space 与 vector 数组，不传正文。','owner query space? vector?', (ctx, a) => ({
      observation: search(ctx, byName(ctx.c, a.owner).id, a).hits.map((r,i) =>
        ({ rank: i+1, doc: r.doc, line: r.line, score: r.score })),
    })),
    extract: action('仅本人核对或按 budget 预算压缩当前员工选定依据。ranks 从1起，逗号分隔。','owner query ranks budget? space? vector?', (ctx, a) => {
      const owner = byName(ctx.c, a.owner).id
      const { rows, hits } = search(ctx, owner, a)
      const ids = selection(a.ranks, hits.length).map(i => hits[i].id)
      const text = packMemoryHits(rows, hits, ids)
      const shown = a.budget ? compact(ctx, owner, a.query, text, a.budget, false).result.text : text
      return { observation: { staged: true, count: ids.length }, preview: ['核对企业记忆 · ' + a.owner, a.query, ...ids],
        effect: 'read',
        execute: async signal => {
          signal.throwIfAborted()
          const now = search(ctx, owner, a, true)
          if (packMemoryHits(now.rows, now.hits, ids) !== text) throw Error('召回依据已变化。')
          return '仅本人查看 · ' + a.owner + '\n' + shown
        } }
    }),
    retire: action('mode 为 revoke 撤回内容或 remove 永久删除索引。','owner id mode', (ctx, a) => {
      const owner = byName(ctx.c, a.owner).id
      const book = readMemoryStore(ctx.c, owner, ctx.ports.storage)
      const row = book.find(e => e.id === a.id)
      if (!row || (a.mode !== 'remove' && (a.mode !== 'revoke' || !row.data))) throw Error('请核对记忆编号和操作。')
      const remove = a.mode === 'remove'
      const next = remove ? book.filter(r => r !== row) : book.map(r => r === row ? { ...r, data: null } : r)
      // Both modes discard the stored content: revoke clears it, remove drops the entry.
      return write(ctx, owner, book, next, (remove ? '永久删除索引' : '撤回记忆') + ' · ' + a.owner, [a.id], 'delete')
    }),
  },
}

const caches = new WeakMap<object, ReturnType<typeof createContextCache>>()
function cacheFor(ctx: BusinessContext) {
  const key = ctx.ports.session ?? ctx.ports.storage
  const existing = caches.get(key)
  if (existing) return existing
  const cache = createContextCache()
  const company = ctx.c.id
  caches.set(key, cache)
  ctx.ports.lifetime?.addEventListener('abort', () => {
    cache.clear(company)
    caches.delete(key)
  }, { once: true })
  return cache
}
function compact(ctx: BusinessContext, owner: string, goal: string, text: string, budget?: string, reuse = true) {
  if (budget && !/^\d+$/.test(budget)) throw Error('预算必须为正整数。')
  return cacheFor(ctx).run(ctx.c, owner, { name: '本次材料', goal, text }, budget ? Number(budget) : undefined, reuse)
}
export const context: BusinessModule = {
  id: 53, name: '上下文引擎', scope: '压缩上下文 compact 要求员工名 owner、提取目标 goal 和材料，另存文档填 title', actions: {
    compact: action('按员工和目标压缩，budget 为估算预算。提供 title 则转为独立文档，默认仅本人核对。' + sourceHint,
      'owner goal body? file? budget? title?', async (ctx, a) => {
        const owner = byName(ctx.c, a.owner).id
        const receipt = compact(ctx, owner, a.goal, await material(ctx, a), a.budget)
        const { text, before, after, overBudget, duplicates } = receipt.result
        const stats = { before, after, overBudget, duplicates, cacheHit: receipt.hit }
        const plan = a.title ? copy(ctx, a.title, text, '压缩上下文 · ' + a.owner)
          : show('压缩上下文 · ' + a.owner + ' · 估算 ' + before + ' → ' + after, text)
        return { ...plan, observation: { staged: true, ...stats }, verify: async () => {
          if (!cacheFor(ctx).valid(ctx.c, owner, receipt)) throw Error('压缩依据或授权已过期。')
        } }
      }),
    clear: action('清空当前公司上下文的助手临时缓存。','', ctx => ({
      observation: { staged: true }, preview: ['清空临时缓存 · ' + ctx.c.name],
      // A rebuildable assistant cache, not company records.
      effect: 'local',
      execute: async signal => {
        live(ctx, signal)
        cacheFor(ctx).clear(ctx.c.id)
        return '已清空本公司的助手压缩缓存。'
      },
    })),
  },
}
