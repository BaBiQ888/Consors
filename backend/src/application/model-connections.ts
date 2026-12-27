import { randomBytes } from 'node:crypto'
import { isProtocol, modelEndpoint, validPrices, type Protocol } from '../../../shared/contracts/model-protocols.ts'
import { record } from '../../../shared/contracts/agent-runtime.ts'
import type { GatewaySettings } from './gateway-ports.ts'

type Prices = [number, number]
type ProviderRoute = GatewaySettings['routes'][number]

interface Connection {
  alias: string
  protocol: Protocol
  baseURL: string
  model: string
  key: string
  prices: Prices | null
}

export interface ConnectionStore {
  read(): unknown
  save(value: readonly Connection[]): void
}

function check(ok: unknown, message = '请检查模型连接配置。'): asserts ok {
  if (!ok) throw Error(message)
}

const exact = (row: Record<string, unknown>, keys: string[]) =>
  Object.keys(row).length === keys.length && keys.every(k => Object.hasOwn(row, k))
const label = (v: unknown): v is string =>
  typeof v === 'string' && !!v && v === v.trim() && v.length <= 128 &&
  !/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/u.test(v)
const revision = () => randomBytes(24).toString('hex')

function parse(value: unknown): Connection {
  check(record(value) && exact(value, ['alias', 'protocol', 'baseURL', 'key', 'model', 'prices']))
  const { alias, protocol, baseURL, model, key, prices } = value
  check(label(alias) && label(model), '请填写有效的连接名称和模型 ID。')
  check(isProtocol(protocol) && typeof baseURL === 'string')
  check(typeof key === 'string' && /^[!-~]{0,4096}$/.test(key), '密钥中不能包含空格或换行。')
  check(prices === null || validPrices(prices), '请同时填写两项有效单价，或都留空。')
  check(!key || (alias !== key && model !== key && (key.length < 8 ||
    ![alias, model, baseURL].some(field => field.includes(key)))), '密钥只能填入 API Key。')
  modelEndpoint(baseURL, protocol, model)
  return { alias, protocol, baseURL, model, key, prices }
}

type Configuration = Pick<GatewaySettings, 'model' | 'models' | 'routes' | 'prices' | 'local' | 'key' | 'endpoint' | 'protocol'>

// A local operator edits an explicit registry. Work commands can only name
// an alias. Credentials are write-only and never borrowed by a new target.
export class ModelConnections {
  readonly #initial: Configuration
  #entries: Connection[]
  #version = revision()

  constructor(private readonly settings: GatewaySettings, private readonly store: ConnectionStore,
    private readonly restart: boolean) {
    const { model, models, routes, prices, local, key, endpoint, protocol } = settings
    this.#initial = { model, models, routes, prices, local, key, endpoint, protocol }
    const rows = store.read()
    check(Array.isArray(rows) && rows.length <= 24)
    this.#entries = rows.map(parse)
    if (this.#entries.length) Object.assign(settings, this.#resolve(this.#entries))
  }

  #resolve(entries: Connection[]): Configuration {
    const base = this.#initial
    check(entries.length + base.models.length <= 24, '含环境配置在内最多设置 24 个模型。')
    const names = new Set(base.models)
    const keys = new Map<string, string>()
    function bind(key: string | undefined, endpoint: string) {
      if (!key) return
      const origin = new URL(endpoint).origin
      check(!keys.has(key) || keys.get(key) === origin, '不同来源的服务不能共用密钥。')
      keys.set(key, origin)
    }
    bind(base.key, base.endpoint)
    for (const item of base.routes) bind(item.key, item.endpoint)
    const additions: ProviderRoute[] = entries.map(({ alias, model, protocol, key, baseURL, prices }) => {
      check(!names.has(alias), '连接名称已使用，请换一个名称。')
      names.add(alias)
      const { endpoint, local } = modelEndpoint(baseURL, protocol, model)
      bind(key, endpoint)
      return { alias, model, protocol, endpoint, local, key: key || undefined, prices }
    })
    const first = !base.model && additions[0]
    return {
      ...base, models: [...names], routes: [...base.routes, ...additions],
      ...(first ? { model: first.alias, endpoint: first.endpoint, key: first.key,
        local: first.local, protocol: first.protocol, prices: first.prices } : {}),
    }
  }

  #list() {
    return {
      priceUpdates: true,
      keepUpdates: true,
      version: this.#version, restart: this.restart, fixedDefault: !!this.#initial.model, defaultAlias: this.#initial.model || this.#entries[0]?.alias || '',
      connections: this.#entries.map(({ alias, protocol, baseURL, model, key, prices }) =>
        ({ alias, model, protocol, origin: new URL(baseURL).origin, hasKey: !!key, prices })),
    }
  }

  // An edit may leave the address or key blank to keep the stored values.
  // A stored key is kept only for the same origin and is never sent back, so
  // a blank key never removes it and never follows a new provider.
  #kept(entries: readonly Connection[], value: unknown) {
    check(record(value) && typeof value.alias === 'string' && typeof value.baseURL === 'string' && typeof value.key === 'string')
    const old = entries.find(item => item.alias === value.alias)
    check(old, '只能沿用已保存连接的地址和密钥。')
    const baseURL = value.baseURL || old.baseURL
    let same = false
    try { same = new URL(baseURL).origin === new URL(old.baseURL).origin } catch { /* parse reports it */ }
    check(value.key || !old.key || same, '换了服务地址，请重新填写 API Key。')
    return { ...value, baseURL, key: value.key || (same ? old.key : '') }
  }

  readonly request = (data: unknown, signal: AbortSignal) => {
    signal.throwIfAborted()
    check(record(data))
    if (data.op === 'list' && exact(data, ['op'])) return this.#list()
    check(data.version === this.#version, '配置已更新，请刷新工作台后重新核对。')
    check(data.approved === true, '请先确认本机模型配置。')
    const next = this.#entries.slice()
    if (data.op === 'default' && exact(data, ['op', 'alias', 'approved', 'version'])) {
      const entry = next.find(item => item.alias === data.alias)
      check(!this.#initial.model && entry, '环境配置中的默认模型请在服务端更改。')
      next.splice(next.indexOf(entry), 1)
      next.unshift(entry)
    } else if (data.op === 'prices') {
      check(exact(data, ['op', 'alias', 'prices', 'approved', 'version']))
      const pos = next.findIndex(item => item.alias === data.alias)
      check(pos >= 0, '只能修改已保存的本机连接单价。')
      // The public summary deliberately omits credentials and the tenant path.
      next[pos] = parse({ ...next[pos], prices: data.prices })
    } else if (data.op === 'remove' && exact(data, ['op', 'alias', 'approved', 'version'])) {
      const pos = next.findIndex(item => item.alias === data.alias)
      check(pos >= 0)
      check(pos !== 0 || this.#initial.model || next.length === 1, '请先将其他连接设为默认模型。')
      next.splice(pos, 1)
    } else {
      const keep = data.keep === true
      check(data.op === 'save' && exact(data, ['op', 'entry', 'approved', 'version', 'replace', ...(keep ? ['keep'] : [])]))
      const entry = parse(keep ? this.#kept(next, data.entry) : data.entry)
      const pos = next.findIndex(item => item.alias === entry.alias)
      check(data.replace === (pos >= 0), '连接已存在，请使用修改入口或填写不同的名称。')
      if (pos >= 0) next[pos] = entry
      else next.push(entry)
    }
    const prepared = this.#resolve(next)
    signal.throwIfAborted()
    this.store.save(next)
    this.#entries = next
    this.#version = revision()
    // All outstanding page approvals belong to the old configuration.
    // PostgreSQL workers and SDK bindings use immutable boot snapshots.
    if (!this.restart) Object.assign(this.settings, prepared, { token: revision() })
    return this.#list()
  }
}
