import type { Browser, Download } from './browser-port.ts'
import { type Environment, exact, record } from './input.ts'
// A user-operated, ephemeral browser for an explicitly trusted business origin.
// The API has no fields for cookies, passwords, selectors, JS or host paths.
import { randomBytes } from 'node:crypto'
import { resolve4 } from 'node:dns/promises'
import { isIPv4 } from 'node:net'
import { closeBrowser, denied, engine, origins, readDownload } from './browser.ts'

const ttl = 10 * 60 * 1000
const maxBytes = 64 * 1024
interface WindowSession {
  origin: string
  ticket: string
  state: 'empty' | 'pending' | 'ready' | 'invalid'
  csv?: string
  timer?: NodeJS.Timeout
  closed?: boolean
  launch?: Promise<Browser>
  closing?: Promise<boolean>
  download?: AbortController
}
type WindowOptions = {
  env?: Environment
  lookup?: (domain: string) => Promise<string[]>
  load?: typeof engine
  lifetime?: number
}
function check(ok: unknown, reason = '请重新核对站点和本次操作。'): asserts ok {
  if (!ok) throw new Error(reason)
}
function sameOrigin(raw: string, origin: string) {
  try {
    const url = new URL(raw)
    return url.origin === origin && url.protocol === 'https:' && !url.username && !url.password
  } catch {
    return false
  }
}
async function receive(item: Download, signal: AbortSignal) {
  if (!/\.csv$/i.test(item.suggestedFilename())) throw Error()
  const text = await readDownload(item, maxBytes, signal)
  if (
    !text.includes(',') ||
    !text.includes('\n') ||
    text.length > 30000 ||
    /[\x00-\x08\x0b\x0c\x0e-\x1f\u202a-\u202e\u2066-\u2069]/.test(text)
  ) {
    throw Error()
  }
  return text
}

class WindowService {
  readonly #options: Required<WindowOptions>
  #live: WindowSession | undefined

  constructor(
    { env = process.env, lookup = resolve4, load = engine, lifetime = ttl }: WindowOptions,
  ) {
    this.#options = { env, lookup, load, lifetime }
  }

  #dispose(s: WindowSession) {
    if (s.closing) return s.closing
    s.closed = true
    s.download?.abort()
    clearTimeout(s.timer)
    s.csv = undefined
    s.closing = closeBrowser(s.launch).finally(() => {
      if (this.#live === s) this.#live = undefined
    })
    return s.closing
  }
  async #open(s: WindowSession, signal?: AbortSignal) {
    const { lookup, load, env } = this.#options
    const domain = new URL(s.origin).hostname
    const ips = await lookup(domain)
    check(ips.length && ips.every((ip) => isIPv4(ip) && !denied.check(ip)))
    const { chromium, path } = load(env)
    check(!s.closed)
    s.launch = chromium.launch({
      executablePath: path,
      headless: false,
      chromiumSandbox: true,
      timeout: 15000,
      env: Object.fromEntries(
        ['PATH', 'TMPDIR', 'HOME', 'LANG', 'DISPLAY', 'TEMP', 'TMP', 'SystemRoot'].flatMap((k) =>
          process.env[k] ? [[k, process.env[k]]] : []
        ),
      ),
      args: [
        '--no-proxy-server',
        '--disable-quic',
        '--disable-background-networking',
        '--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
        '--host-resolver-rules=MAP ' + domain + ' ' + ips[0] + ', MAP * ~NOTFOUND',
      ],
    })
    const browser = await s.launch
    check(!s.closed && !signal?.aborted)
    browser.on('disconnected', () => void this.#dispose(s))
    const context = await browser.newContext({
      permissions: [],
      acceptDownloads: true,
      serviceWorkers: 'block',
    })
    await context.routeWebSocket('**/*', (socket) => socket.close())
    await context.route('**/*', (route) => {
      const url = route.request().url()
      return (sameOrigin(url, s.origin) ? route.continue() : route.abort()).catch(() => {})
    })
    const page = await context.newPage()
    context.on('page', (other) => {
      if (other !== page) void other.close().catch(() => {})
    })
    page.on('close', () => void this.#dispose(s))
    page.on('download', async (item) => {
      s.download?.abort()
      const active = new AbortController()
      s.download = active
      s.csv = undefined
      s.state = 'pending'
      try {
        check(!s.closed)
        const url = item.url()
        if (
          !sameOrigin(page.url(), s.origin) ||
          (!sameOrigin(url, s.origin) && !url.startsWith('blob:' + s.origin + '/'))
        ) {
          throw Error()
        }
        const text = await receive(item, active.signal)
        if (!active.signal.aborted) {
          s.csv = text
          s.state = 'ready'
        }
      } catch {
        if (!active.signal.aborted) {
          s.state = 'invalid'
          await item.cancel().catch(() => {})
        }
      } finally {
        if (s.download === active) s.download = undefined
        await item.delete().catch(() => {})
      }
    })
    await page.goto(s.origin + '/', { timeout: 15000, waitUntil: 'domcontentloaded' })
    check(!s.closed && !signal?.aborted && sameOrigin(page.url(), s.origin))
  }

  async handle(data: unknown, signal?: AbortSignal) {
    const { env, lifetime } = this.#options
    check(record(data) && data.action === 'window' && !signal?.aborted)
    if (data.op === 'list' || data.op === 'open') {
      let sites: string[]
      try {
        sites = origins({ CONSORS_DYNAMIC_ORIGINS: env.CONSORS_WINDOW_ORIGINS })
      } catch {
        throw Error('请在 CONSORS_WINDOW_ORIGINS 中填写可信的公开 HTTPS 源，使用英文逗号分隔。')
      }
      if (data.op === 'list') {
        check(exact(data, ['action', 'op']))
        return { sites }
      }
      check(
        data.confirmed === true &&
          exact(data, ['action', 'op', 'origin', 'confirmed']) &&
          typeof data.origin === 'string' && sites.includes(data.origin),
      )
      check(!this.#live, '已有专用窗口，请先关闭或等待会话结束。')
      const s: WindowSession = {
        origin: data.origin,
        ticket: randomBytes(24).toString('hex'),
        state: 'empty',
      }
      this.#live = s
      const abort = () => void this.#dispose(s)
      s.timer = setTimeout(abort, lifetime)
      s.timer.unref()
      signal?.addEventListener('abort', abort, { once: true })
      try {
        await this.#open(s, signal)
        return { ticket: s.ticket }
      } catch {
        check(await this.#dispose(s), '无法确认专用窗口已关闭，请本人核对。')
        throw Error('专用窗口未打开。请检查站点、公开网络、桌面环境和本机浏览器。')
      } finally {
        signal?.removeEventListener('abort', abort)
      }
    }
    check(
      exact(data, ['action', 'op', 'ticket', 'confirmed']) &&
        data.confirmed === true &&
        (data.op === 'close' || data.op === 'receive'),
    )
    const s = this.#live
    check(s && !s.closed && data.ticket === s.ticket, '窗口已关闭或已超时，请重新打开。')
    if (data.op === 'close') {
      check(await this.#dispose(s), '无法确认专用窗口已关闭，请本人核对。')
      return { closed: true }
    }
    check(
      s.state !== 'invalid',
      '仅支持同源 UTF-8 CSV，最多 64 KiB、30,000 字。请在专用窗口重新下载。',
    )
    check(s.csv, '尚未收到完整表格。请在专用窗口下载 CSV，完成后再读取。')
    const text = s.csv
    s.csv = undefined
    s.state = 'empty'
    return { text }
  }
}

export function createWindow(options: WindowOptions = {}) {
  const service = new WindowService(options)
  return service.handle.bind(service)
}
export const handleWindow = createWindow()
