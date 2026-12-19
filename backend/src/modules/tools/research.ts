import { type Environment, record } from './input.ts'
// Only a fixed, operator-approved, public HTTPS origin can receive an anonymous GET.
// Network dependencies are injectable in tests. They never come from the HTTP body.
import { resolve4 } from 'node:dns/promises'
import { get } from 'node:https'
import { BlockList, isIPv4 } from 'node:net'

const excluded = new BlockList()
for (
  const [network, bits] of [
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
  excluded.addSubnet(network, bits)
}

function check(ok: unknown, message = '请核对本次网页读取的地址和授权。'): asserts ok {
  if (!ok) throw Error(message)
}

function publicUrl(raw: unknown) {
  check(
    typeof raw === 'string' &&
      raw.length <= 2048 &&
      /^https:\/\/[a-z0-9.-]+(?:\/|\?|$)/i.test(raw) &&
      !/[\x00-\x20\x7f\\#]/.test(raw),
  )
  const url = new URL(raw)
  check(
    url.protocol === 'https:' &&
      !url.username &&
      !url.password &&
      !url.port &&
      url.hostname.length <= 253 &&
      /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(url.hostname) &&
      !/\.(?:local|invalid|test|example|internal|localhost|onion)$/.test(url.hostname),
  )
  return url
}

function configured(env: Environment) {
  try {
    const raw = env.CONSORS_BROWSER_ORIGINS?.trim()
    if (!raw) return []
    const list = raw.split(',')
    check(list.length <= 16)
    return [
      ...new Set(
        list.map((item) => {
          const url = publicUrl(item.trim())
          check([url.origin, url.origin + '/'].includes(item.trim()))
          return url.origin
        }),
      ),
    ]
  } catch {
    throw Error('请核对 CONSORS_BROWSER_ORIGINS。仅支持逗号分隔的公开 HTTPS 源，不带路径或端口。')
  }
}

function approved(raw: unknown, origins: string[]) {
  try {
    const url = publicUrl(raw)
    check(origins.includes(url.origin) && url.href.length <= 2048)
    // Reject credential-bearing links and arbitrary form fields.
    const path = decodeURIComponent(url.pathname)
    check(
      !/[\x00-\x1f\\?#@]|(?:token|password|secret|session|api[_-]?key|authorization)/i.test(path),
    )
    const seen = new Set<string>()
    for (const [key, value] of url.searchParams) {
      check(/^(q|s|query|search|keywords?|lang|page|p)$/.test(key) && !seen.has(key))
      check(
        value.trim() &&
          value.length <= 120 &&
          !/[\x00-\x1f\x7f@]|(?:bearer\s|password=|secret=|token=|api[_-]?key=)/i.test(value),
      )
      seen.add(key)
    }
    return url
  } catch {
    throw Error('网址不在允许范围内，或含有不支持的参数。请只使用获准的公开页面和普通搜索词。')
  }
}

const maxBytes = 512 * 1024

function read(url: URL, address: string, signal: AbortSignal, request: typeof get) {
  return new Promise<{ url: string; kind: 'html' | 'text'; body: string }>((resolve, reject) => {
    // Connect only to the checked numeric address. TLS and Host use the approved server name.
    const options = {
      hostname: address,
      port: 443,
      servername: url.hostname,
      rejectUnauthorized: true,
      agent: false as const,
      path: url.pathname + url.search,
      signal,
      headers: {
        Host: url.hostname,
        Accept: 'text/html, text/plain',
        'Accept-Encoding': 'identity',
        'User-Agent': 'Consors/1.0 (manual page research)',
      },
    }
    const failed = () => reject(Error('网页读取失败，请核对网络及站点证书。'))
    request(options, (res) => {
      const stop = (message: string) => {
        reject(Error(message))
        res.destroy()
      }
      res.on('error', failed)
      if (res.statusCode !== 200) return stop('网页未返回 HTTP 200，不跟随重定向或登录。')
      const mime = res.headers['content-type'] || ''
      if (
        !/^text\/(html|plain)(?:\s*;\s*charset\s*=\s*"?(?:utf-?8|us-ascii)"?)?\s*$/i.test(mime) ||
        (res.headers['content-encoding'] || 'identity') !== 'identity'
      ) {
        return stop('仅支持未压缩的 UTF-8 HTML 或纯文本页面。')
      }
      const large = '网页超过 512 KiB，请选用更小的静态页面。'
      if (Number(res.headers['content-length']) > maxBytes) return stop(large)
      let length = 0
      const chunks: Buffer[] = []
      res.on('data', (chunk: Buffer) => {
        length += chunk.length
        if (length > maxBytes) return stop(large)
        chunks.push(chunk)
      })
      res.on('end', () => {
        if (!res.complete) return failed()
        try {
          const body = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks))
          resolve({ url: url.href, kind: /^text\/html/i.test(mime) ? 'html' : 'text', body })
        } catch {
          stop('网页不是有效的 UTF-8 文本。')
        }
      })
    }).on('error', failed)
  })
}

export async function handleBrowser(
  data: unknown,
  signal?: AbortSignal,
  { env = process.env, dns = resolve4, request = get }: {
    env?: Environment
    dns?: (host: string) => Promise<string[]>
    request?: typeof get
  } = {},
) {
  check(record(data))
  const origins = configured(env)
  if (data.action === 'origins' && Object.keys(data).length === 1) return { origins }
  check(
    data.action === 'read' &&
      data.confirmed === true &&
      Object.keys(data).length === 3 &&
      Object.hasOwn(data, 'url'),
  )
  const url = approved(data.url, origins)
  const timeout = AbortSignal.timeout(12000)
  const active = signal ? AbortSignal.any([signal, timeout]) : timeout
  let cancel: (() => void) | undefined
  try {
    active.throwIfAborted()
    const aborted = new Promise<never>((_, reject) => {
      cancel = () => reject(Error('停止'))
      active.addEventListener('abort', cancel, { once: true })
    })
    const addresses = await Promise.race([dns(url.hostname).catch(() => []), aborted])
    active.throwIfAborted()
    check(
      addresses[0] && addresses.every((a) => isIPv4(a) && !excluded.check(a)),
      '无法确认公开 IPv4 地址，已停止读取。',
    )
    return await Promise.race([read(url, addresses[0], active, request), aborted])
  } catch (e) {
    if (active.aborted) throw Error('已停止或读取超时，不会自动重试。')
    throw e
  } finally {
    if (cancel) active.removeEventListener('abort', cancel)
  }
}
