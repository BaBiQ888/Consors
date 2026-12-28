import { researchRequest } from '../../../../infrastructure/transport/connectors'
import { destination, excerpt, formatResearch, parsePage, searchUrl, selectRows, type Page } from '../../../knowledge/application/webResearch'
import { prepare, research } from '../../../knowledge/application/research'
import { uid } from '../../../../../shared/domain/office/journal'
import { byName } from '../companyTools'
import { action, type BusinessContext, type BusinessModule } from './contracts'
import { copy, live, material, page, selection, sourceHint, split } from './resourceSupport'
import type { Prepared } from '../companyOrders'

type Snapshot = { id: string; company: string; at: number; page: Page }
const snapshots = new WeakMap<object, Snapshot[]>()
function recent(ctx: BusinessContext) {
  const now = Date.now()
  const rows = (snapshots.get(ctx.ports.session ?? ctx.ports.storage) ?? []).filter(s => s.company === ctx.c.id &&
    now >= s.at && now - s.at < 600000)
  snapshots.set(ctx.ports.session ?? ctx.ports.storage, rows)
  return rows
}
function get(ctx: BusinessContext, id: string) {
  const found = recent(ctx).find(s => s.id === id)
  if (!found) throw Error('未找到本公司十分钟内的网页快照。')
  return found.page
}

async function origins(signal: AbortSignal) {
  const { origins } = await researchRequest({ action: 'origins' }, AbortSignal.any([signal, AbortSignal.timeout(10000)]))
  if (!Array.isArray(origins) || !origins.every(v => typeof v === 'string')) throw Error('请核对允许访问的站点。')
  return origins
}
async function load(ctx: BusinessContext, address: string, linkLabel?: string): Promise<Prepared> {
  const allowed = await origins(ctx.signal)
  const url = destination(address, allowed)
  if (!url) throw Error('请核对已配置的公开 HTTPS 网址及查询参数。')
  // A GET of an allowed public HTTPS page, including its search entry.
  return { observation: { staged: true }, preview: ['读取公开网页，保留最近六页十分钟', url], effect: 'read',
    execute: async (signal: AbortSignal) => {
      live(ctx, signal)
      const reply = await researchRequest({ action: 'read', url, confirmed: true }, AbortSignal.any([signal, AbortSignal.timeout(20000)]))
      live(ctx, signal)
      if (reply?.url !== url) throw Error('网页回执地址不一致。')
      const next = parsePage(reply, allowed)
      // Plain text has no document title. Preserve the actual link caption
      // so two snapshots from the same host remain distinguishable.
      if (reply.kind === 'text' && linkLabel) next.title = linkLabel
      const item = { company: ctx.c.id, page: next, at: Date.now(), id: uid() }
      const rows = recent(ctx).filter(s => s.page.url !== url).slice(0,5)
      snapshots.set(ctx.ports.session ?? ctx.ports.storage, [item, ...rows])
      return [item.id, url, next.title, next.clipped ? '仅保留部分内容' : '', ...next.rows.map((s,i) => (i+1) + '. ' + s)].join('\n')
    } }
}
function selected(ctx: BusinessContext, ids: string, goal?: string, lines?: string) {
  const keys = split(ids)
  if (keys.length > 6 || (!!lines === !!goal) || (lines && keys.length !== 1)) throw Error('请选择一个目标或一页的具体行号。')
  return formatResearch(keys.map(id => {
    const p = get(ctx, id)
    return excerpt(p, lines ? selection(lines, p.rows.length).map(n => n + 1) : selectRows(p, goal!))
  }))
}
export const web: BusinessModule = {
  id: 36, name: '网页调研', related: [-1],
  scope: 'history 列出本次网页调研的快照和编号，无需重新读取。用快照编号 id 查看 links，follow 用 id 和 link 序号继续调研。摘录为文档用 collect，填 ids、title 和 lines 或 goal。清空快照用 clear。多员工生成待审稿、文档与演示用调研交付',
  actions: {
    sites: action('查看本机允许读取的公开站点。','', async ({ signal }) => ({ observation: await origins(signal) })),
    read: action('预览并授权读取一个允许的公开静态网页。','url', (ctx, a) => load(ctx, a.url)),
    history: action('列本公司最近授权的页面编号，十分钟内有效。','', ctx => ({
      observation: recent(ctx).map(({ id, page }) => ({ id, title: page.title, lines: page.rows.length,
        links: page.links.length, search: !!page.search })),
    })),
    links: action('列出快照中的可用链接标题与序号，不访问目标。','id offset?', (ctx, a) =>
      page(get(ctx, a.id).links.map((r,i) => ({ rank: i+1, label: r.label })), a.offset)),
    follow: action('按快照的 link 序号打开链接或用该页搜索入口搜索 query，二选一。再次核准网址。','id link? query?', (ctx, a) => {
      const p = get(ctx, a.id)
      if (!!a.link === !!a.query || (a.link && !/^[1-9]\d*$/.test(a.link))) throw Error('请指定一条链接序号或搜索词。')
      if (a.query) return load(ctx, searchUrl(p, a.query))
      const link = p.links[Number(a.link)-1]
      return load(ctx, link?.url ?? '', link?.label)
    }),
    collect: action('选取已读网页生成带来源的本机文档。ids 逗号分隔，goal 匹配目标或单页 lines 指定1至8个行号。','ids title goal? lines?', (ctx, a) =>
      copy(ctx, a.title, selected(ctx, a.ids, a.goal, a.lines), '网页来源摘录')),
    clear: action('清空本公司的网页快照。','', ctx => ({ observation: { staged: true }, preview: ['清空网页快照'],
      // Ten-minute page cache for this conversation, not company records.
      effect: 'local',
      execute: async signal => {
        live(ctx, signal)
        snapshots.delete(ctx.ports.session ?? ctx.ports.storage)
        return '已清空网页快照。'
      },
    })),
  },
}

export const delivery: BusinessModule = {
  id: -1, name: '调研交付', related: [36],
  scope: '由主管组织同事从本机资料或已授权的网页调研快照摘录，生成待审任务、文档和演示。用网页调研 history 查询并选取页面编号，作为 pages 传入',
  actions: {
    produce: action('本机摘录生成待审任务、文档和演示。owner 主管，members 1至6名同事，seats 估算人数，memories 共享记忆编号。列表以逗号分隔。如需核对已读网页，请从网页调研 history 查得快照编号填 pages，不要另写原文。其他材料用' + sourceHint,
      'owner members goal title seats body? file? pages? memories?', async (ctx, a) => {
        if (!/^[1-9]\d*$/.test(a.seats) || (a.pages && (a.body || a.file))) throw Error('请指定人数和唯一资料来源。')
        const text = a.pages ? selected(ctx, a.pages, a.goal) : await material(ctx, a, 12000)
        const req = { company: ctx.c.id, lead: byName(ctx.c, a.owner).id,
          pool: split(a.members).map(name => byName(ctx.c, name).id), name: a.title, text, goal: a.goal,
          memories: a.memories ? split(a.memories) : [], seats: Number(a.seats) }
        const { memory } = prepare(ctx.c, req)
        return { observation: { staged: true }, preview: ['本机摘录 · 生成待审稿、文档和演示，非模型协作',
          a.owner + ' · ' + a.members, a.title, a.goal, a.seats + ' 人', text, memory],
          effect: 'local',
          execute: async signal => {
            const c = live(ctx, signal)
            if (prepare(c, req).memory !== memory) throw Error('共享记忆已变化。')
            const run = await research(c, req, signal)
            live(ctx, signal)
            if (!ctx.ports.write(run.commit)) throw Error('未保存调研交付，请核对本公司文件。')
            return '已生成待审调研稿及文档、演示两份文件 · ' + run.product.run.run.id
          } }
      }),
  },
}
