import type { IncomingMessage, ServerResponse } from 'node:http'
import type { GatewaySettings } from '../application/gateway-ports.ts'
import { api } from '../../../shared/contracts/api.ts'
import { openError } from './open-errors.ts'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { allowsRequest, byteLimit } from './routes.ts'
import { readBounded } from './body.ts'

const maxActive = 32
const maxReserved = 64 * 1024 * 1024

function reject(res: ServerResponse, status: number, error: string) {
  const open = res.req?.url === api.openWork || res.req?.url === api.openApps
  if (open && status === 500) status = 503
  res.writeHead(status, {
    Connection: 'close',
    'Cache-Control': 'no-store',
    'Content-Type': 'application/json; charset=utf-8',
    ...(status === 503 ? { 'Retry-After': '1' } : {}),
  })
  res.end(JSON.stringify(open ? openError(status) : { error }))
}

export function httpListener(handler: (req: Request) => Promise<Response>, settings: GatewaySettings) {
  let active = 0
  let reserved = 0
  return async (req: IncomingMessage, res: ServerResponse) => {
    if (!req.url || !allowsRequest(req.method, req.url, settings.cloudOnly))
      return reject(res, 404, '接口不存在')
    // Node coalesces or discards duplicate credentials when building headers.
    if ((req.url === api.openWork || req.url === api.openApps) && (req.headersDistinct?.authorization?.length ?? 0) > 1)
      return reject(res, 403, '此请求未获授权。')
    const limit = byteLimit(req.url)
    if (!limit) return reject(res, 404, '接口不存在')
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
    let incoming: ReadableStream<Uint8Array> | undefined
    try {
      // Keep the socket writable for a 413 when iteration ends early. The
      // protocol handler consumes this stream once, after checking authority.
      incoming = ReadableStream.from(req.iterator({ destroyOnReturn: false }))
      if (req.method === 'GET' && (await readBounded(incoming, limit, abort.signal)) === null)
        return reject(res, 413, '资料太长，请精简后再试。')
      const fields = new Headers()
      for (const [name, value] of Object.entries(req.headers)) {
        if (value !== undefined) fields.set(name, String(value))
      }
      const init: RequestInit & { duplex: 'half' } = {
        method: req.method,
        headers: fields,
        signal: abort.signal,
        body: req.method === 'POST' ? incoming : undefined,
        duplex: 'half',
      }
      const request = new Request(settings.origin + req.url, init)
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
