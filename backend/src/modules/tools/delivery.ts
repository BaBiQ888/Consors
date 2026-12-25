import { PreviewTickets } from './preview-tickets.ts'
import { type Environment, exact, integer, list, record, type Transport } from './input.ts'
// Only the local office gateway can reach this endpoint. No browser-supplied
// URLs, headers, recipient IDs, tokens or commands are accepted.
import { boundedJson, discard } from '../../../../shared/contracts/bytes.ts'
import { deadline } from '../../providers/response.ts'
import { outlookTarget, postOutlook } from './enterprise.ts'
import { createHash, createHmac } from 'node:crypto'
import { sendOnce, type DeliveryRepository } from './application/delivery.ts'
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
// A misconfigured label must not expose another configured integration's secret.
function privateLabel(label: string, env: Environment) {
  const secrets = [
    env.CONSORS_GITHUB_TOKEN,
    env.CONSORS_GRAPH_MAIL_TOKEN,
    env.CONSORS_GRAPH_CALENDAR_TOKEN,
    env.CONSORS_FEISHU_SECRET,
    env.CONSORS_FEISHU_WEBHOOK?.split('/').at(-1),
    env.CONSORS_WECOM_WEBHOOK?.split('=').at(-1),
  ]
  return secrets.some((s) => s?.trim() && label.toLowerCase().includes(s.trim().toLowerCase()))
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
      adapter: 'github' as const,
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
    adapter: 'chat' as const,
    url,
    token,
    preview: { label, endpoint: new URL(url).origin, auth: token ? '群机器人 · 签名' : '群机器人' },
  }
}

async function readReply(response: Response, limit: number, signal: AbortSignal) {
  if (response.status !== 200 || signal.aborted || response.redirected) {
    discard(response)
    throw Error()
  }
  return boundedJson(response, limit, signal)
}

async function issues(target: Destination, options: RequestInit & { signal: AbortSignal }, transport: Transport) {
  try {
    const headers: Record<string, string> = {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'Consors-issues',
      'X-GitHub-Api-Version': '2026-03-10',
    }
    if (target.token) headers.Authorization = 'Bearer ' + target.token
    const response = await transport(target.url, { ...options, method: 'GET', headers })
    const data = await readReply(response, 2 * 1024 * 1024, options.signal)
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
  options: RequestInit & { signal: AbortSignal },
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
  return sendOnce(deliveries, id, options.signal, async (acknowledge) => {
    const response = await transport(target.url, {
      ...options,
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify(payload),
    })
    const body = await readReply(response, 65536, options.signal)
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
    if (code === 0) acknowledge('sent')
    else if (integer(code) && code > 0) acknowledge('refused')
  })
}

export async function handleApps(
  data: unknown,
  signal?: AbortSignal,
  transport: Transport = fetch,
  env: Environment = process.env,
  directory = '.consors',
) {
  if (record(data) && (data.action === 'catalog' || data.action === 'receipts')) {
    if (signal?.aborted || !exact(data, ['action', 'client', 'company']) ||
      typeof data.client !== 'string' || !/^[a-f0-9]{48}$/.test(data.client) ||
      typeof data.company !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(data.company))
      throw Error('应用查询无效。')
    const { company, client } = data
    if (data.action === 'receipts') {
      return { receipts: new SqliteDeliveries(directory, digest([client, company])).recent() }
    }
    // Probe configuration only. No network, token, recipient or ticket is
    // needed by the model to select a channel.
    const channels = ['feishu', 'wecom', 'github', 'outlook-mail', 'outlook-event'] as const
    const apps = channels.filter(app => {
      try {
        const target = app === 'outlook-mail' || app === 'outlook-event'
          ? outlookTarget(app, company, '标题\n\n正文', '2028-01-01', env)
          : destination(app, env)
        return !privateLabel(target.preview.label, env)
      } catch { return false }
    })
    const sandbox = env.CONSORS_EMPLOYEE_SANDBOX === '1'
    return { apps, sandbox, reveal: sandbox && process.platform === 'darwin' }
  }
  // A run spends its confirmation even when the new target or payload fails
  // validation. Restoring the old settings must not revive that approval.
  const now = Date.now()
  tickets.expire(now)
  const approval = record(data) && data.action === 'run' ? tickets.take(data.nonce) : undefined
  const fields = ['action', 'app', 'client', 'company', 'text']
  if (record(data) && data.app === 'outlook-event') fields.push('day')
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
  const outlook = app === 'outlook-mail' || app === 'outlook-event'
  if (!outlook && app !== 'github' && app !== 'feishu' && app !== 'wecom') {
    throw Error('请选择受支持的应用。')
  }
  if (typeof text !== 'string') throw Error('消息格式有误。')
  if (app === 'github') {
    if (text !== '') throw Error('GitHub 只读查询不能携带公司资料。')
  } else {
    const limit = outlook ? 32768 : app === 'feishu' ? 8192 : 2048
    if (
      privateLabel(text, env) ||
      /https?:\/\/(?:open\.feishu\.cn\/open-apis\/bot|qyapi\.weixin\.qq\.com\/cgi-bin\/webhook)\/|github_pat_[a-z0-9_]{16,}|gh[pousr]_[a-z0-9]{16,}/i.test(text)
    ) {
      throw Error('检测到可能的机器人地址或凭据，请先从正文移除。')
    }
    if (!validText(text) || Buffer.byteLength(text) > limit || /<\s*at\b/i.test(text)) {
      throw Error('请核对消息，限 ' + limit + ' 个 UTF-8 字节，不能含提醒标签或控制字符。')
    }
  }
  if (signal?.aborted) throw Error('本次操作已取消。')
  const target = outlook
    ? outlookTarget(app, company, text, data.day, env)
    : destination(app, env)
  if (privateLabel(target.preview.label, env)) throw Error('请核对目标配置。')
  const key = digest([app, client, company, text, target])
  if (preview) return { ...target.preview, app, ...tickets.issue(key, now) }
  if (approval !== key || data.confirmed !== true) {
    throw Error('授权失效或内容、公司、目的地已经改变，请重新核对。')
  }
  const timer = deadline(signal, 15000)
  const options = {
    redirect: 'error', credentials: 'omit', cache: 'no-store', signal: timer.signal,
  } as const
  try {
    const records = new SqliteDeliveries(directory, digest([client, company]), app)
    if (target.adapter === 'outlook') {
      // Token rotation invalidates approval but must never bypass the duplicate barrier.
      const id = digest([client, company, app, target.url, target.recipient, target.dates?.day, text])
      return await sendOnce(records, id, timer.signal, async (acknowledge) => {
        acknowledge(await postOutlook(target, id, transport, timer.signal))
      })
    }
    if (app === 'github') return await issues(target, options, transport)
    if (app !== 'feishu' && app !== 'wecom') throw Error('请选择受支持的应用。')
    return await deliver({ app, client, company, text }, target, options, transport, records)
  } finally {
    timer.close()
  }
}
