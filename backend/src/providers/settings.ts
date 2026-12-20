import { isProtocol } from '../../../shared/contracts/model-protocols.ts'
import { randomBytes } from 'node:crypto'
import { providerBase, rates, readRoutes, validPrices, type Environment, type Prices } from './model-routes.ts'

const field = (v: string, size: number) => typeof v === 'string' && v.trim() && v.length <= size
export function config(env: Environment, allowLocal = false) {
  const model = env.CONSORS_MODEL?.trim() || ''
  const protocol = env.CONSORS_MODEL_PROTOCOL?.trim() || 'openai-chat'
  if (!isProtocol(protocol)) throw Error('请检查 CONSORS_MODEL_PROTOCOL 模型协议。')
  if (protocol !== 'openai-chat' && protocol !== 'ollama' && !env.CONSORS_BASE_URL)
    throw Error('所选协议需要明确设置 CONSORS_BASE_URL。')
  const base = env.CONSORS_BASE_URL || (protocol === 'ollama' ? 'http://127.0.0.1:11434' : 'http://127.0.0.1:11434/v1')
  const { endpoint, local } = providerBase(base, protocol, model)
  if (!(allowLocal && !model) && !field(model, 128))
    throw Error('请先在 .env.local 指定 CONSORS_MODEL，或直接打开 Consors.html 使用本地摘录。')
  const extras = (env.CONSORS_MODELS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
  const models = [...new Set([model, ...extras].filter(Boolean))]
  if (
    (extras.length && !model) ||
    models.length > 24 ||
    models.some((m) => !field(m, 128) || /[\x00-\x1f]/.test(m))
  )
    throw Error('请指定默认模型，并检查可选模型名称')
  if (protocol === 'gemini') for (const alias of extras) providerBase(base, protocol, alias)
  const entries: [string, Prices][] = []
  if (env.CONSORS_MODEL_PRICES?.trim()) {
    try {
      const raw: unknown = JSON.parse(env.CONSORS_MODEL_PRICES)
      if (!raw || Array.isArray(raw) || typeof raw !== 'object') throw Error()
      const pairs: [string, unknown][] = Object.entries(raw)
      for (const [alias, price] of pairs) {
        if (alias === model || !models.includes(alias) || !validPrices(price)) throw Error()
        entries.push([alias, price])
      }
    } catch {
      throw Error('请检查 CONSORS_MODEL_PRICES 中的可选模型和输入输出单价')
    }
  }
  const routes = readRoutes(env, models, endpoint)
  models.push(...routes.map((route) => route.alias))
  const port = Number(env.CONSORS_PORT || 4399)
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw Error('本机端口无效')
  return {
    ...(protocol !== 'openai-chat' ? { protocol } : {}),
    model,
    models,
    extraRates: Object.fromEntries(entries),
    routes,
    prices: rates(env),
    endpoint,
    local,
    port,
    origin: 'http://127.0.0.1:' + port,
    token: randomBytes(24).toString('hex'),
    key: env.CONSORS_API_KEY?.trim(),
  }
}
