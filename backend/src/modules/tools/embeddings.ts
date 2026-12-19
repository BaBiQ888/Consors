import { PreviewTickets } from './preview-tickets.ts'
import { type Environment, exact, integer, list, record, type Transport } from './input.ts'
// This adapter is only for locally operated, non-billable embedding servers.
// Never reuse the writing-model credentials or accept a URL from the browser.
import { createHash } from 'node:crypto'
import { deadline, discard, readJson } from '../../providers/response.ts'
const previews = new PreviewTickets(128, '预览过多，请稍后再试。')
const malformed = '请重新核对本次向量检索输入。'
function check(ok: unknown, message = malformed): asserts ok {
  if (!ok) throw Error(message)
}
function settings(env: Environment) {
  const model = env.CONSORS_EMBEDDING_MODEL?.trim()
  if (!model) return
  const base = env.CONSORS_EMBEDDING_BASE_URL?.trim() || 'http://127.0.0.1:11434/v1'
  const key = env.CONSORS_EMBEDDING_KEY?.trim() || ''
  const port = /^https?:\/\/(?:127\.0\.0\.1|\[::1\]):(\d{4,5})\/v1\/?$/.exec(base)?.[1]
  check(
    port &&
      +port >= 1024 &&
      +port <= 65535 &&
      String(+port) === port &&
      /^[A-Za-z0-9][A-Za-z0-9./:_-]{0,127}$/.test(model) &&
      (!key || (/^[!-~]{1,2048}$/.test(key) && !model.includes(key))),
    '请核对本机向量服务配置，仅支持 127.0.0.1 或 [::1] 的独立 /v1 服务。',
  )
  return { model, endpoint: base.replace(/\/$/, '') + '/embeddings', key }
}
async function vectors(res: Response, count: number, signal: AbortSignal) {
  if (res.status !== 200) {
    discard(res)
    throw Error()
  }
  const payload = await readJson(res, signal, 3 * 1024 * 1024)
  check(record(payload))
  const { data, usage } = payload
  check(list(data) && data.length === count)
  let dimensions = 0
  const items: number[][] = []
  for (const item of data) {
    check(record(item))
    const { index, embedding } = item
    check(integer(index) && index >= 0 && index < count && !items[index])
    check(
      list(embedding) &&
        embedding.length > 0 &&
        embedding.length <= 4096 &&
        embedding.every((n): n is number => typeof n === 'number' && Number.isFinite(n)),
    )
    dimensions ||= embedding.length
    check(embedding.length === dimensions)
    const norm = Math.hypot(...embedding)
    check(Number.isFinite(norm) && norm > 0)
    items[index] = embedding.map((v) => v / norm)
  }
  const [question, ...documents] = items
  check(question)
  const scores = documents.map((row) =>
    Math.max(
      -1,
      Math.min(
        1,
        row.reduce((s, v, i) => {
          const component = question[i]
          check(component !== undefined)
          return s + v * component
        }, 0),
      ),
    )
  )
  const tokens = record(usage) ? usage.total_tokens : undefined
  return { scores, dimensions, tokens: integer(tokens) && tokens >= 0 ? tokens : null }
}
export async function handleEmbeddings(
  data: unknown,
  signal?: AbortSignal,
  transport: Transport = fetch,
  env: Environment = process.env,
) {
  const config = settings(env)
  if (record(data) && data.action === 'status' && exact(data, ['action'])) {
    if (!config) return { configured: false }
    return { configured: true, endpoint: config.endpoint, model: config.model }
  }
  check(config, '尚未配置本机向量模型。可继续使用离线混合检索。')
  const { model, endpoint, key } = config
  check(record(data))
  const preview = data.action === 'preview'
  check(
    preview ? exact(data, ['action', 'input']) : data.action === 'embed' &&
      data.confirmed === true &&
      exact(data, ['action', 'input', 'confirmed', 'nonce']),
  )
  const { input } = data
  check(
    list(input) &&
      input.length >= 2 &&
      input.length <= 25 &&
      input.every(
        (s, i) =>
          typeof s === 'string' &&
          s.trim() &&
          s.length <= (i === 0 ? 240 : 360) &&
          s.isWellFormed() &&
          !/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(s) &&
          !/(?:https?:\/\/|www\.|[\w.+-]+@[\w.-]+\.[a-z]{2,}|1[3-9]\d{9}|\d{13,}|Bearer\s+|sk-|ghp_|github_pat_|(?:api[_-]?key|token|secret|密码|口令|密钥)\s*[=:：])/i
            .test(
              s,
            ),
      ),
    '请检查输入数量、长度及脱敏内容。',
  )
  if (signal?.aborted) throw Error('本轮已停止。')
  const fingerprint = createHash('sha256')
    .update(JSON.stringify([config, input]))
    .digest('hex')
  const now = Date.now()
  previews.expire(now)
  if (preview) return { ...previews.issue(fingerprint, now), model, endpoint }
  check(previews.take(data.nonce) === fingerprint, '输入、服务或授权已变更，请重新预览。')
  const timeout = deadline(signal, 30000)
  try {
    const response = await transport(endpoint, {
      method: 'POST',
      redirect: 'error',
      credentials: 'omit',
      cache: 'no-store',
      headers: {
        'Content-Type': 'application/json',
        ...(key ? { Authorization: 'Bearer ' + key } : {}),
      },
      signal: timeout.signal,
      body: JSON.stringify({ model, input, encoding_format: 'float' }),
    })
    const result = await vectors(response, input.length, timeout.signal)
    if (timeout.signal.aborted) throw Error()
    return result
  } catch {
    throw Error('本机向量服务未返回有效向量。已保留本地检索结果，未自动重试。')
  } finally {
    timeout.close()
  }
}
