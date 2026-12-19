// This adapter is only for locally operated, non-billable embedding servers.
// Never reuse the writing-model credentials or accept a URL from the browser.
import { randomBytes, createHash } from 'node:crypto'
import { deadline, discard, readJson } from '../../providers/response.mjs'
const previews = new Map()
const malformed = '请重新核对本次向量检索输入。'
function check(ok, message = malformed) {
  if (!ok) throw Error(message)
}
function exact(o, fields) {
  return (
    !!o &&
    typeof o === 'object' &&
    !Array.isArray(o) &&
    Object.keys(o).length === fields.length &&
    fields.every((k) => Object.hasOwn(o, k))
  )
}
function settings(env) {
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
async function vectors(res, count, signal) {
  if (res.status !== 200) {
    discard(res)
    throw Error()
  }
  const { data, usage } = await readJson(res, signal, 3 * 1024 * 1024)
  check(Array.isArray(data) && data.length === count)
  let dimensions = 0
  const items = []
  for (const { index, embedding } of data) {
    check(Number.isInteger(index) && index >= 0 && index < count && !items[index])
    check(
      Array.isArray(embedding) &&
        embedding.length > 0 &&
        embedding.length <= 4096 &&
        embedding.every(Number.isFinite),
    )
    dimensions ||= embedding.length
    check(embedding.length === dimensions)
    const norm = Math.hypot(...embedding)
    check(Number.isFinite(norm) && norm > 0)
    items[index] = embedding.map((v) => v / norm)
  }
  const [question, ...documents] = items
  const scores = documents.map((row) =>
    Math.max(
      -1,
      Math.min(
        1,
        row.reduce((s, v, i) => s + v * question[i], 0),
      ),
    ),
  )
  const tokens = usage?.total_tokens
  return { scores, dimensions, tokens: Number.isSafeInteger(tokens) && tokens >= 0 ? tokens : null }
}
export async function handleEmbeddings(data, signal, transport = fetch, env = process.env) {
  const config = settings(env)
  if (data?.action === 'status' && exact(data, ['action'])) {
    if (!config) return { configured: false }
    return { configured: true, endpoint: config.endpoint, model: config.model }
  }
  check(config, '尚未配置本机向量模型。可继续使用离线混合检索。')
  const { model, endpoint, key } = config
  const preview = data?.action === 'preview'
  check(
    preview
      ? exact(data, ['action', 'input'])
      : data?.action === 'embed' &&
          data.confirmed === true &&
          exact(data, ['action', 'input', 'confirmed', 'nonce']),
  )
  const { input } = data
  check(
    Array.isArray(input) &&
      input.length >= 2 &&
      input.length <= 25 &&
      input.every(
        (s, i) =>
          typeof s === 'string' &&
          s.trim() &&
          s.length <= (i === 0 ? 240 : 360) &&
          s.isWellFormed() &&
          !/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(s) &&
          !/(?:https?:\/\/|www\.|[\w.+-]+@[\w.-]+\.[a-z]{2,}|1[3-9]\d{9}|\d{13,}|Bearer\s+|sk-|ghp_|github_pat_|(?:api[_-]?key|token|secret|密码|口令|密钥)\s*[=:：])/i.test(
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
  for (const [nonce, item] of previews) if (item.expires <= now) previews.delete(nonce)
  if (preview) {
    check(previews.size < 128, '预览过多，请稍后再试。')
    const nonce = randomBytes(24).toString('hex')
    const expires = now + 120000
    previews.set(nonce, { fingerprint, expires })
    return { nonce, expires, model, endpoint }
  }
  const prior = previews.get(data.nonce)
  previews.delete(data.nonce)
  check(prior && prior.fingerprint === fingerprint, '输入、服务或授权已变更，请重新预览。')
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
