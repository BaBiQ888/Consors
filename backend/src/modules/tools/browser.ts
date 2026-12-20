import type {
  Browser,
  BrowserContext,
  BrowserPage,
  Chromium,
  ControlHandle,
  Download,
  Resource,
} from './browser-port.ts'
import { type Environment, exact, integer, record } from './input.ts'
// Every session owns a new Chromium process and context. No path, selector,
// browser command, cookie or script can be supplied through the public API.
import { head, initial, install, markup, table } from '../../../../shared/fixtures/browser-site.mjs'
import { createRequire } from 'node:module'
import { randomBytes } from 'node:crypto'
import { accessSync, constants, realpathSync } from 'node:fs'
import { isAbsolute } from 'node:path'
import { pathToFileURL } from 'node:url'
import { resolve4 } from 'node:dns/promises'
import { get } from 'node:https'
import { BlockList, isIPv4 } from 'node:net'

type BrowserCommand =
  | { action: 'status' }
  | { action: 'open'; site: string; confirmed: true }
  | ({ confirmed: true; session: string } & Interaction)

type Interaction =
  | { action: 'login' | 'reload' | 'read' | 'close' | 'csv' }
  | { action: 'query'; query: string }
  | { action: 'search'; index: number; query: string }
  | { action: 'click'; index: number }
  | { action: 'upload'; text: string }

type ControlInfo = { label: string; kind: 'search' | 'click'; href?: string; valid: boolean }
type Control = { el: ControlHandle; info: ControlInfo }
type RelayOptions = {
  env: Environment
  dns: (host: string) => Promise<string[]>
  request: typeof get
}
type DynamicOptions = Partial<RelayOptions> & { load?: typeof engine; ttl?: number }
interface Session {
  site: string
  lifecycle: AbortController
  ticket?: string
  timer?: NodeJS.Timeout
  stopped?: boolean
  controls?: Control[]
  address?: string
  launch?: Promise<Browser>
  page?: BrowserPage
}

// This variable exists only in the callback evaluated on the browser page.
declare const sessionStorage: { sheet?: string }
const require = createRequire(import.meta.url)
class Problem extends Error {}
function ensure(value: unknown, msg = '请检查本次操作及授权。'): asserts value {
  if (!value) throw new Problem(msg)
}
// Use a bounded buffer. Holding every chunk also retains the underlying slabs,
// even when the received data consists of thousands of tiny byte ranges.
export async function readDownload(item: Download, limit: number, signal: AbortSignal) {
  signal.throwIfAborted()
  let stream: Awaited<ReturnType<Download['createReadStream']>> | undefined
  const stop = () => {
    stream?.destroy?.()
    void item.cancel?.().catch(() => {})
  }
  signal.addEventListener('abort', stop, { once: true })
  try {
    stream = await item.createReadStream()
    if (signal.aborted) stream?.destroy?.()
    signal.throwIfAborted()
    const bytes = Buffer.alloc(limit)
    let length = 0
    for await (const chunk of stream) {
      signal.throwIfAborted()
      ensure(length + chunk.length <= limit)
      bytes.set(chunk, length)
      length += chunk.length
    }
    signal.throwIfAborted()
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, length))
  } finally {
    signal.removeEventListener('abort', stop)
  }
}

const invalid = /[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/u
const sensitive =
  /(?:密码|口令|令牌|密钥|付款|支付|购买|删除|发送|退出|验证码|login|logout|sign[\s_-]?(?:in|out)|password|passcode|api[-_]?key|authorization|cookie|secret|token|delete|payment|purchase|order|bearer\s|submit|(?:sk-|ghp_|github_pat_)[\w-]{5})/iu
const allowedQuery = (q: unknown): q is string =>
  typeof q === 'string' &&
  q.length <= 48 &&
  !invalid.test(q) &&
  !sensitive.test(q) &&
  !/[@<>:\/\\]|\d{7}/u.test(q)
function executable(path: string | undefined): path is string {
  if (!path || !isAbsolute(path)) return false
  try {
    accessSync(path, constants.X_OK)
    return true
  } catch {
    return false
  }
}
function chromiumDriver(value: unknown): value is Chromium {
  return record(value) && typeof value.launch === 'function' &&
    typeof value.executablePath === 'function'
}
function engine(env: Environment) {
  const custom = env.CONSORS_PLAYWRIGHT_PATH?.trim()
  ensure(
    !custom || isAbsolute(custom),
    '请将 CONSORS_PLAYWRIGHT_PATH 设为可信 Playwright 库目录的绝对路径。',
  )
  const configured = env.CONSORS_CHROMIUM_PATH?.trim()
  let chromium: Chromium | undefined
  for (
    const name of custom
      ? [custom]
      : ['../../../../vendor/playwright-core', 'playwright-core', 'playwright']
  ) {
    try {
      const driver: unknown = require(name)
      if (record(driver) && chromiumDriver(driver.chromium)) {
        chromium = driver.chromium
        break
      }
    } catch {}
  }
  ensure(chromium, '本机未找到 Playwright，可选择本页演练。')
  const path = configured ||
    [
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      chromium.executablePath(),
    ].find(executable)
  ensure(executable(path), '未找到匹配的 Chromium 或 Chrome，可选择本页演练。')
  return { chromium, path }
}

const demoURL = 'https://open-day.invalid/'

const fixture =
  '<!doctype html><html lang="zh"><meta charset="utf-8"><title>森屿会展 · 开放日</title>' +
  '<body>' +
  markup +
  '<script>(' +
  install.toString() +
  ')(document,sessionStorage,' +
  JSON.stringify(initial) +
  ')</script></body></html>'

// Only a separate operator allowlist enables dynamic public documents. Browser
// egress is blocked. This GET-only relay pins the TLS connection to a public IP.
const denied = new BlockList()
for (
  const [subnet, bits] of [
    ['0.0.0.0', 8],
    ['10.0.0.0', 8],
    ['100.64.0.0', 10],
    ['127.0.0.0', 8],
    ['169.254.0.0', 16],
    ['172.16.0.0', 12],
    ['192.0.0.0', 24],
    ['192.0.2.0', 24],
    ['192.88.99.0', 24],
    ['192.168.0.0', 16],
    ['198.18.0.0', 15],
    ['198.51.100.0', 24],
    ['203.0.113.0', 24],
    ['224.0.0.0', 3],
  ] as const
) {
  denied.addSubnet(subnet, bits)
}
function origins(env: Environment) {
  const list = env.CONSORS_DYNAMIC_ORIGINS?.trim()
    ?.split(',')
    .map((s) => s.trim())
    .filter(Boolean) ?? []
  ensure(
    list.length <= 12 &&
      list.every(
        (s) =>
          /^https:\/\/(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(s) &&
          s.length <= 261 &&
          !/\.(?:local|invalid|internal|example|localhost|onion|test)$/.test(s),
      ),
    '请检查 CONSORS_DYNAMIC_ORIGINS，使用英文逗号分隔公开 HTTPS 源，不带路径、端口或参数。',
  )
  return [...new Set(list)]
}
function approved(raw: unknown, sites: string[]) {
  try {
    if (
      typeof raw !== 'string' ||
      raw.length > 1536 ||
      invalid.test(raw) ||
      !/^https:\/\/[a-z0-9.-]+(?:\/|$)/.test(raw)
    ) {
      return
    }
    const url = new URL(raw)
    if (url.username || url.password || url.hash || !sites.includes(url.origin)) return
    const decoded = decodeURIComponent(url.pathname + url.search)
    if (invalid.test(decoded) || sensitive.test(decoded) || /[@\\]/.test(decoded)) return
    return url
  } catch {
    return
  }
}
const policies = {
  'content-security-policy':
    "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; connect-src 'self'; object-src 'none'; frame-src 'none'; worker-src 'none'; base-uri 'none'; form-action 'self'",
  'referrer-policy': 'no-referrer',
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
}
function relay(
  url: URL,
  address: string,
  signal: AbortSignal,
  limits: { bytes: number },
  request: typeof get,
) {
  return new Promise<Resource>((resolve, reject) => {
    const source = request(
      {
        hostname: address,
        servername: url.hostname,
        agent: false,
        rejectUnauthorized: true,
        port: 443,
        path: url.pathname + url.search,
        signal,
        headers: {
          Host: url.hostname,
          Accept: '*/*',
          'Accept-Encoding': 'identity',
          'User-Agent': 'Consors dynamic reader',
        },
      },
      (res) => {
        res.on('error', reject)
        const type = res.headers['content-type'] || ''
        if (
          res.statusCode !== 200 ||
          res.headers['content-disposition'] ||
          !/^((?:application|text)\/(?:javascript|json)|text\/(?:html|plain|css))(?:;\s*charset=["']?utf-8["']?)?$/i
            .test(
              type,
            ) ||
          !['identity', undefined].includes(res.headers['content-encoding'])
        ) {
          reject()
          res.destroy()
          return
        }
        const chunks: Buffer[] = []
        let size = 0
        res.on('data', (chunk: Buffer) => {
          size += chunk.length
          limits.bytes += chunk.length
          if (size > 1024 * 1024 || limits.bytes > 5 * 1024 * 1024) {
            reject()
            res.destroy()
            return
          }
          chunks.push(chunk)
        })
        res.on('end', () =>
          res.complete
            ? resolve({
              status: 200,
              headers: {
                ...policies,
                'content-type': type,
                ...(res.headers['content-security-policy']
                  ? {
                    'content-security-policy': policies['content-security-policy'] +
                      ', ' +
                      res.headers['content-security-policy'],
                  }
                  : {}),
              },
              body: Buffer.concat(chunks),
            })
            : reject())
      },
    )
    source.on('error', reject)
  })
}
async function setupRoute(
  context: BrowserContext,
  site: string,
  dep: RelayOptions,
  signal: AbortSignal,
) {
  const limits = { requests: 0, bytes: 0 }
  let address: string | undefined, origin: string | undefined
  if (site !== 'demo') {
    const url = approved(site, origins(dep.env))
    ensure(url, '动态站点未获允许。')
    origin = url.origin
    const addresses = await dep.dns(url.hostname)
    ensure(
      addresses.length && addresses.every((ip) => isIPv4(ip) && !denied.check(ip)),
      '动态站点需要公开的 IPv4 地址。',
    )
    address = addresses[0]
  }
  await context.routeWebSocket('**/*', (ws) => ws.close())
  await context.route('**/*', async (route) => {
    const req = route.request()
    try {
      if (req.method() !== 'GET' || ++limits.requests > 64) throw Error()
      if (site === 'demo') {
        if (req.url() !== demoURL || req.resourceType() !== 'document') throw Error()
        return await route.fulfill({
          status: 200,
          headers: policies,
          contentType: 'text/html; charset=utf-8',
          body: fixture,
        })
      }
      if (!origin || !address) throw Error()
      const url = approved(req.url(), [origin])
      if (
        !url ||
        !['document', 'script', 'stylesheet', 'fetch', 'xhr'].includes(req.resourceType())
      ) {
        throw Error()
      }
      const body = await relay(
        url,
        address,
        AbortSignal.any([signal, AbortSignal.timeout(6800)]),
        limits,
        dep.request,
      )
      return await route.fulfill(body)
    } catch {
      await route.abort().catch(() => {})
    }
  })
}

async function snapshot(s: Session, employee = false) {
  const page = s.page
  ensure(page)
  if (s.site === 'demo') {
    const logged = await page.locator('section').isVisible()
    const rows = logged
      ? await page
        .locator('tbody tr')
        .evaluateAll((elements) => elements.map((r) => Array.from(r.cells, (c) => c.textContent)))
      : []
    return { kind: 'demo' as const, logged, rows }
  }
  const url = approved(page.url(), [new URL(s.site).origin])
  ensure(url, '页面离开允许范围，已结束会话。')
  if (employee && await page.locator(
    'input[type=password],input[autocomplete="one-time-code"],input[autocomplete^="cc-"]',
  ).count() > 0) {
    return { kind: 'web' as const, origin: url.origin, url: url.href,
      title: '', text: '', labels: [], takeover: true }
  }
  s.address = url.href
  const choices: Control[] = []
  const labels = []
  const controls = page.locator(
    'a[href],button[type=button],input[type=search],input[name=q]:not([type=password])',
  )
  for (const el of (await controls.elementHandles()).slice(0, 40)) {
    if (!(await el.isVisible()) || !(await el.isEnabled())) continue
    const info = await el.evaluate<ControlInfo>((e) => ({
      label: (e.getAttribute('aria-label') || e.innerText || e.getAttribute('placeholder') || '')
        .trim()
        .slice(0, 100),
      kind: e.localName === 'input' ? 'search' : 'click',
      href: e.localName === 'a' ? e.href : undefined,
      valid: e.localName !== 'input' || ['text', 'search'].includes(e.type),
    }))
    if (!info.valid || sensitive.test(info.label) || invalid.test(info.label)) continue
    if (info.href !== undefined && !approved(info.href, [url.origin])) continue
    if (!info.label && info.kind !== 'search') continue
    choices.push({ el, info })
    labels.push({ label: info.label || '搜索框', kind: info.kind, href: info.href })
    if (choices.length >= 12) break
  }
  await Promise.all((s.controls || []).map((c) => c.el.dispose().catch(() => {})))
  s.controls = choices
  const text = (await page.locator('body').innerText()).trim().slice(0, 8000)
  return {
    kind: 'web' as const,
    title: (await page.title()).slice(0, 120),
    origin: url.origin,
    url: url.href,
    labels,
    text,
  }
}
async function interact(s: Session, cmd: Interaction) {
  const p = s.page
  ensure(p)
  if (cmd.action === 'reload') {
    await p.reload({ waitUntil: 'domcontentloaded' })
  } else if (s.site === 'demo') {
    if (cmd.action === 'login') {
      await p.locator('#guest').fill('guest')
      await p.locator('#signin button').click()
      await p.locator('section').waitFor()
    } else {
      ensure(await p.locator('section').isVisible(), '请先登录演练账号。')
      if (cmd.action === 'query') {
        await p.locator('#keyword').fill(cmd.query)
        await p.locator('#search button').click()
        await p.locator('tbody[data-ready=yes]').waitFor({ state: 'attached' })
      } else if (cmd.action === 'upload') {
        await p.locator('input[type=file]').setInputFiles({
          name: 'sessions.csv',
          mimeType: 'text/csv',
          buffer: Buffer.from(cmd.text),
        })
        await p.waitForFunction((text) => sessionStorage.sheet === text, cmd.text)
      } else if (cmd.action === 'csv') {
        ensure(await p.locator('tbody tr').count(), '请先查询有余位的场次。')
        const [download] = await Promise.all([
          p.waitForEvent('download'),
          p.locator('#download').click(),
        ])
        try {
          ensure(download.suggestedFilename() === 'sessions.csv')
          const csv = await readDownload(download, 16384, s.lifecycle.signal)
          const view = await snapshot(s)
          ensure(
            view.kind === 'demo' && JSON.stringify(table(csv)) === JSON.stringify(view.rows),
            '下载内容与当前页面不一致。',
          )
          return { ...view, csv }
        } finally {
          await download.delete().catch(() => {})
        }
      } else ensure(false)
    }
  } else if (cmd.action !== 'read') {
    ensure(p.url() === s.address, '页面地址已变化，请重新打开。')
    ensure(cmd.action === 'click' || cmd.action === 'search')
    const control = s.controls?.[cmd.index]
    ensure(control && control.info.kind === cmd.action, '当前页面没有该操作。')
    const { el, info } = control
    ensure((await el.isEnabled()) && (await el.isVisible()), '页面控件已变化，请重新核对。')
    const matches = await el.evaluate(
      (e, old) =>
        (e.getAttribute('aria-label') || e.innerText || e.getAttribute('placeholder') || '')
            .trim()
            .slice(0, 100) === old.label &&
        (e.localName === 'a' ? e.href : undefined) === old.href &&
        (e.localName !== 'button' || e.type === 'button') &&
        (old.kind !== 'search' || ['text', 'search'].includes(e.type)),
      info,
    )
    ensure(matches, '页面控件已变化，请重新核对。')
    if (cmd.action === 'click') await el.click()
    else {
      await el.fill(cmd.query)
      await el.press('Enter')
    }
    await p.waitForLoadState('domcontentloaded')
  }
  return snapshot(s)
}
function validate(cmd: unknown): asserts cmd is BrowserCommand {
  ensure(record(cmd) && typeof cmd.action === 'string')
  if (cmd.action === 'status') return ensure(exact(cmd, ['action']))
  ensure(cmd.confirmed === true)
  if (cmd.action === 'open') {
    return ensure(exact(cmd, ['action', 'site', 'confirmed']) && typeof cmd.site === 'string')
  }
  const fields = ['session', 'action', 'confirmed']
  ensure(typeof cmd.session === 'string' && /^[a-f0-9]{48}$/.test(cmd.session))
  if (['query', 'search'].includes(cmd.action)) {
    ensure(allowedQuery(cmd.query) && cmd.query.trim(), '请填写简短、无敏感信息的搜索词。')
    fields.push('query')
  }
  if (['click', 'search'].includes(cmd.action)) {
    ensure(integer(cmd.index) && cmd.index >= 0 && cmd.index < 12)
    fields.push('index')
  }
  if (cmd.action === 'upload') {
    try {
      ensure(typeof cmd.text === 'string')
      table(cmd.text)
    } catch {
      throw new Problem('请提供有效的场次表。')
    }
    fields.push('text')
  }
  ensure(
    ['login', 'query', 'csv', 'upload', 'click', 'search', 'read', 'reload', 'close'].includes(
      cmd.action,
    ) && exact(cmd, fields),
  )
}
// A rejected launch has no browser handle. A rejected close is an unknown outcome.
export async function closeBrowser(launch?: Promise<Browser>): Promise<boolean> {
  const browser = await launch?.catch(() => undefined)
  if (!browser) return true
  try {
    await browser.close()
    return true
  } catch {
    return false
  }
}

class DynamicBrowserService {
  readonly #sessions = new Map<string, Session>()
  readonly #options: Required<DynamicOptions>
  #active = 0

  constructor(
    { env = process.env, load = engine, dns = resolve4, request = get, ttl = 180000 }:
      DynamicOptions,
  ) {
    this.#options = { env, load, dns, request, ttl }
  }

  async #dispose(s: Session) {
    if (!s.stopped) {
      s.stopped = true
      clearTimeout(s.timer)
      if (s.ticket) this.#sessions.delete(s.ticket)
      s.lifecycle.abort()
      // Cancellation may win the race while Playwright still starts a process.
      // Keep its slot until launch and disposal have both settled.
      try {
        return await closeBrowser(s.launch)
      } finally {
        this.#active--
      }
    }
    return true
  }
  async #start(s: Session, signal: AbortSignal, employee: boolean) {
    const { load, env, dns, request } = this.#options
    const { chromium, path } = load(env)
    // Playwright starts a temporary profile. No system browser data, host
    // credentials or inherited provider secrets are available to the page.
    const childEnv = Object.fromEntries(
      ['PATH', 'HOME', 'TMPDIR', 'LANG', 'DISPLAY', 'SystemRoot', 'TEMP', 'TMP'].flatMap((key) =>
        process.env[key] ? [[key, process.env[key]]] : []
      ),
    )
    let browser: Browser
    try {
      s.launch = chromium.launch({
        executablePath: path,
        headless: true,
        chromiumSandbox: true,
        env: childEnv,
        timeout: 12000,
        proxy: { server: 'http://127.0.0.1:1' },
        args: [
          '--host-resolver-rules=MAP * ~NOTFOUND',
          '--disable-quic',
          '--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
          '--proxy-bypass-list=<-loopback>',
        ],
      })
      browser = await s.launch
    } catch {
      throw new Problem('Chromium 启动失败。请检查本机浏览器路径和执行权限，或切换本页演练。')
    }
    if (signal.aborted || s.stopped) throw Error()
    const ctx = await browser.newContext({
      serviceWorkers: 'block',
      acceptDownloads: s.site === 'demo',
      permissions: [],
    })
    ctx.setDefaultTimeout(5200)
    await setupRoute(ctx, s.site, { env, dns, request }, s.lifecycle.signal)
    s.page = await ctx.newPage()
    ctx.on('page', (p) => {
      if (p !== s.page) p.close().catch(() => {})
    })
    s.page.on('dialog', (d) => d.dismiss().catch(() => {}))
    await s.page.goto(s.site === 'demo' ? demoURL : s.site, {
      waitUntil: 'domcontentloaded',
      timeout: 9800,
    })
    return snapshot(s, employee)
  }
  async handle(cmd: unknown, abort?: AbortSignal, employee = false) {
    const { load, env, ttl } = this.#options
    validate(cmd)
    if (cmd.action === 'status') {
      try {
        load(env)
        return { ready: true, origins: origins(env) }
      } catch (e) {
        return {
          ready: false,
          origins: [],
          reason: e instanceof Problem ? e.message : '本机未找到可用浏览器。',
        }
      }
    }
    ensure(!abort?.aborted, '本次操作已停止。')
    let s: Session
    const open = cmd.action === 'open'
    if (open) {
      ensure(
        cmd.site === 'demo' || approved(cmd.site, origins(env)),
        '仅允许演练站或明确配置的公开 HTTPS 地址。',
      )
      ensure(this.#active < 2, '浏览器会话已满，请清除旧会话后重试。')
      s = { site: cmd.site, lifecycle: new AbortController() }
      this.#active++
    } else {
      const activeSession = this.#sessions.get(cmd.session)
      ensure(activeSession, '会话已过期或已使用，请重新打开站点。')
      s = activeSession
      ensure(
        [
          'close',
          'reload',
          ...(s.site === 'demo'
            ? ['login', 'query', 'csv', 'upload']
            : ['click', 'search', 'read']),
        ].includes(cmd.action),
      )
      clearTimeout(s.timer)
      this.#sessions.delete(cmd.session)
      if (cmd.action === 'close') {
        const closed = await this.#dispose(s)
        ensure(closed, '无法确认浏览器已关闭，请本人核对。')
        return { closed: true }
      }
    }
    const timeout = AbortSignal.timeout(open ? 25000 : 12000)
    const signal = abort ? AbortSignal.any([timeout, abort]) : timeout
    let cancel: (() => void) | undefined
    try {
      const stopped = new Promise<never>((_, reject) => {
        cancel = () => reject(new Problem('浏览器已停止或等待超时，会话已关闭。'))
        signal.addEventListener('abort', cancel, { once: true })
      })
      const view = await Promise.race([open ? this.#start(s, signal, employee) : interact(s, cmd), stopped])
      signal.throwIfAborted()
      s.ticket = randomBytes(24).toString('hex')
      this.#sessions.set(s.ticket, s)
      s.timer = setTimeout(() => void this.#dispose(s), ttl)
      s.timer.unref()
      return { ...view, session: s.ticket }
    } catch (e) {
      ensure(await this.#dispose(s), '无法确认浏览器已关闭，请本人核对。')
      throw e instanceof Problem
        ? e
        : new Problem('浏览器未能完成操作，已关闭会话。请检查浏览器环境与站点后重新打开。')
    } finally {
      if (cancel) signal.removeEventListener('abort', cancel)
    }
  }
}

export function createDynamic(options: DynamicOptions = {}) {
  const service = new DynamicBrowserService(options)
  return service.handle.bind(service)
}
export const handleDynamic = createDynamic()
export async function selfTest(request = handleDynamic) {
  let session: string | undefined
  const step = async (
    action: string,
    fields: { site?: string; query?: string; text?: string } = {},
  ) => {
    const view = await request({
      action,
      confirmed: true,
      ...(session ? { session } : {}),
      ...fields,
    })
    session = 'session' in view ? view.session : undefined
    return view
  }
  try {
    const opened = await step('open', { site: 'demo' })
    ensure('logged' in opened && !opened.logged)
    await step('login')
    const reloaded = await step('reload')
    ensure('logged' in reloaded && reloaded.logged)
    await step('query', { query: '开放日' })
    const view = await step('csv')
    ensure('csv' in view && view.csv === initial)
    const original = view.csv
    const plus = head + '\n09:00,大厅,16\n13:00,工坊,9'
    await step('upload', { text: plus })
    await step('query', { query: '大厅' })
    const updated = await step('csv')
    ensure('csv' in updated && updated.csv === head + '\n09:00,大厅,16')
    await step('close')
    const reopened = await step('open', { site: 'demo' })
    ensure('logged' in reopened && !reopened.logged)
    return original
  } finally {
    if (session) await step('close').catch(() => {})
  }
}
if (
  process.argv[1] &&
  process.argv.includes('--self-test') &&
  import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href
) {
  try {
    await selfTest()
    console.log('✓ Playwright 动态演练通过，已核对登录、刷新、查询、CSV 上传下载及清除会话。')
  } catch (e) {
    console.error(e instanceof Problem ? e.message : '浏览器演练未通过。')
    process.exitCode = 1
  }
}

export { denied, engine, origins }
