import { PreviewTickets } from './preview-tickets.ts'
import { types } from 'node:util'
import { createHash } from 'node:crypto'
import { deadline, discard } from '../../providers/response.ts'
import { parseBounded } from '../../../../shared/contracts/bytes.ts'
import { adaptersFor, checkAdapterInput, type LocalAdapter } from './local-adapters.ts'
import { type Environment, list as array, record as object } from './input.ts'

export type ToolTransport = (
  address: string,
  request: RequestInit & { body: string | undefined },
) => Promise<Response>
interface ConnectorMeta {
  id: string
  label: string
  type: 'web' | 'mcp' | 'app'
  origin: string
  key: string
  adapter?: LocalAdapter['adapter']
}
interface Connector {
  meta: ConnectorMeta
  url: string
  tools?: string[]
  headers: { authorization?: string }
}
type ApprovalItem = { connector: string; key: string; tool: string }
interface ToolCall {
  id: string
  key: string
  owner: string
  company: string
  tool: string
  input: Record<string, unknown>
  schema?: string
}
type ToolSpec = { name: string; description: string; inputSchema: Record<string, unknown> }
type Preparation = Pick<ConnectorMeta, 'origin' | 'label' | 'type' | 'adapter'> & { nonce: string }
type RunResult = { text: string; html?: boolean }
type ToolReply =
  | { connectors: ConnectorMeta[] }
  | { tools: ToolSpec[] }
  | { status: number }
  | Preparation
  | RunResult

// No URL, HTTP method, credentials or custom header ever comes from a save file
// or tool output. Only the local operator can set these in .env.local.
const digest = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex')
const tokens = new PreviewTickets(200, '待确认的请求太多，请稍后再试')
const code = (s: unknown): s is string => typeof s === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(s)
const toolName = (s: unknown): s is string =>
  typeof s === 'string' && /^[A-Za-z0-9_.-]{1,96}$/.test(s)
const only = (v: unknown, fields: string[]) =>
  object(v) && Object.keys(v).every((k) => fields.includes(k))
function check(ok: unknown, msg = '工具请求无效，请重新检查参数和授权'): asserts ok {
  if (!ok) throw new Error(msg)
}
function connectors(env: Environment, selected?: unknown): Connector[] {
  try {
    const list: unknown = JSON.parse(env.CONSORS_CONNECTORS?.trim() || '[]')
    check(
      array(list) && list.every(object) &&
        list.length <= 16 &&
        new Set(list.map((v) => v.id)).size === list.length,
    )
    const local = adaptersFor(env)
    check(!local.some((a) => list.some((v) => v.id === a.id)))
    // Resolving an installed tool should not depend on other connectors'
    // credentials. Still enforce the full registry's size and unique ids.
    const candidates = selected === undefined ? list : list.filter((c) => c.id === selected)
    const configured = candidates.map((v): Connector => {
      const { id, label, type, url, tools, tokenEnv } = v
      check(only(v, ['id', 'label', 'type', 'url', 'tools', 'tokenEnv']) && code(id))
      check(
        (type === 'web' || type === 'app' || type === 'mcp') &&
          typeof label === 'string' &&
          label.trim() &&
          label.length <= 50 &&
          !/[\x00-\x1f]/.test(label),
      )
      check(typeof url === 'string' && url.length <= 2048 && !/[?#\\\s]/.test(url))
      const endpoint = new URL(url)
      const local = ['localhost', '127.0.0.1', '[::1]'].includes(endpoint.hostname)
      check(
        !endpoint.username &&
          !endpoint.password &&
          endpoint.origin.length <= 300 &&
          (endpoint.protocol === 'https:' || (local && endpoint.protocol === 'http:')),
      )
      if (type === 'mcp') {
        check(
          array(tools) &&
            tools.length > 0 &&
            tools.length <= 32 &&
            tools.every(toolName) &&
            new Set(tools).size === tools.length,
        )
      } else check(tools === undefined)
      const headers: Connector['headers'] = {}
      if (tokenEnv !== undefined) {
        check(typeof tokenEnv === 'string' && /^CONSORS_TOOL_[A-Z0-9_]{1,64}$/.test(tokenEnv))
        check(typeof env[tokenEnv] === 'string' && /^[!-~]{1,4096}$/.test(env[tokenEnv]))
        headers.authorization = 'Bearer ' + env[tokenEnv]
      }
      const key = digest([id, type, label, endpoint.href, tools, tokenEnv])
      return {
        meta: { id, label, type, origin: endpoint.origin, key },
        url: endpoint.href,
        tools,
        headers,
      }
    })
    return [
      ...local.map(({ id, type, label, adapter, url, tools, headers }) => ({
        meta: {
          id,
          label,
          type,
          adapter,
          origin: new URL(url).origin,
          key: digest([id, type, adapter, url, tools]),
        },
        url,
        tools,
        headers,
      })),
      ...configured,
    ]
  } catch {
    throw Error('请检查 .env.local 中的 CONSORS_CONNECTORS、服务地址和密钥配置')
  }
}

function selectedConnector(env: Environment, id: unknown, key: unknown) {
  const conn = connectors(env, id).find((c) => c.meta.id === id && c.meta.key === key)
  check(conn, '连接配置已变更，请刷新目录并重新安装')
  return conn
}

// The binding is private to approval checks. Keep the public installation
// key independent of credentials, and keep this helper off the HTTP API.
export function mcpApproval(item: ApprovalItem, env: Environment = process.env) {
  const conn = selectedConnector(env, item.connector, item.key)
  check(conn.meta.type === 'mcp' && conn.tools?.includes(item.tool), '该 MCP 工具已不可用。')
  return {
    origin: conn.meta.origin,
    label: conn.meta.label,
    binding: digest([conn.meta.key, item.tool, conn.headers.authorization]),
  }
}

export function releasePreparation(nonce: string) {
  tokens.release(nonce)
}

function parse(s: string) {
  try {
    return parseBounded(new TextEncoder().encode(s))
  } catch {
    throw Error('工具服务未返回有效 JSON')
  }
}
const maxResponse = 262144
const interrupted = '已停止等待或服务超时，请先核对外部执行结果'
function checkHeader(res: Response, ok: unknown, message: string) {
  if (ok) return
  discard(res)
  throw Error(message)
}
async function read(res: Response, signal: AbortSignal, eventId?: number) {
  const declared = Number(res.headers.get('content-length')) || 0
  checkHeader(res, declared <= maxResponse, '响应超过 256 KiB')
  const body: ReadableStream<unknown> | null = res.body
  const reader = body?.getReader()
  if (!reader) return ''
  let size = 0,
    text = '',
    tail = ''
  const decoder = new TextDecoder()
  // An adapter can ignore the transport signal or leave cancel() pending.
  const cancel = () => void reader.cancel().catch(() => {})
  signal.addEventListener('abort', cancel, { once: true })
  try {
    check(!signal.aborted, interrupted)
    for (;;) {
      const part = await reader.read().catch(() => {
        check(!signal.aborted, interrupted)
        throw Error('读取外部响应失败，请先核对执行结果')
      })
      check(!signal.aborted, interrupted)
      const { done } = part
      let bytes: Uint8Array | Int8Array | Uint8ClampedArray | undefined
      if (!done) {
        const { value } = part
        check(
          types.isUint8Array(value) || types.isInt8Array(value) || types.isUint8ClampedArray(value),
          '工具响应字节无效',
        )
        bytes = value
        size += value.byteLength
      }
      check(size <= maxResponse, '响应超过 256 KiB')
      const chunk = decoder.decode(bytes, { stream: !done })
      text += chunk
      if (eventId !== undefined) {
        // Scan only new SSE bytes and the possible CRLF boundary. Repeatedly
        // splitting a large, unfinished event on every fragment is quadratic.
        if (!done && !/\r?\n\r?\n/.test(tail + chunk)) {
          tail = (tail + chunk).slice(-3)
          continue
        }
        const frames = text.split(/\r?\n\r?\n/)
        text = done ? '' : frames.pop() ?? ''
        tail = text.slice(-3)
        for (const frame of frames) {
          const payload = frame
            .split(/\r?\n/)
            .filter((s) => s.startsWith('data:'))
            .map((s) => s.slice(5).trimStart())
            .join('\n')
          if (payload) {
            const event = parse(payload)
            if (object(event) && event.id === eventId) return payload
          }
        }
      }
      if (done) return text
    }
  } finally {
    signal.removeEventListener('abort', cancel)
    cancel()
    reader.releaseLock()
  }
}
function safeArgs(value: unknown, depth = 0) {
  check(depth < 14, '参数嵌套层级过多')
  if (array(value)) value.forEach((v) => safeArgs(v, depth + 1))
  else if (object(value)) {
    for (const [k, v] of Object.entries(value)) {
      check(!['__proto__', 'constructor', 'prototype'].includes(k), '不支持该参数名')
      safeArgs(v, depth + 1)
    }
  } else {
    check(value === null || ['string', 'boolean'].includes(typeof value) || Number.isFinite(value))
  }
}
function contentType(res: Response) {
  return (res.headers.get('content-type')?.split(';')[0] ?? '').trim().toLowerCase()
}
// Some injected transports never settle on abort. Give back control even
// before headers arrive, and release any body they eventually produce.
async function receive(pending: Promise<Response>, signal: AbortSignal) {
  const stopped = Promise.withResolvers<never>()
  const abort = () => stopped.reject(Error(interrupted))
  if (signal.aborted) abort()
  else signal.addEventListener('abort', abort, { once: true })
  try {
    return await Promise.race([pending, stopped.promise])
  } catch (error) {
    if (signal.aborted) void pending.then(discard).catch(() => {})
    throw error
  } finally {
    signal.removeEventListener('abort', abort)
  }
}

function channel(
  connector: Connector,
  transport: ToolTransport,
  signal: AbortSignal,
  verify: () => void,
) {
  return async (body: object | undefined, headers: Record<string, string> = {}, probe = false) => {
    let denied = false
    try {
      signal.throwIfAborted()
      verify()
      const pending = transport(connector.url, {
        method: probe
          ? connector.meta.type === 'web' ? 'HEAD' : 'OPTIONS'
          : body === undefined
          ? 'GET'
          : 'POST',
        signal,
        redirect: 'error',
        credentials: 'omit',
        headers: {
          ...connector.headers,
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
          ...headers,
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      })
      const res = await receive(Promise.resolve(pending), signal)
      if (res.ok && !res.redirected && !signal.aborted) return res
      denied = res.status === 401 || res.status === 403
      discard(res)
      throw Error()
    } catch {
      if (signal.aborted) throw Error(interrupted)
      if (denied) throw Error('工具请求失败，凭据无效或权限不足，请先核对外部执行结果')
      throw Error('工具请求失败，请检查连接，核对结果后再重试')
    }
  }
}

async function mcp(
  send: ReturnType<typeof channel>,
  signal: AbortSignal,
  allowed: string[],
  inspect: (value: unknown) => void,
  tool?: string,
  input?: Record<string, unknown>,
  schema?: string,
) {
  const headers: Record<string, string> = { accept: 'application/json, text/event-stream' }
  let seq = 0
  async function rpc(
    method: 'notifications/initialized',
    params: object,
    notification: true,
  ): Promise<void>
  async function rpc(
    method: 'initialize' | 'tools/list' | 'tools/call',
    params: object,
  ): Promise<Record<string, unknown>>
  async function rpc(
    method: string,
    params: object,
    notification = false,
  ): Promise<void | Record<string, unknown>> {
    const id = notification ? undefined : ++seq
    const res = await send({ jsonrpc: '2.0', id, method, params }, headers)
    if (notification) {
      discard(res)
      return
    }
    if (method === 'initialize') {
      const session = res.headers.get('mcp-session-id')
      if (session) {
        checkHeader(res, /^[!-~]{1,512}$/.test(session), 'MCP 会话标识无效')
        headers['mcp-session-id'] = session
      }
    }
    const type = contentType(res)
    checkHeader(
      res,
      ['text/event-stream', 'application/json'].includes(type),
      '需要支持 Streamable HTTP 的 MCP 服务',
    )
    const response = parse(await read(res, signal, type === 'text/event-stream' ? id : undefined))
    check(
      object(response) && response.jsonrpc === '2.0' &&
        response.id === id &&
        !response.error &&
        object(response.result),
      'MCP 响应无效或工具拒绝了请求，请核对后再重试',
    )
    // Check before slicing descriptions or serializing structured output.
    if (method !== 'initialize') inspect(response.result)
    return response.result
  }
  const info = await rpc('initialize', {
    protocolVersion: '2025-06-18',
    capabilities: {},
    clientInfo: { name: 'Consors', version: '1.0' },
  })
  check(
    (info.protocolVersion === '2025-06-18' || info.protocolVersion === '2025-03-26') &&
      object(info.capabilities) && object(info.capabilities.tools),
    'MCP 服务未声明兼容的工具协议',
  )
  headers['mcp-protocol-version'] = info.protocolVersion
  await rpc('notifications/initialized', {}, true)
  const tools = new Map<string, ToolSpec>()
  const names = new Set<string>()
  const cursors = new Set<string>()
  let cursor: unknown
  for (let page = 0; page < 4; page++) {
    const result = await rpc('tools/list', cursor ? { cursor } : {})
    check(array(result.tools), 'MCP 目录无效')
    for (const spec of result.tools) {
      if (!object(spec) || typeof spec.name !== 'string' || !allowed.includes(spec.name)) continue
      check(!names.has(spec.name), 'MCP 目录中存在重名工具，请核对服务配置')
      names.add(spec.name)
      if (
        !object(spec.inputSchema) ||
        spec.inputSchema.type !== 'object' ||
        JSON.stringify(spec.inputSchema).length > 6000 ||
        JSON.stringify(spec.inputSchema, null, 2).length > 6000
      ) {
        continue
      }
      const description = String(spec.description || '')
        .trim()
        .replaceAll('\0', '')
        .slice(0, 360)
      tools.set(spec.name, { name: spec.name, description, inputSchema: spec.inputSchema })
    }
    cursor = result.nextCursor
    if (cursor === undefined || cursor === null || cursor === '') break
    // A later page can redefine a previously found, approved name.
    check(
      page < 3 && typeof cursor === 'string' && cursor.length <= 2048 && !cursors.has(cursor),
      'MCP 目录分页异常或超过四页，请缩小目录范围',
    )
    cursors.add(cursor)
  }
  if (!tool) return { tools: [...tools.values()] }
  check(input)
  const spec = tools.get(tool)
  check(spec, '该 MCP 工具已不可用，请刷新目录')
  if (schema !== undefined) {
    check(
      JSON.stringify(spec.inputSchema, null, 2) === schema,
      '工具参数格式已变更，请重新读取 MCP 目录并重新安装',
    )
  }
  const { required, properties, additionalProperties } = spec.inputSchema
  if (array(required)) {
    check(
      required.every((k) => typeof k === 'string' && Object.hasOwn(input, k)),
      '缺少工具必填参数',
    )
  }
  if (additionalProperties === false) {
    check(
      Object.keys(input).every((k) => Object.hasOwn(object(properties) ? properties : {}, k)),
      '工具参数包含未知字段',
    )
  }
  const result = await rpc('tools/call', { name: tool, arguments: input })
  check(!result.isError, 'MCP 工具执行报错，请先核对外部结果')
  const text = (array(result.content) ? result.content : [])
    .flatMap((v) => object(v) && v.type === 'text' && typeof v.text === 'string' ? [v.text] : [])
    .join('\n') ||
    (result.structuredContent ? JSON.stringify(result.structuredContent) : '')
  return { text: text || '工具已响应，未返回可显示的文字。' }
}

export function handleTools(
  data: ToolCall & { action: 'prepare' },
  signal?: AbortSignal,
  transport?: ToolTransport,
  env?: Environment,
): Promise<Preparation>
export function handleTools(
  data: ToolCall & { action: 'run'; nonce: string },
  signal?: AbortSignal,
  transport?: ToolTransport,
  env?: Environment,
): Promise<RunResult>
export function handleTools(
  data: unknown,
  signal?: AbortSignal,
  transport?: ToolTransport,
  env?: Environment,
): Promise<ToolReply>
export async function handleTools(
  data: unknown,
  signal?: AbortSignal,
  transport: ToolTransport = fetch,
  env: Environment = process.env,
): Promise<ToolReply> {
  check(object(data), '连接配置已变更，请刷新目录并重新安装')
  if (data.action === 'catalog') return { connectors: connectors(env).map((c) => c.meta) }
  const conn = selectedConnector(env, data.id, data.key)
  const timer = deadline(signal, 18000)
  try {
    check(!timer.signal.aborted, interrupted)
    return await request(data, conn, timer.signal, transport, env)
  } finally {
    timer.close()
  }
}

async function request(
  data: Record<string, unknown>,
  conn: Connector,
  signal: AbortSignal,
  transport: ToolTransport,
  env: Environment,
): Promise<ToolReply> {
  const { type, origin, adapter, id, key } = conn.meta
  const auth = conn.headers.authorization
  function verify() {
    const active = selectedConnector(env, id, key)
    check(active.headers.authorization === auth, '连接凭据已变更，请先核对外部执行结果')
  }
  const secret = auth && JSON.stringify(auth.slice('Bearer '.length)).slice(1, -1)
  function inspect(value: unknown) {
    if (
      secret &&
      (JSON.stringify(value).includes(secret) ||
        (object(value) && typeof value.text === 'string' && value.text.includes(secret)))
    ) {
      throw Error('服务响应包含凭据，已停止显示')
    }
  }
  function report<T>(value: T) {
    verify()
    inspect(value)
    return value
  }
  const send = channel(conn, transport, signal, verify)
  if (data.action === 'list') {
    check(
      type === 'mcp' && conn.tools && data.confirm === true &&
        only(data, ['action', 'id', 'key', 'confirm']),
    )
    return report(await mcp(send, signal, conn.tools, inspect))
  }
  if (data.action === 'probe') {
    check(type !== 'mcp' && data.confirm === true && only(data, ['action', 'id', 'key', 'confirm']))
    const res = await send(undefined, {}, true)
    discard(res)
    return { status: res.status }
  }
  check(
    only(data, ['action', 'id', 'key', 'tool', 'input', 'owner', 'company', 'nonce', 'schema']) &&
      code(data.owner) &&
      code(data.company),
  )
  const { input, tool, company, owner, schema } = data
  check(
    schema === undefined || (type === 'mcp' && typeof schema === 'string' && schema.length <= 6000),
  )
  check(typeof tool === 'string' && (type === 'mcp' ? conn.tools?.includes(tool) : tool === ''))
  check(
    object(input) && Buffer.byteLength(JSON.stringify(input)) <= 24000,
    '需要 24,000 字节以内的 JSON 对象',
  )
  safeArgs(input)
  if (adapter) checkAdapterInput(adapter, input)
  if (type === 'web') check(!Object.keys(input).length, '网页读取不接收额外参数')
  const now = Date.now()
  tokens.expire(now)
  const hash = digest([data.key, company, owner, tool, input, schema, conn.headers.authorization])
  if (data.action === 'prepare') {
    const { nonce } = tokens.issue(hash, now)
    return { nonce, origin, label: conn.meta.label, type, adapter }
  }
  check(
    data.action === 'run' && tokens.consumeMatching(data.nonce, hash),
    '确认已失效，请重新检查发送内容',
  )
  try {
    if (type === 'mcp') {
      // A slow handshake must not leave a mutable path to the approved input.
      check(conn.tools)
      const args = structuredClone(input)
      return report(await mcp(send, signal, conn.tools, inspect, tool, args, schema))
    }
    const res = await send(
      type === 'web' ? undefined : input,
      adapter ? { 'x-consors-workspace': digest(company) } : {},
    )
    const mime = contentType(res)
    checkHeader(
      res,
      ['application/json', 'text/plain', 'text/markdown', 'text/html', ''].includes(mime),
      '仅支持 HTML、文本和 JSON 响应',
    )
    const body = await read(res, signal)
    if (adapter) {
      const result = report(parse(body))
      check(
        object(result) && typeof result.text === 'string' && object(result.file) &&
          typeof result.file.name === 'string' &&
          result.file?.group === digest(company).slice(0, 24) &&
          /^[0-9a-f]{32}\.(?:ics|md)$/.test(result.file?.name) &&
          result.file?.sha256 === createHash('sha256').update(result.text).digest('hex'),
        '交付回执校验失败，请检查本机目录后再试',
      )
      return { ...result, text: result.text }
    }
    return report({
      text: body || '已收到服务的成功响应，没有返回正文。',
      html: mime === 'text/html',
    })
  } catch (err) {
    if (signal.aborted) throw Error('请求已中断，请先核对外部执行结果')
    throw err
  }
}
