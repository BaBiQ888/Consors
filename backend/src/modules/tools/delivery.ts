import { PreviewTickets } from './preview-tickets.ts'
import { type Environment, exact, integer, list, record, type Transport } from './input.ts'
// Only the local office gateway can reach this endpoint. No browser-supplied
// URLs, headers, recipient IDs, tokens or commands are accepted.
import { types } from 'node:util'
import { createHash, createHmac } from 'node:crypto'
import type { DeliveryRepository, DeliveryState } from './application/delivery.ts'
import { SqliteDeliveries } from './delivery-store.ts'

type Message = { app: 'feishu' | 'wecom'; text: string; client: string; company: string }
type Destination = ReturnType<typeof destination>

const tickets = new PreviewTickets(256, '待确认的操作过多，请稍后再试。')
const digest = (data: unknown) => createHash('sha256').update(JSON.stringify(data)).digest('hex')
const validText = (s: unknown): s is string =>
  typeof s === 'string' &&
  !!s.trim() &&
  s.isWellFormed() &&
  !/[\x00-\x08\x0b-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(s)
const issueQuery = '?state=open&sort=updated&direction=desc&per_page=20'
const noEvidence = '平台未确认是否收到消息。请先核对群记录，系统已拦截同一消息的重发。'
const already = '这个群已接收过相同内容，未重复发送。'

// A misconfigured label must not expose another configured integration's secret.
function privateLabel(label: string, env: Environment) {
  const secrets = [
    env.CONSORS_GITHUB_TOKEN,
    env.CONSORS_FEISHU_SECRET,
    env.CONSORS_FEISHU_WEBHOOK?.split('/').at(-1),
    env.CONSORS_WECOM_WEBHOOK?.split('=').at(-1),
  ]
  return secrets.some((s) => s?.trim() && label.includes(s.trim()))
}

function destination(app: Message['app'] | 'github', env: Environment) {
  if (app === 'github') {
    const repo = env.CONSORS_GITHUB_REPO?.trim() || ''
    const token = env.CONSORS_GITHUB_TOKEN?.trim() || ''
    if (
      privateLabel(repo, env) ||
      !/^[a-z\d][a-z\d-]{0,38}\/[a-z\d_.-]{1,100}$/i.test(repo) ||
      /^\.{1,2}$/.test(repo.split('/')[1] ?? '') ||
      (token && !/^[!-~]{1,4096}$/.test(token))
    ) {
      throw Error('请在本机配置 CONSORS_GITHUB_REPO 为 owner/repo，并核对只读令牌。')
    }
    const url = 'https://api.github.com/repos/' + repo + '/issues' + issueQuery
    return {
      url,
      token,
      preview: {
        label: repo,
        endpoint: url,
        auth: token ? '只读请求 · 携带服务端令牌' : '公开仓库 · 匿名请求',
      },
    }
  }
  if (app !== 'feishu' && app !== 'wecom') throw Error('请选择受支持的应用。')
  const feishu = app === 'feishu'
  const key = feishu ? 'CONSORS_FEISHU_' : 'CONSORS_WECOM_'
  const url = env[key + 'WEBHOOK']?.trim() || ''
  const label = env[key + 'GROUP']?.trim() || ''
  const token = feishu ? env.CONSORS_FEISHU_SECRET?.trim() || '' : ''
  const allowed = feishu
    ? /^https:\/\/open\.feishu\.cn\/open-apis\/bot\/v2\/hook\/[a-zA-Z0-9_-]{8,160}$/
    : /^https:\/\/qyapi\.weixin\.qq\.com\/cgi-bin\/webhook\/send\?key=[a-zA-Z0-9_-]{8,160}$/
  if (
    !allowed.test(url) ||
    !validText(label) ||
    label.length > 60 ||
    /[\n\t<>]/.test(label) ||
    privateLabel(label, env) ||
    (token && !/^[!-~]{1,512}$/.test(token))
  ) {
    throw Error('请在本机核对 ' + key + 'WEBHOOK 和 ' + key + 'GROUP 等应用配置。')
  }
  return {
    url,
    token,
    preview: { label, endpoint: new URL(url).origin, auth: token ? '群机器人 · 签名' : '群机器人' },
  }
}

async function readReply(res: Response, limit: number): Promise<unknown> {
  if (res.status !== 200 || Number(res.headers.get('content-length')) > limit || !res.body) {
    await res.body?.cancel().catch(() => {})
    throw Error()
  }
  const body: ReadableStream<unknown> = res.body
  const reader = body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    for (;;) {
      const part = await reader.read()
      if (part.done) break
      const { value } = part
      if (!types.isUint8Array(value)) throw Error()
      total += value.byteLength
      if (total > limit) throw Error()
      chunks.push(value)
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } finally {
    await reader.cancel().catch(() => {})
  }
}

async function issues(target: Destination, options: RequestInit, transport: Transport) {
  try {
    const headers: Record<string, string> = {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'Consors-issues',
      'X-GitHub-Api-Version': '2026-03-10',
    }
    if (target.token) headers.Authorization = 'Bearer ' + target.token
    const response = await transport(target.url, { ...options, method: 'GET', headers })
    const data = await readReply(response, 2 * 1024 * 1024)
    if (!list(data) || data.length > 20) throw Error()
    const rows = []
    for (const row of data) {
      if (!record(row)) throw Error()
      if (Object.hasOwn(row, 'pull_request')) continue
      const { number, title, state } = row
      if (
        state !== 'open' ||
        !integer(number) ||
        number < 1 ||
        !validText(title) ||
        title.length > 512 ||
        /[\t\n]/.test(title) ||
        (target.token && title.includes(target.token))
      ) {
        throw Error()
      }
      rows.push({ number, title })
    }
    return { issues: rows }
  } catch {
    throw Error('读取失败。请检查仓库名、只读权限、访问限额和网络。未自动重试。')
  }
}

async function deliver(
  data: Message,
  target: Destination,
  options: RequestInit,
  transport: Transport,
  deliveries: DeliveryRepository,
) {
  const { app, text, client, company } = data
  const feishu = app === 'feishu'
  const payload:
    | { msg_type: 'text'; content: { text: string }; timestamp?: string; sign?: string }
    | { msgtype: 'text'; text: { content: string } } = feishu
      ? { msg_type: 'text', content: { text } }
      : { msgtype: 'text', text: { content: text } }
  if ('msg_type' in payload && target.token) {
    payload.timestamp = String(Math.floor(Date.now() / 1000))
    payload.sign = createHmac('sha256', payload.timestamp + '\n' + target.token).digest('base64')
  }
  const id = digest([client, company, app, target.url, text])
  const reservation = deliveries.reserve(id)
  if ('duplicate' in reservation) {
    throw Error(reservation.duplicate === 'sent' ? already : noEvidence)
  }
  let result: DeliveryState = 'unknown'
  try {
    const response = await transport(target.url, {
      ...options,
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify(payload),
    })
    const body = await readReply(response, 65536)
    if (!record(body)) throw Error()
    // Contradictory legacy/current fields cannot establish a definite rejection.
    if (
      feishu &&
      body?.code !== undefined &&
      body?.StatusCode !== undefined &&
      body.code !== body.StatusCode
    ) {
      throw Error()
    }
    const code = feishu ? (body?.code ?? body?.StatusCode) : body?.errcode
    if (code === 0) result = 'sent'
    else if (integer(code) && code > 0) result = 'refused'
  } catch {
    // Never forward webhook URLs, authentication errors or response bodies.
  } finally {
    try {
      reservation.finish(result)
    } catch {
      result = 'unknown'
    }
  }
  if (result === 'unknown') throw Error(noEvidence)
  if (result === 'refused') {
    throw Error('平台明确拒绝了消息，请检查机器人、关键词或签名后重新核对。')
  }
  return { accepted: true, receipt: id.slice(0, 12) }
}

export async function handleApps(
  data: unknown,
  signal?: AbortSignal,
  transport: Transport = fetch,
  env: Environment = process.env,
  directory = '.consors',
) {
  const fields = ['action', 'app', 'client', 'company', 'text']
  const preview = record(data) && data.action === 'preview'
  if (
    !record(data) || (!preview && data.action !== 'run') ||
    !exact(data, preview ? fields : [...fields, 'nonce', 'confirmed']) ||
    typeof data.client !== 'string' ||
    !/^[a-f0-9]{48}$/.test(data.client) ||
    typeof data.company !== 'string' ||
    !/^[a-zA-Z0-9_-]{1,64}$/.test(data.company)
  ) {
    throw Error('应用请求无效，请返回原公司重新核对。')
  }
  const { app, text, client, company } = data
  if (app !== 'github' && app !== 'feishu' && app !== 'wecom') throw Error('请选择受支持的应用。')
  const target = destination(app, env)
  if (app === 'github') {
    if (text !== '') throw Error('GitHub 只读查询不能携带公司资料。')
  } else {
    const limit = app === 'feishu' ? 8192 : 2048
    if (typeof text !== 'string') throw Error('消息格式有误。')
    if (
      /https?:\/\/(?:open\.feishu\.cn\/open-apis\/bot|qyapi\.weixin\.qq\.com\/cgi-bin\/webhook)\/|github_pat_[a-z0-9_]{16,}|gh[pousr]_[a-z0-9]{16,}/i
        .test(
          text,
        )
    ) {
      throw Error('检测到可能的机器人地址或 GitHub 凭据，请先从正文移除。')
    }
    if (!validText(text) || Buffer.byteLength(text) > limit || /<\s*at\b/i.test(text)) {
      throw Error('请核对消息，限 ' + limit + ' 个 UTF-8 字节，不能含提醒标签或控制字符。')
    }
  }
  if (signal?.aborted) throw Error('本次操作已取消。')
  const key = digest([app, client, company, text, target])
  const now = Date.now()
  tickets.expire(now)
  if (preview) return { ...target.preview, app, ...tickets.issue(key, now) }
  if (tickets.take(data.nonce) !== key || data.confirmed !== true) {
    throw Error('授权失效或内容、公司、目的地已经改变，请重新核对。')
  }
  const timeout = AbortSignal.timeout(15000)
  const options: RequestInit = {
    redirect: 'error',
    credentials: 'omit',
    cache: 'no-store',
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  }
  return app === 'github' ? issues(target, options, transport) : deliver(
    { app, client, company, text },
    target,
    options,
    transport,
    new SqliteDeliveries(directory),
  )
}
