import type { ModelTarget } from '../application/model-provider.ts'

export type Environment = Readonly<Record<string, string | undefined>>
export type Prices = [number, number]
export interface ProviderRoute extends ModelTarget {
  alias: string
  local: boolean
  prices: Prices | null
}
interface RouteSettings extends ModelTarget {
  models: readonly string[]
  routes?: readonly ProviderRoute[]
  local: boolean
  prices?: Prices | null
  extraRates: Record<string, Prices>
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

// Model addresses and credentials come exclusively from process configuration.
// A browser can select an alias, never a URL, key variable or upstream model ID.
export function providerBase(raw: unknown) {
  try {
    if (typeof raw !== 'string' || /[\\?#\x00-\x20]/.test(raw)) throw Error()
    const url = new URL(raw)
    const local = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
    if (
      url.username ||
      url.password ||
      !(url.protocol === 'https:' || (local && url.protocol === 'http:'))
    )
      throw Error()
    return { endpoint: url.href.replace(/\/+$/, '') + '/chat/completions', local }
  } catch {
    // Never include the invalid input in the error. It may contain credentials.
    throw Error('请使用 HTTPS 接口地址或本机回环地址，不要在地址中填写密钥。')
  }
}

export function rates(env: Environment): Prices | null {
  const prices = [env.CONSORS_INPUT_PER_MILLION, env.CONSORS_OUTPUT_PER_MILLION]
  if (prices.every((v) => !v?.trim())) return null
  if (
    !prices.every(
      (v) => v?.trim() && Number.isFinite(Number(v)) && Number(v) >= 0 && Number(v) <= 100000,
    )
  )
    throw Error('请同时配置有效的输入和输出单价，或同时留空')
  return [Number(prices[0]), Number(prices[1])]
}

export const validPrices = (p: unknown): p is Prices =>
  Array.isArray(p) && p.length === 2 && p.every((n: unknown) => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 100000)

const name = (s: unknown): s is string =>
  typeof s === 'string' &&
  s.length > 0 &&
  s.length <= 128 &&
  s === s.trim() &&
  !/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(s)

export function readRoutes(env: Environment, models: string[], defaultEndpoint = env.CONSORS_BASE_URL): ProviderRoute[] {
  let rows: unknown
  try {
    rows = JSON.parse(env.CONSORS_MODEL_ROUTES?.trim() || '[]')
  } catch {
    throw Error('CONSORS_MODEL_ROUTES 需要 JSON 数组。')
  }
  if (!Array.isArray(rows) || (rows.length && !models.length) || rows.length + models.length > 24)
    throw Error('请先设置默认模型。含 CONSORS_MODEL_ROUTES 在内最多 24 个模型。')
  const aliases = new Set(models)
  // One provider can host many aliases. Credentials must not cross origins,
  // including when the same key was copied into different environment variables.
  const origins = new Map<string, string | null>()
  const defaultKey = env.CONSORS_API_KEY?.trim()
  if (defaultKey) {
    // A standalone route parser can lack the default endpoint. Until the
    // primary origin is known it must not lend that credential to any alias.
    origins.set(defaultKey, defaultEndpoint ? new URL(defaultEndpoint).origin : null)
  }
  return rows.map((row: unknown, i) => {
    const hint = '请检查 CONSORS_MODEL_ROUTES 第 ' + (i + 1) + ' 项'
    if (
      !isObject(row) ||
      Object.keys(row).some(
        (k) => !['alias', 'baseURL', 'model', 'prices', 'keyEnv'].includes(k),
      ) ||
      !name(row.alias) ||
      !name(row.model) ||
      aliases.has(row.alias) ||
      (row.prices !== undefined && !validPrices(row.prices))
    )
      throw Error(hint + '的字段、唯一别名、模型名和输入输出单价。')
    aliases.add(row.alias)
    const { endpoint, local } = providerBase(row.baseURL)
    let key: string | undefined
    if (row.keyEnv !== undefined) {
      if (
        typeof row.keyEnv !== 'string' ||
        !/^CONSORS_PROVIDER_[A-Z0-9_]{1,60}_KEY$/.test(row.keyEnv) ||
        !Object.hasOwn(env, row.keyEnv)
      )
        throw Error(hint + '的密钥变量名及对应配置。')
      key = env[row.keyEnv]?.trim()
      if (!key || !/^[!-~]+$/.test(key)) throw Error(hint + '的密钥变量名及对应配置。')
      const origin = new URL(endpoint).origin
      if (origins.has(key) && origins.get(key) !== origin)
        throw Error(hint + '的密钥，不能在不同来源的服务之间共享密钥。')
      origins.set(key, origin)
    }
    return { alias: row.alias, model: row.model, endpoint, local, key, prices: row.prices ?? null }
  })
}

export function routeFor(settings: RouteSettings, alias: string): ProviderRoute {
  if (!settings.models.includes(alias)) throw Error('请检查可用模型别名。')
  const route = settings.routes?.find((item) => item.alias === alias)
  if (route) return route
  const { key, endpoint, local, extraRates } = settings
  const prices =
    alias === settings.model
      ? (settings.prices ?? null)
      : Object.hasOwn(extraRates, alias)
        ? extraRates[alias] ?? null
        : null
  return { alias, model: alias, key, endpoint, local, prices }
}

// Only this allowlist may appear in the page. Paths can contain tenant IDs.
export function publicRoutes(settings: RouteSettings) {
  return settings.models.map((alias) => {
    const { model, endpoint, prices } = routeFor(settings, alias)
    return { alias, model, destination: new URL(endpoint).origin, prices }
  })
}
