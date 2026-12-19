import { type Environment, errorCode, list, record } from './input.ts'
// Optional loopback adapters. Each runs behind its own in-memory bearer token.
// The office server is the only client. The browser never receives a token,
// arbitrary file operations, or a route that can read prior deliveries.
import { createHash, randomBytes } from 'node:crypto'
import { createServer } from 'node:http'
import { link, lstat, mkdir, readFile, unlink, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'

type ChecklistInput = { text: string }
type DeliveryInput = { title: string; body: string }
type CalendarInput = DeliveryInput & { day: string }
type AdapterInput = { checklist: ChecklistInput; archive: DeliveryInput; calendar: CalendarInput }
export interface LocalAdapter {
  adapter: keyof AdapterInput
  id: string
  label: string
  type: 'mcp' | 'app'
  headers: { authorization: string }
  tools?: string[]
  url: string
}
const bindings = new WeakMap<Environment, LocalAdapter[]>()
export const adaptersFor = (env: Environment) => bindings.get(env) ?? []
// Only the server bootstrap transfers its already bound loopback endpoints
// to the private office worker. No endpoint is supplied by a browser request.
export function bindLocalAdapters(env: Environment, endpoints: LocalAdapter[]) {
  if (bindings.has(env)) throw Error('本机工具已绑定。')
  bindings.set(env, endpoints)
}
const digest = (value: string) => createHash('sha256').update(value).digest('hex')
const definitions = [
  ['checklist', 'consors-checklist', '核对行动项', 'mcp'],
  ['archive', 'consors-archive', '归档交付稿', 'app'],
  ['calendar', 'consors-calendar', '生成日历文件', 'app'],
] as const
const checklistTool = {
  name: 'review_checklist',
  description: '按行核查 Markdown 待办的负责人和期限。只读取本次文字，不保存资料。',
  inputSchema: {
    type: 'object',
    required: ['text'],
    properties: {
      text: {
        type: 'string',
        description: '每行一条待办，可用 - [ ] 或 - [x] 标记。',
        minLength: 1,
        maxLength: 12000,
      },
    },
    additionalProperties: false,
  },
}

function field(value: unknown, max: number): value is string {
  return (
    typeof value === 'string' &&
    !!value.trim() &&
    value.length <= max &&
    !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value) &&
    value.isWellFormed()
  )
}
function validDay(value: unknown): value is string {
  if (typeof value !== 'string' || !/^(19|20|21)\d{2}-\d{2}-\d{2}$/.test(value)) return false
  const d = new Date(value + 'T00:00:00Z')
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === value
}
export function checkAdapterInput<K extends keyof AdapterInput>(
  kind: K,
  input: unknown,
): asserts input is AdapterInput[K] {
  if (!record(input)) throw Error('请输入 JSON 对象')
  const keys = Object.keys(input)
  if (kind === 'checklist') {
    if (
      keys.length !== 1 || !field(input.text, 12000) || input.text.split(/\r\n?|\n/).length > 300
    ) {
      throw Error('核对行动项只接收 text，最多 300 行、12,000 字。')
    }
    return
  }
  if (!field(input.title, 100) || /[\r\n\t]/.test(input.title) || !field(input.body, 12000)) {
    throw Error('请提供单行 title 和 body，分别不超过 100 和 12,000 字。')
  }
  if (kind === 'calendar' && !validDay(input.day)) {
    throw Error('请按 YYYY-MM-DD 填写有效的日程日期 day。')
  }
  if (!['calendar', 'archive'].includes(kind) || keys.length !== (kind === 'calendar' ? 3 : 2)) {
    throw Error('请移除示例以外的字段。')
  }
}

function checklist({ text }: ChecklistInput) {
  const lines = text.split(/\r\n?|\n/)
  const findings: string[] = []
  let done = 0,
    pending = 0
  lines.forEach((raw, i) => {
    const line = raw.trim()
    if (!line || /^#{1,6}\s/.test(line)) return
    if (/^([-*+]\s*)?\[[xX]\]/.test(line)) {
      done++
      return
    }
    pending++
    const missing = []
    if (!/(?:负责(?:人)?|经办|承办|指派|@\S)/.test(line)) missing.push('负责人')
    if (
      !/(?:周|星期)[一二三四五六日天]|[今明后]天|月底|\d{1,2}[月日号点时]|\d{1,2}[-/:]\d{1,2}/.test(
        line,
      )
    ) {
      missing.push('期限')
    }
    if (missing.length) {
      findings.push(
        '- 第 ' + (i + 1) + ' 行 · 待核对' + missing.join('和') + ' · ' + line.slice(0, 160),
      )
    }
  })
  return [
    '# 行动项核查',
    '',
    '未完成 ' + pending + ' 项，已完成 ' + done + ' 项，需核对 ' + findings.length + ' 项。',
    '',
    ...findings,
    '',
    '按关键词检查负责人和日期，请对照原始记录复核。',
  ].join('\n')
}

function rpc(body: unknown) {
  if (!record(body)) throw Error()
  const { jsonrpc, id, method, params } = body
  if (jsonrpc !== '2.0') throw Error()
  if (method === 'notifications/initialized' && id === undefined) return null
  if (!Number.isInteger(id)) throw Error()
  const ok = (result: object) => ({ jsonrpc, id, result })
  if (method === 'initialize') {
    if (
      !record(params) ||
      (params.protocolVersion !== '2025-06-18' && params.protocolVersion !== '2025-03-26')
    ) throw Error()
    return ok({
      protocolVersion: params.protocolVersion,
      capabilities: { tools: {} },
      serverInfo: { name: 'consors-checklist', version: '1.0.0' },
    })
  }
  if (method === 'tools/list') return ok({ tools: [checklistTool] })
  if (method === 'tools/call' && record(params) && params.name === checklistTool.name) {
    try {
      checkAdapterInput('checklist', params.arguments)
      return ok({ content: [{ type: 'text', text: checklist(params.arguments) }] })
    } catch {
      return { jsonrpc, id, error: { code: -32602, message: 'Invalid checklist input' } }
    }
  }
  return { jsonrpc, id, error: { code: -32601, message: 'Method not found' } }
}

// Escape user data before folding to 75 octets, preserving UTF-8 boundaries.
// No attendees, organizer, alarm, executable action or automatic import.
function calendar({ title, body, day }: CalendarInput, uid: string, stamp: string) {
  const escape = (s: string) =>
    s
      .replace(/\\/g, '\\\\')
      .replace(/\r\n?|\n/g, '\\n')
      .replace(/[;,]/g, (c) => '\\' + c)
  const fold = (line: string) => {
    const parts = []
    let buffer = '',
      size = 0
    for (const char of line) {
      const bytes = Buffer.byteLength(char)
      if (size + bytes > 75) {
        parts.push(buffer)
        buffer = ' '
        size = 1
      }
      buffer += char
      size += bytes
    }
    return [...parts, buffer].join('\r\n')
  }
  const end = new Date(Date.parse(day + 'T00:00:00Z') + 86400000).toISOString().slice(0, 10)
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Consors//Review//ZH',
    'BEGIN:VEVENT',
    'UID:' + uid + '@consors.local',
    'DTSTAMP:' + stamp,
    'DTSTART;VALUE=DATE:' + day.replaceAll('-', ''),
    'DTEND;VALUE=DATE:' + end.replaceAll('-', ''),
    'SUMMARY:' + escape(title),
    'DESCRIPTION:' + escape(body),
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ]
    .map(fold)
    .join('\r\n')
}

async function ensureFolder(dir: string) {
  await mkdir(dir, { recursive: true, mode: 0o700 })
  if (!(await lstat(dir)).isDirectory()) throw Error()
}

function checkedDay(input: DeliveryInput | CalendarInput) {
  if (!('day' in input) || !validDay(input.day)) throw Error()
  return input.day
}

async function deliver(
  root: string,
  workspace: unknown,
  kind: 'calendar' | 'archive',
  input: unknown,
) {
  checkAdapterInput(kind, input)
  if (typeof workspace !== 'string' || !/^[a-f0-9]{64}$/.test(workspace)) throw Error()
  const id = digest(
    JSON.stringify([
      workspace,
      kind,
      input.title,
      input.body,
      'day' in input ? input.day : undefined,
    ]),
  )
  const group = workspace.slice(0, 24)
  const name = id.slice(0, 32) + (kind === 'archive' ? '.md' : '.ics')
  const folder = join(root, group)
  const file = join(folder, name)
  await ensureFolder(root)
  await ensureFolder(folder)
  const format = (stamp: string) =>
    kind === 'archive'
      ? '# ' + input.title + '\n\n' + input.body + '\n'
      : calendar({ ...input, day: checkedDay(input) }, id, stamp)
  const stamp = new Date()
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}Z$/, 'Z')
  // Retries can verify an existing delivery without writing even a temporary copy.
  let info = await lstat(file).catch((error: unknown) => {
    if (errorCode(error) !== 'ENOENT') throw error
  })
  let duplicate = !!info
  if (!info) {
    const temp = join(folder, '.' + randomBytes(16).toString('hex'))
    // Only the hard link publishes a complete file. A concurrent first delivery
    // can still win after the existence check, so never overwrite it.
    await writeFile(temp, format(stamp), { flag: 'wx', mode: 0o600 })
    try {
      await link(temp, file)
    } catch (error) {
      if (errorCode(error) !== 'EEXIST') throw error
      duplicate = true
    } finally {
      await unlink(temp)
    }
    info = await lstat(file)
  }
  if (!info.isFile() || info.size > 131072) throw Error()
  const content = await readFile(file, 'utf8')
  const expected = kind === 'calendar' ? /^DTSTAMP:(\d{8}T\d{6}Z)\r$/m.exec(content)?.[1] : stamp
  if (!expected || format(expected) !== content) throw Error()
  return { text: content, file: { name, group, duplicate, sha256: digest(content) } }
}

export async function startAdapters({
  port,
  directory = '.consors/tool-deliveries',
  env = process.env,
}: { port?: number; directory?: string; env?: Environment } = {}) {
  if (port === undefined) {
    port = Number(env.CONSORS_TOOLS_PORT || 4398)
    if (
      !Number.isInteger(port) ||
      port < 1024 ||
      port > 65535 ||
      port === Number(env.CONSORS_PORT || 4399)
    ) {
      throw Error('请为 CONSORS_TOOLS_PORT 设置一个 1024 至 65535 之间且不同于工作台的端口。')
    }
  }
  if (bindings.has(env)) throw Error('本机工具服务已启动')
  const root = resolve(directory)
  const endpoints = definitions.map(([adapter, id, label, type]) => ({
    adapter,
    id,
    label,
    type,
    headers: { authorization: 'Bearer ' + randomBytes(32).toString('hex') },
    tools: type === 'mcp' ? [checklistTool.name] : undefined,
  }))
  if (env.CONSORS_CONNECTORS?.trim()) {
    let valid = false
    try {
      const custom: unknown = JSON.parse(env.CONSORS_CONNECTORS)
      valid = list(custom) &&
        !custom.some((c) => !record(c) || endpoints.some((e) => e.id === c.id))
    } catch {}
    if (!valid) throw Error('请检查 CONSORS_CONNECTORS，名称不能与本机工具 ID 重复')
  }
  function boundPort(): number {
    const address = server.address()
    if (!address || typeof address === 'string') throw Error()
    return address.port
  }
  const server = createServer(
    { requestTimeout: 15000, headersTimeout: 10000 },
    async (req, res) => {
      const reply = (status: number, data?: unknown) => {
        res.writeHead(status, {
          'content-type': 'application/json',
          'cache-control': 'no-store',
          'x-content-type-options': 'nosniff',
        })
        res.end(data === undefined ? undefined : JSON.stringify(data))
      }
      const entry = endpoints.find((e) => req.url === '/' + e.adapter)
      if (
        !entry ||
        req.headers.host !== '127.0.0.1:' + boundPort() ||
        req.headers.origin !== undefined ||
        req.headers.authorization !== entry.headers.authorization
      ) {
        return reply(403)
      }
      if (req.method === 'OPTIONS' && entry.type === 'app') return reply(204)
      if (
        req.method !== 'POST' ||
        req.headers['content-type']?.split(';')[0] !== 'application/json'
      ) {
        return reply(405)
      }
      try {
        const chunks: Buffer[] = []
        let bytes = 0
        const stream: AsyncIterable<unknown> = req
        for await (const part of stream) {
          if (!Buffer.isBuffer(part)) return reply(400)
          bytes += part.length
          if (bytes > 32768) return reply(413)
          chunks.push(part)
        }
        const payload: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'))
        if (entry.type === 'mcp') {
          const response = rpc(payload)
          return response ? reply(200, response) : reply(202)
        }
        if (entry.adapter === 'checklist') return reply(400)
        const result = await deliver(
          root,
          req.headers['x-consors-workspace'],
          entry.adapter,
          payload,
        )
        return reply(200, result)
      } catch {
        return reply(400)
      }
    },
  )
  await new Promise<void>((ok, fail) => {
    const error = (e: NodeJS.ErrnoException) =>
      fail(
        e.code === 'EADDRINUSE'
          ? Error('本机工具端口已占用，请修改 CONSORS_TOOLS_PORT 或关闭旧服务。')
          : Error('本机工具服务启动失败，请确认允许本机回环连接。'),
      )
    server.once('error', error)
    server.listen(port, '127.0.0.1', () => {
      server.off('error', error)
      ok()
    })
  })
  server.unref()
  const origin = 'http://127.0.0.1:' + boundPort()
  bindings.set(
    env,
    endpoints.map((e) => ({ ...e, url: origin + '/' + e.adapter })),
  )
  return {
    origin,
    close() {
      if (!server.listening) return
      bindings.delete(env)
      server.close()
      server.closeAllConnections()
    },
  }
}
