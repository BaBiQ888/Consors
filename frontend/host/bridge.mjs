// The web process owns presentation. Send only approved JSON requests to a fixed
// loopback service. Identity for workers, SDKs and billing callbacks never uses this bridge.
import { request } from 'node:http'
import { parseBounded, readBounded } from '../../shared/dist/contracts/bytes.js'
import { api } from '../../shared/dist/contracts/api.js'
import { renderPage } from '../../shared/dist/contracts/session.js'
const sessionLimit = 256 * 1024
const routes = new Set(Object.values(api).filter((p) => p !== api.worker && p !== api.webhook && p !== api.openWork && p !== api.openApps))
const safe = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Resource-Policy': 'same-origin',
}
export function ports(env) {
  const read = (value, fallback) => {
    const n = Number(value || fallback)
    if (!Number.isInteger(n) || n < 1024 || n > 65535) throw Error('本机端口无效')
    return n
  }
  const web = read(env.CONSORS_PORT, 4399)
  const api = read(env.CONSORS_API_PORT, 4398)
  if (web === api) throw Error('网页和 API 需要使用不同端口')
  return { web, api }
}
export function webHandler(html, config) {
  const loadPage = typeof html === 'function' ? html : () => html
  const host = '127.0.0.1:' + config.web
  const target = 'http://127.0.0.1:' + config.api
  let active = 0
  return (req, res) => {
    const send = (status, body, type = 'application/json') => {
      if (res.destroyed || res.writableEnded) return
      if (res.headersSent) {
        res.destroy()
        return
      }
      if (!req.complete) res.shouldKeepAlive = false
      res.writeHead(status, { ...safe, 'Content-Type': type + '; charset=utf-8' })
      res.end(body)
    }
    const fail = (status, error) => send(status, JSON.stringify({ error }))
    const page = req.method === 'GET' && req.url === '/'
    const origin = 'http://' + host
    if (req.headers.host !== host || (req.headers.origin && req.headers.origin !== origin))
      return fail(403, '请求来源无效')
    if (!page && !(req.method === 'POST' && routes.has(req.url))) return fail(404, '接口不存在')
    const headers = {}
    if (!page) {
      if (req.headers.origin !== origin || !req.headers['x-consors'])
        return fail(403, '缺少页面凭据')
      if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || ''))
        return fail(415, '请发送 JSON')
      if (req.headers['content-length']) headers['content-length'] = req.headers['content-length']
      headers.origin = target
      headers['content-type'] = 'application/json'
      headers['x-consors'] = req.headers['x-consors']
    }
    if (active >= 32) {
      res.setHeader('Retry-After', '1')
      return fail(503, '请求过多，请稍后再试。')
    }
    const unavailable = () =>
      fail(
        503,
        page ? 'API 尚未就绪，请启动后刷新页面。' : '服务连接中断，操作结果未知，请先核对记录。',
      )
    const upstream = request(
      target + req.url,
      { method: req.method, headers, agent: false },
      async (response) => {
        response.once('error', unavailable)
        if (
          res.destroyed ||
          res.writableEnded ||
          response.headers['content-type']?.split(';')[0] !== 'application/json' ||
          (page &&
            (response.statusCode !== 200 ||
              Number(response.headers['content-length']) > sessionLimit))
        ) {
          response.destroy()
          unavailable()
          return
        }
        if (!page) {
          if (!req.complete) res.shouldKeepAlive = false
          if (response.headers['retry-after'] === '1') res.setHeader('Retry-After', '1')
          res.writeHead(response.statusCode, {
            ...safe,
            'Content-Type': 'application/json; charset=utf-8',
          })
          response.pipe(res)
          return
        }
        try {
          const bytes = await readBounded(ReadableStream.from(response), sessionLimit)
          if (!bytes || res.writableEnded || res.destroyed) throw Error()
          const session = parseBounded(bytes)
          if (
            !/^[a-f0-9]{48}$/.test(session.token) ||
            session.duty !== true ||
            session.cloud !== true
          )
            throw Error()
          const template = await loadPage()
          if (!res.destroyed && !res.writableEnded)
            send(200, renderPage(template, session), 'text/html')
        } catch {
          response.destroy()
          unavailable()
        }
      },
    )
    active++
    // A wall-clock deadline also catches a peer that keeps sending tiny chunks.
    const timer = setTimeout(
      () => {
        upstream.destroy()
        unavailable()
      },
      page ? 5000 : 180000,
    ).unref()
    const disconnect = () => upstream.destroy()
    upstream.once('error', unavailable)
    req.once('error', disconnect)
    res.once('close', () => {
      clearTimeout(timer)
      req.off('error', disconnect)
      req.unpipe(upstream)
      upstream.destroy()
      active--
    })
    if (page) upstream.end()
    else req.pipe(upstream)
  }
}
