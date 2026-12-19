import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { allowsRequest, byteLimit } from './routes.mjs'
import { readBounded } from './body.mjs'

const maxActive = 32
const maxReserved = 64 * 1024 * 1024

function reject(res, status, error) {
  res.writeHead(status, {
    Connection: 'close',
    'Cache-Control': 'no-store',
    'Content-Type': 'application/json; charset=utf-8',
    ...(status === 503 ? { 'Retry-After': '1' } : {}),
  })
  res.end(JSON.stringify({ error }))
}

export function httpListener(handler, settings) {
  let active = 0
  let reserved = 0
  return async (req, res) => {
    if (!allowsRequest(req.method, req.url, settings.cloudOnly))
      return reject(res, 404, '接口不存在')
    const limit = byteLimit(req.url)
    if (Number(req.headers['content-length']) > limit)
      return reject(res, 413, '资料太长，请精简后再试。')
    // Even a tiny cloud lookup can return a full snapshot. Reserve the route
    // budget through the last write and reject excess requests without queuing.
    if (active >= maxActive || reserved + limit > maxReserved)
      return reject(res, 503, '请求过多，请稍后再试。')
    active++
    reserved += limit
    const abort = new AbortController()
    const disconnect = () => {
      if (!res.writableFinished) abort.abort()
    }
    res.once('close', disconnect)
    let incoming
    try {
      // Keep the socket writable for a 413 when iteration ends early. The
      // protocol handler consumes this stream once, after checking authority.
      incoming = ReadableStream.from(req.iterator({ destroyOnReturn: false }))
      if (req.method === 'GET' && (await readBounded(incoming, limit, abort.signal)) === null)
        return reject(res, 413, '资料太长，请精简后再试。')
      const request = new Request(settings.origin + req.url, {
        method: req.method,
        headers: req.headers,
        signal: abort.signal,
        body: req.method === 'POST' ? incoming : undefined,
        duplex: 'half',
      })
      const response = await handler(request)
      if (abort.signal.aborted || res.destroyed) {
        void response.body?.cancel().catch(() => {})
        return
      }
      const headers = Object.fromEntries(response.headers)
      if (!req.readableEnded) headers.connection = 'close'
      res.writeHead(response.status, headers)
      if (response.body) {
        // Explicitly adapt the Web stream so abort cancels an outstanding pull
        // even when no more chunks arrive.
        const outgoing = Readable.fromWeb(response.body)
        await pipeline(outgoing, res, { signal: abort.signal })
      } else res.end()
    } catch {
      if (!res.destroyed && !res.headersSent) reject(res, 500, '服务暂不可用')
      else if (!res.destroyed) res.destroy()
    } finally {
      if (incoming && !incoming.locked) void incoming.cancel().catch(() => {})
      res.off('close', disconnect)
      active--
      reserved -= limit
    }
  }
}
