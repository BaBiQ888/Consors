import { browserRequest } from '../../../../infrastructure/transport/connectors'
import { address, extract, fair, inputs, inspect, next, submission, type View } from '../../../tools/application/browser'
import { uid } from '../../../../../shared/domain/office/journal'
import { action, type BusinessContext, type BusinessModule } from './contracts'
import { json, positive, saveText } from './projectSupport'
import { copy, live, page, selection } from './resourceSupport'
import type { Prepared } from '../companyOrders'

type Snapshot = { id: string; company: string; at: number; view: View; path: string[] }
const pages = new WeakMap<object, Snapshot[]>()
const key = (ctx: BusinessContext) => ctx.ports.session ?? ctx.ports.storage
function history(ctx: BusinessContext) {
  ctx.ports.lifetime?.throwIfAborted()
  const now = Date.now()
  return (pages.get(key(ctx)) ?? []).filter(r => r.company === ctx.c.id && now >= r.at && now-r.at < 600000)
}
function find(ctx: BusinessContext, id: string) {
  const item = history(ctx).find(r => r.id === id)
  if (!item) throw Error('网页快照已失效，请重新授权访问。')
  return item
}
async function allowed(ctx: BusinessContext) {
  const response = await browserRequest({ action: 'origins' }, AbortSignal.any([ctx.signal, AbortSignal.timeout(10000)]))
  const sites: string[] = response.origins
  if (!Array.isArray(sites) || sites.length > 16 ||
    !sites.every(s => typeof s === 'string' && s !== fair && address(s, [s]) === s + '/'))
    throw Error('请核对已配置的公开访问站点。')
  return sites
}
async function visit(ctx: BusinessContext, raw: string, source?: Snapshot, attachment = false): Promise<Prepared> {
  const sites = await allowed(ctx)
  const url = address(raw, sites)
  if (!url || (source && new URL(url).origin !== new URL(source.view.url).origin))
    throw Error('无效的公开访问目标。')
  if (source && source.path.length >= 6) throw Error('已到达六页上限，请核对现有结果。')
  // A GET of an allowed public page, including its public search form.
  return { observation: { staged: true }, preview: [attachment ? '读取文本附件' : '公开网页 GET 请求', url], effect: 'read',
    execute: async (signal: AbortSignal) => {
      live(ctx, signal)
      if (source && find(ctx, source.id) !== source) throw Error('来源已过期。')
      const reply = await browserRequest({ action: 'read', url, confirmed: true }, AbortSignal.any([signal, AbortSignal.timeout(17000)]))
      live(ctx, signal)
      if (reply?.url !== url) throw Error('网页回执地址不一致。')
      const view = inspect(reply, sites, attachment)
      const item = { id: uid(), company: ctx.c.id, at: Date.now(), view, path: [...source?.path ?? [], url] }
      pages.set(key(ctx), [item, ...history(ctx).slice(0,5)])
      return [view.title, url, '快照 ' + item.id + ' · ' + view.tables.length + ' 张表格',
        view.limited ? '仅保留部分内容' : '', ...view.rows.map((v,i) => (i+1) + '. ' + v)].join('\n')
    } }
}

export const staticBrowser: BusinessModule = {
  id: 45, name: '浏览器助手', actions: {
    sites: action('列出服务端允许的公开静态站点。','', async ctx => ({ observation: await allowed(ctx) })),
    open: action('访问一个公开静态页面，每次 GET 前核准完整 URL。','url', (ctx, a) => visit(ctx, a.url)),
    history: action('列出本次对话最近六页快照及页面结构。','', ctx => ({
      observation: history(ctx).map(({ id, view: v }) => ({ id, title: v.title, links: v.links.length, forms: v.forms.length,
        lines: v.rows.length, file: !!v.file, tables: v.tables.map((t,i) => ({ table:i+1, name:t.name, rows:t.rows.length })) })),
    })),
    links: action('列出快照内的同源链接序号和标题。','id offset?', (ctx, a) =>
      page(find(ctx,a.id).view.links.map((l,i) => ({ rank:i+1, label:l.label, file:l.file })), a.offset)),
    forms: action('列出允许提交的公开 GET 字段，不使用隐藏值。','id', (ctx, a) => ({
      observation: find(ctx,a.id).view.forms.map((f,i) => ({ rank:i+1, fields:f.fields })),
    })),
    next: action('按目标推荐公开查询、链接、表格或正文的提取位置。实际访问或保存另行调用。','id goal', (ctx, a) => {
      const row = find(ctx, a.id)
      const step = next(row.view, a.goal, row.path)
      if (step.kind === 'link') return { observation: { action: 'follow', rank: row.view.links.indexOf(step.link) + 1 } }
      if (step.kind === 'search') return { observation: { action: 'submit', rank: step.index + 1 } }
      if (step.kind === 'extract') return { observation: { action:'extract', table: step.table+1, rows: step.selected.map(i => i+1).join(',') } }
      return { observation: step }
    }),
    follow: action('打开已核对页面中的链接或文本附件，rank 从1起。','id rank', (ctx, a) => {
      const row = find(ctx,a.id)
      const link = row.view.links[positive(a.rank,row.view.links.length)-1]
      return visit(ctx,link.url,row,link.file)
    }),
    submit: action('提交公开查询。rank 从1起，goal 自动填表或 values 为对应字段的字符串数组，二选一。','id rank goal? values?', (ctx, a) => {
      const row = find(ctx,a.id)
      const form = row.view.forms[positive(a.rank,row.view.forms.length)-1]
      if (!!a.goal === !!a.values) throw Error('请选择填写目标或字段数组。')
      const values = a.values ? json(a.values) : inputs(form,a.goal)
      if (!Array.isArray(values) || !values.every(s => typeof s === 'string')) throw Error('请提供字段字符串数组。')
      return visit(ctx,submission(form,values,row.view.url),row)
    }),
    extract: action('table 从1起，0 为正文，file 为附件。rows 为 1 起逗号分隔行号，省略提取全部。填 title 存办公文档，省略则下载。','id table rows? title?', (ctx, a) => {
      const v = find(ctx,a.id).view
      const index = a.table === 'file' ? -2 : a.table === '0' ? -1 : positive(a.table,v.tables.length)-1
      const size = index < 0 ? v.rows.length : v.tables[index].rows.length
      if (index === -2 && a.rows) throw Error('文本附件不支持行号。')
      const output = extract(v,index,a.rows ? selection(a.rows,size) : Array.from({ length:size },(_,i) => i))
      return a.title ? copy(ctx,a.title,output.summary ?? output.body,'网页摘录')
        : saveText(output.name,output.body,[v.url,output.body])
    }),
  },
}
