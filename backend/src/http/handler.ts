import { record } from '../../../shared/contracts/agent-runtime.ts'
import type { ActionSet, GatewaySettings } from '../application/gateway-ports.ts'
import { api } from '../../../shared/contracts/api.ts'
import { validBearer } from '../application/open-work.ts'
import { openError, openStatus } from './open-errors.ts'
import { parseBounded } from '../../../shared/contracts/bytes.ts'
import { CommandError } from '../modules/runtime/commands.ts'
import { GenerationError } from '../application/model-provider.ts'
import { bindRoutes, type Policy, type Route } from './routes.ts'
import { readBounded } from './body.ts'
import { gatewayPage, publicSession } from './page.ts'

const headers = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
}
const error = (status: number, message: string) => Response.json({ error: message }, { status, headers })
const rejectOpen = (status: number) => Response.json(openError(status), { status, headers })
const cloudStatuses = new Set([400, 401, 403, 404, 409, 413, 429, 502, 503])

function deny(req: Request, audience: Policy['audience'], { origin, token, openWork }: GatewaySettings, authorizedApp: boolean) {
  const json = /^application\/json(?:\s*;|$)/i.test(req.headers.get('content-type') || '')
  if (audience === 'page') {
    if (
      !json ||
      !token ||
      req.headers.get('origin') !== origin ||
      req.headers.get('x-consors') !== token
    )
      return error(403, '页面授权已失效，请刷新后重新授权')
    return
  }
  const browser = ['origin', 'x-consors', 'sec-fetch-site'].some((key) => req.headers.has(key))
  if (audience === 'openApps') {
    if (browser || !authorizedApp) return rejectOpen(403)
    return json ? undefined : rejectOpen(400)
  }
  if (audience === 'openWork') {
    if (browser || !validBearer(openWork, req.headers.get('authorization'))) return rejectOpen(403)
    return json ? undefined : rejectOpen(400)
  }
  if (browser)
    return error(403, '此入口仅供工作节点或支付回调使用。')
  if (!json) return error(415, '请发送 JSON。')
}

function failure(route: Pick<Route, 'name' | 'fallback'>, caught: unknown) {
  const cause = record(caught) ? caught : {}
  const knownCloud = cause.name === 'CloudError' && typeof cause.status === 'number' &&
    cloudStatuses.has(cause.status) && typeof cause.message === 'string'
    ? { status: cause.status, message: cause.message } : undefined
  switch (route.name) {
    case 'worker':
    case 'webhook':
      return error(
        knownCloud?.status ?? 503,
        route.name === 'worker' ? '节点请求未完成。' : '支付回调未确认。',
      )
    case 'cloud':
      return knownCloud ? error(knownCloud.status, knownCloud.message) : error(503, '同步服务暂不可用')
    case 'duty':
      return cause.name === 'DutyError' && typeof cause.message === 'string'
        ? error(400, cause.message)
        : error(500, '任务记录不可用，请检查本地磁盘')
    case 'generate':
      if (caught instanceof GenerationError) {
        const cause = caught
        const status = { busy: 409, input: 400, provider: 502 }[cause.kind]
        if (status) return error(status, cause.message)
      }
      return error(502, '模型服务请求失败，请稍后重试。')
    default: {
      // The legacy tool adapters already produce localized validation errors.
      // Do not expose drivers' OS errors, paths or stack traces.
      const message = cause?.message
      const safe = typeof message === 'string' && !cause?.code && /^[^\r\n]{1,250}$/.test(message)
      return error(400, safe ? message : route.fallback || '操作未完成，请核对本机服务和执行环境。')
    }
  }
}

export function requestHandler(settings: GatewaySettings, html: string | null, actions: ActionSet,
  duty: boolean, cloud: boolean) {
  return new GatewayController(settings, html, actions, duty, cloud).handle
}

export class GatewayController {
  readonly handle: (request: Request) => Promise<Response>

  constructor(settings: GatewaySettings, html: string | null, { handlers, generating }: ActionSet,
    duty: boolean, cloud: boolean) {
    const { origin } = settings
    const runtime = !!handlers.agentRuntime
    const entries = !!handlers.harness
    const routes = bindRoutes(handlers, settings.cloudOnly)
    this.handle = async (req) => {
      const url = new URL(req.url)
      const reject = url.pathname === api.openWork || url.pathname === api.openApps ? rejectOpen : error
      if (url.origin !== origin || req.headers.get('host') !== url.host) return reject(403, '拒绝访问')
      if (url.search || url.hash) return reject(404, '接口不存在')
      if (req.method === 'GET' && url.pathname === '/') {
        if (html === null) return Response.json(publicSession(settings, duty, cloud, runtime, entries), { headers })
        return new Response(gatewayPage(html, settings, duty, cloud, runtime, entries), {
          headers: { ...headers, 'Content-Type': 'text/html; charset=utf-8' },
        })
      }
      const route = routes.get(url.pathname)
      if (req.method !== 'POST' || !route) return reject(404, '接口不存在')
      const grant = route.audience === 'openApps' ? settings.openApps?.authorize(req.headers.get('authorization')) : undefined
      const rejection = deny(req, route.audience, settings, !!grant)
      if (rejection) return rejection
      if (route.name === 'generate' && generating?.())
        return error(409, '已有模型任务执行中，请等它结束后再试')
      const raw = await readBounded(req.body, route.limit, req.signal)
      if (route.audience === 'page' && req.headers.get('x-consors') !== settings.token)
        return error(403, '服务配置已变化，请刷新后重新授权。')
      if (raw === null) return reject(413, route.audience === 'page' ? '资料太长' : '请求过大。')

      let command: unknown
      if (route.audience === 'webhook') {
        const signature = req.headers.get('stripe-signature')
        if (!signature || signature.length > 2048) return error(400, '缺少有效回调签名。')
        command = { raw, signature }
      } else {
        try {
          command = parseBounded(raw)
        } catch {
          return reject(400, route.audience === 'worker' ? '请检查节点请求。' : '请求格式有误')
        }
      }
      try {
        return Response.json(await route.run(command, req.signal, grant), { headers })
      } catch (cause) {
        if (route.name === 'openWork' || route.name === 'openApps') return rejectOpen(openStatus(cause))
        if (route.name === 'agentRuntime') {
          if (cause instanceof CommandError) return error(cause.status, cause.message)
          return failure({ name: record(command) && command.source === 'duty' ? 'duty' : 'harness' }, cause)
        }
        return failure(route, cause)
      }
    }
  }
}
