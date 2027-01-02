import { inspectBrowserResult, dynamicRequest, browserSteps, type DynamicBrowserCommand, type BrowserPublicView } from '../../../tools/application/dynamicBrowser'
import { address } from '../../../tools/application/browser'
import { action, type BusinessContext, type BusinessModule } from './contracts'
import { copy, live } from './resourceSupport'
import { positive, saveText } from './projectSupport'
import { staticBrowser } from './browsingStatic'
import type { Prepared } from '../companyOrders'

type Anonymous = { token: string; view: BrowserPublicView; expires: number }
type Personal = { token: string; origin: string; expires: number; text?: string }
type Browser = { owner: string; anonymous?: Anonymous; personal?: Personal; lifetime: AbortController }
const browsers = new WeakMap<object, Browser>()
const valid = (s: unknown): s is string => typeof s === 'string' && /^[a-f0-9]{48}$/.test(s)

async function release(token: string, personal = false) {
  try {
    const close = personal ? { action: 'window', op:'close', ticket: token } : { action:'close', session: token }
    return (await dynamicRequest({ ...close, confirmed:true }, AbortSignal.timeout(6000)))?.closed === true
  } catch { return false }
}

// Session and window tickets stay off the wire to the assistant. In-flight
// operations are cancelled before releasing a page's browser resources.
function browser(ctx: BusinessContext) {
  const scope = ctx.ports.session ?? ctx.ports.storage
  ctx.ports.lifetime?.throwIfAborted()
  let state = browsers.get(scope)
  if (state && state.owner !== ctx.c.id) {
    state.lifetime.abort()
    state = undefined
  }
  if (!state) {
    const created: Browser = { owner: ctx.c.id, lifetime: new AbortController() }
    state = created
    browsers.set(scope, created)
    const leave = () => created.lifetime.abort()
    ctx.ports.lifetime?.addEventListener('abort', leave, { once:true })
    if (typeof window !== 'undefined') window.addEventListener('pagehide', leave, { once:true })
    created.lifetime.signal.addEventListener('abort', () => {
      ctx.ports.lifetime?.removeEventListener('abort', leave)
      if (typeof window !== 'undefined') window.removeEventListener('pagehide', leave)
      browsers.delete(scope)
      if (created.anonymous) void release(created.anonymous.token)
      if (created.personal) void release(created.personal.token,true)
      created.anonymous = created.personal = undefined
    }, { once:true })
  }
  const now = Date.now()
  if (state.anonymous && state.anonymous.expires <= now) state.anonymous = undefined
  if (state.personal && state.personal.expires <= now) state.personal = undefined
  return state
}
async function publicSites(signal: AbortSignal) {
  const info = await dynamicRequest({ action:'status' }, AbortSignal.any([signal, AbortSignal.timeout(10000)]))
  const sites: string[] = info?.origins
  if (!Array.isArray(sites) || !sites.every(s => typeof s === 'string')) throw Error('站点清单无效。')
  return { ready: info.ready === true, sites }
}
function current(ctx: BusinessContext) {
  const tab = browser(ctx).anonymous
  if (!tab) throw Error('请先打开匿名浏览器，或核对会话是否已过期。')
  return tab
}
function personal(ctx: BusinessContext) {
  const editor = browser(ctx).personal
  if (!editor) throw Error('请先开启专用窗口。')
  return editor
}

function interact(ctx: BusinessContext, cmd: DynamicBrowserCommand): Prepared {
  const state = browser(ctx)
  const prior = state.anonymous
  const site = cmd.site ?? prior?.view.url
  if (!site || (cmd.site && prior)) throw Error('请核对当前匿名会话，访问新站点前先关闭原会话。')
  const label = cmd.index === undefined ? undefined : prior?.view.labels[cmd.index]
  return {
    observation: { staged: true },
    preview: [browserSteps[cmd.action],site,label?.label ?? '',label?.href ?? '',cmd.query ?? ''].filter(Boolean),
    // Anonymous session on an allowed public site with no login. Opening, reading and
    // searching only look things up; a click may press a button that submits, so it asks.
    effect: cmd.action === 'click' ? undefined : 'read',
    execute: async (signal: AbortSignal) => {
      live(ctx,signal)
      if (browser(ctx) !== state || state.anonymous !== prior) throw Error('浏览器会话已变化。')
      state.anonymous = undefined
      const active = AbortSignal.any([signal,state.lifetime.signal,AbortSignal.timeout(35000)])
      let acquired: string | undefined
      try {
        const result = await dynamicRequest({ ...cmd, confirmed:true, session:prior?.token },active)
        if (valid(result?.session)) acquired = result.session
        live(ctx,active)
        const view = inspectBrowserResult(result,site)
        if (!acquired || view.kind !== 'web' || (prior && prior.token === acquired))
          throw Error('匿名站点的会话回执不匹配。')
        state.anonymous = { token:acquired, view, expires: Date.now() + 180000 }
        return [view.title,view.url,view.text].join('\n')
      } catch {
        if (acquired || prior) await release(acquired ?? prior!.token)
        throw Error('动态浏览器未确认执行，已放弃会话，请先核对站点。')
      }
    },
  }
}
async function trusted(signal: AbortSignal) {
  const result = await dynamicRequest({ action:'window', op:'list' }, AbortSignal.any([signal,AbortSignal.timeout(10000)]))
  const sites: string[] = result.sites
  if (!Array.isArray(sites) || !sites.every(s => typeof s === 'string')) throw Error('专用窗口站点无效。')
  return sites
}

const dynamicBrowser: BusinessModule = {
  id: 49, name:'动态浏览器',
  scope:'匿名引擎与站点用 status，打开匿名页面用 open，无参数 controls 查控件，搜索用 step 带 mode=search、控件序号 rank 和原词 query，一次只提交一个动作，export 传 title 存匿名摘录。专用登录站点用 sites，window 按 origin 开启专用窗口，receive 无参数接收本人下载的 CSV。将刚接收的 CSV 存为办公文档用本模块 save，仅传 title，原文由本机复制，模型不可见。close 按 kind 区分 anonymous 和 personal',
  actions: {
    status: action('检查本机动态引擎及允许的匿名站点，不读会话正文。','', async ctx => {
      const state = browser(ctx)
      return { observation: { ...await publicSites(ctx.signal),
        anonymous: !!state.anonymous, personal: !!state.personal, hasCSV: !!state.personal?.text } }
    }),
    open: action('逐次确认打开一个公开匿名站点。','url', async (ctx,a) => {
      const { sites, ready } = await publicSites(ctx.signal)
      const site = address(a.url,sites)
      if (!ready || !site) throw Error('需可用的动态浏览器和许可范围内的公开站点。')
      return interact(ctx,{ action:'open',site })
    }),
    controls: action('列出匿名页面的控件序号及标签，不传网页正文。','', ctx => ({
      observation: current(ctx).view.labels.map(({ label, kind },i) => ({ rank:i+1,label,kind })),
    })),
    step: action('mode 选 read 读取、reload 刷新、click 点击或 search 搜索。后两者带 rank，搜索还需 query。','mode rank? query?', (ctx,a) => {
      const mode = a.mode
      if ((mode === 'read' || mode === 'reload') && !a.rank && !a.query) return interact(ctx,{ action:mode })
      if ((mode !== 'click' && mode !== 'search') || (mode === 'search') !== !!a.query) throw Error('动态页面操作与参数不符。')
      const controls = current(ctx).view.labels
      const index = positive(a.rank,controls.length)-1
      if (controls[index].kind !== mode) throw Error('控制类型与当前页面不符。')
      return interact(ctx,{ action:mode,index,...(a.query ? { query:a.query } : {}) })
    }),
    export: action('核对当前公开页面摘录，提供 title 则保存办公文档，省略则下载文本。','title?', (ctx,a) => {
      const { view } = current(ctx)
      if (!view.text.trim()) throw Error('当前页面没有可用正文。')
      return a.title ? copy(ctx,a.title,view.text,'动态页面摘录')
        : saveText('动态页面摘录.txt',view.text,[view.url,view.text])
    }),
    sites: action('查询允许本人登录的专用窗口站点。','', async ctx => ({ observation: await trusted(ctx.signal) })),
    window: action('核准后打开专用窗口，仅本人在该窗口登录、选择文件或下载。','origin', async (ctx,a) => {
      const state = browser(ctx)
      if (state.personal || !(await trusted(ctx.signal)).includes(a.origin)) throw Error('请先关闭旧窗口，核对可信站点。')
      // Opens a window for the owner to sign in to another account.
      return { observation: { staged:true }, preview:['开启专用窗口 · 本人登录与操作，最长十分钟',a.origin], effect: 'external',
        execute: async signal => {
          live(ctx,signal)
          if (browser(ctx) !== state || state.personal) throw Error('窗口已变化。')
          const active = AbortSignal.any([signal,state.lifetime.signal,AbortSignal.timeout(40000)])
          const result = await dynamicRequest({ action:'window',op:'open',origin:a.origin,confirmed:true },active)
          if (!valid(result?.ticket)) throw Error('专用窗口回执失效。')
          try { live(ctx,active) }
          catch (e) { await release(result.ticket,true); throw e }
          state.personal = { token:result.ticket,origin:a.origin,expires:Date.now()+600000 }
          return '已打开专用窗口 · ' + a.origin + '。请在专用窗口完成需要本人身份的操作。'
        } }
    }),
    receive: action('读取一次本人在专用窗口最近下载的 CSV，内容仅本人核对。','', ctx => {
      const row = personal(ctx)
      return { observation:{ staged:true }, preview:['读取最新 CSV，替换上次预览',row.origin], effect: 'read', execute: async signal => {
        live(ctx,signal)
        if (personal(ctx) !== row) throw Error('窗口已变化。')
        row.text = undefined
        const active = AbortSignal.any([signal,browser(ctx).lifetime.signal,AbortSignal.timeout(10000)])
        const result = await dynamicRequest({ action:'window',op:'receive',ticket:row.token,confirmed:true },active)
        live(ctx,active)
        if (personal(ctx) !== row || typeof result?.text !== 'string' || !result.text || result.text.length > 30000)
          throw Error('CSV 回执不可用，未保留内容。')
        row.text = result.text
        return '本人下载的 CSV\n' + row.text
      } }
    }),
    save: action('核准本人刚接收的专用窗口 CSV，保存为本地办公文档。','title', (ctx,a) => {
      const row = personal(ctx)
      const text = row.text
      if (!text) throw Error('请先接收 CSV。')
      return { ...copy(ctx,a.title,text,'专用窗口 CSV'), verify: async () => {
        if (personal(ctx) !== row || row.text !== text) throw Error('CSV 已变化。')
      } }
    }),
    close: action('关闭并清理会话，kind 选 anonymous 匿名或 personal 专用窗口。','kind', (ctx,a) => {
      if (a.kind !== 'anonymous' && a.kind !== 'personal') throw Error('请核对窗口类型。')
      const priv = a.kind === 'personal'
      const state = browser(ctx)
      const row = priv ? personal(ctx) : current(ctx)
      // Closing the owner's window may cut off their sign-in and drops the CSV for good.
      return { observation:{ staged:true }, preview:[priv ? '关闭专用窗口并丢弃 CSV 预览' : '清除匿名会话',
        'origin' in row ? row.origin : row.view.origin], effect: priv ? 'delete' : 'local', execute: async signal => {
        live(ctx,signal)
        if ((priv ? state.personal : state.anonymous) !== row) throw Error('会话已变化。')
        if (priv) state.personal = undefined
        else state.anonymous = undefined
        if (!await release(row.token,priv)) throw Error('无法确认窗口已关闭，请核对。')
        return '已关闭浏览器会话。'
      } }
    }),
  },
}

export const browsing: BusinessModule[] = [staticBrowser,dynamicBrowser]
