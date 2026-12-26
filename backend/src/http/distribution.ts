import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { pipeline } from 'node:stream/promises'
import type { Distribution, State } from '../modules/distribution/service.ts'
import { assets, targets, type Asset, type Publication } from '../modules/distribution/protocol.ts'

function fields(state: State) {
  if (state.status !== 'ready') return { hide: 'hidden', show: '', file: '', size: '', version: '', digest: '' }
  const { installer, version, build } = state.item
  return { hide: '', show: 'hidden', file: installer.name, size: (installer.size / 1048576).toFixed(1) + ' MiB',
    version: 'v' + version + ' · 构建 ' + build, digest: installer.sha256 }
}

// Only validated version digits, fixed names, hex digests and local strings
// are interpolated. No request header or arbitrary release text enters HTML.
function render(template: string, states: State[]) {
  for (const state of states) {
    const prefix = state.target === 'darwin-arm64' ? 'mac' : 'win'
    for (const [field, value] of Object.entries(fields(state)))
      template = template.replaceAll('{{' + prefix + '.' + field + '}}', value)
  }
  return template
}

function range(header: string | undefined, size: number) {
  if (header === undefined) return { start: 0, end: size - 1 }
  const match = /^bytes=(\d{0,12})-(\d{0,12})$/.exec(header)
  if (!match || !(match[1] || match[2])) return
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]))
  const end = match[1] && match[2] ? Math.min(size - 1, Number(match[2])) : size - 1
  if (start <= end) return { start, end }
}

async function sendFile(service: Distribution, req: IncomingMessage, res: ServerResponse,
  item: Publication, asset: Asset) {
  const section = range(req.headers.range, asset.size)
  res.setHeader('Accept-Ranges', 'bytes')
  if (!section) {
    res.writeHead(416, { 'Content-Range': 'bytes */' + asset.size }).end()
    return
  }
  const file = await service.download(item, asset)
  try {
    if (res.destroyed) return
    const { start, end } = section
    if (req.headers.range !== undefined)
      res.setHeader('Content-Range', 'bytes ' + start + '-' + end + '/' + asset.size)
    res.writeHead(req.headers.range === undefined ? 200 : 206, {
      'Content-Type': 'application/octet-stream', 'Content-Length': end - start + 1,
      'Content-Disposition': 'attachment; filename="' + asset.name + '"',
    })
    if (req.method === 'HEAD') res.end()
    else await pipeline(file.createReadStream({ start, end }), res)
  } finally { await file.close() }
}

async function handle(service: Distribution, page: string, prefix: string, req: IncomingMessage, res: ServerResponse) {
  const send = (status: number, body = '', type = 'text/plain; charset=utf-8') => {
    res.writeHead(status, { 'Content-Type': type, 'Content-Length': Buffer.byteLength(body) })
    res.end(req.method === 'HEAD' ? undefined : body)
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD')
    return send(405)
  }
  if (!req.url?.startsWith(prefix)) return send(404)
  const name = req.url.slice(prefix.length)
  if (!name || name === 'readyz' || name === 'SHA256SUMS') {
    const states = await Promise.all(targets.map(target => service.state(target)))
    if (name === 'readyz') {
      const health = states.map(state => ({ target: state.target, status: state.status,
        expires: state.status === 'ready' ? state.item.expires : undefined }))
      return send(states.every(s => s.status === 'ready') ? 200 : 503, JSON.stringify(health), 'application/json')
    }
    const status = states.some(s => s.status === 'ready') ? 200 : 503
    if (!name) return send(status, render(page, states), 'text/html; charset=utf-8')
    return send(status, states.flatMap(s => s.status === 'ready' ? assets(s.item) : [])
      .map(a => a.sha256 + '  ' + a.name + '\n').join(''))
  }
  const target = targets.find(t => name === t + '.json' || name === t + '.distribution.json' ||
    (name.startsWith('Consors-' + t + '-') && /^Consors-[a-z0-9-]+-\d{1,5}\.\d{1,5}\.\d{1,5}-\d{1,5}\.(zip|exe|dmg)$/.test(name)))
  if (!target) return send(404)
  const state = await service.state(target)
  if (state.status !== 'ready') return send(503)
  const { item } = state
  if (name === target + '.json') return send(200, item.manifest.toString('utf8'), 'application/json')
  if (name === target + '.distribution.json') return send(200, item.receipt.toString('utf8'), 'application/json')
  const asset = assets(item).find(asset => asset.name === name)
  if (!asset) return send(404)
  await sendFile(service, req, res, item, asset)
}

export function distributionServer(service: Distribution, page: string, base: string) {
  const prefix = new URL(base).pathname
  let pending = 0
  const server = createServer({ headersTimeout: 10000, requestTimeout: 15000, keepAliveTimeout: 5000 },
    (req, res) => {
      res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
      res.setHeader('Cache-Control', 'no-store, no-transform')
      res.setHeader('X-Content-Type-Options', 'nosniff')
      res.setHeader('Referrer-Policy', 'no-referrer')
      if (pending >= 16) {
        res.writeHead(503, { 'Retry-After': '10', Connection: 'close' }).end()
        return
      }
      pending++
      const deadline = setTimeout(() => res.destroy(), 180000).unref()
      void handle(service, page, prefix, req, res).catch(() => {
        if (res.headersSent) res.destroy()
        else res.writeHead(503).end()
      }).finally(() => { clearTimeout(deadline); pending-- })
    })
  server.maxConnections = 64
  server.setTimeout(30000)
  return server
}
