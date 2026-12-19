import { readFileSync, statSync } from 'node:fs'

export const schemas = Object.freeze({
  cloud: 'consors_cloud',
  hosted: 'consors_hosted',
  employees: 'consors_employees',
  duty: 'consors_duty',
})

export type StorageDomain = keyof typeof schemas
export type Environment = Readonly<Record<string, string | undefined>>

export function storageMode(env: Environment) {
  const mode = env.CONSORS_STORAGE || 'sqlite'
  if (!['sqlite', 'postgres'].includes(mode)) throw Error('请检查 CONSORS_STORAGE。')
  if (mode === 'sqlite' && (env.CONSORS_DATABASE_URL || env.CONSORS_DATABASE_PASSWORD_FILE))
    throw Error('已提供数据库连接，请显式选择 CONSORS_STORAGE=postgres 或移除连接配置。')
  return mode
}

// Parse a narrow set of options instead of passing a URL with arbitrary
// driver options (including local file names) to the driver.
export function connectionOptions(env: Environment) {
  try {
    const url = new URL(env.CONSORS_DATABASE_URL ?? '')
    const mode = url.searchParams.get('sslmode')
    if (
      !['postgres:', 'postgresql:'].includes(url.protocol) ||
      !url.hostname ||
      url.port === '0' ||
      !url.username ||
      !/^\/[a-zA-Z0-9_-]+$/.test(url.pathname) ||
      url.hash ||
      [...url.searchParams.keys()].some((k) => k !== 'sslmode') ||
      url.searchParams.size > 1 ||
      ![null, 'disable', 'verify-full'].includes(mode)
    )
      throw Error()
    const host = url.hostname.replace(/^\[|\]$/g, '')
    const local =
      ['127.0.0.1', '::1', 'localhost'].includes(host) ||
      (host === 'database' && env.CONSORS_CONTAINER === '1')
    const ssl = mode === 'verify-full' || !local
    if (!local && mode === 'disable') throw Error()
    const file = env.CONSORS_DATABASE_PASSWORD_FILE
    let password = decodeURIComponent(url.password)
    if (file) {
      const stat = statSync(file)
      if (password || !stat.isFile() || stat.size > 4096) throw Error()
      password = readFileSync(file, 'utf8').replace(/\r?\n$/, '')
      if (!password || /[\r\n\0]/.test(password)) throw Error()
    }
    if (!local && !password) throw Error()
    return {
      host,
      port: Number(url.port || 5432),
      database: url.pathname.slice(1),
      user: decodeURIComponent(url.username),
      password,
      ssl: ssl ? { rejectUnauthorized: true } : false,
      connectionTimeoutMillis: 5000,
      statement_timeout: 10000,
      query_timeout: 12000,
      lock_timeout: 3000,
      idle_in_transaction_session_timeout: 20000,
      application_name: 'consors',
      keepAlive: true,
    }
  } catch {
    throw Error('PostgreSQL 连接配置无效，请检查地址、TLS 和密码文件。')
  }
}

// One session is pinned for the lifetime of each domain. Never queue a
// startup lease behind another one that cannot be returned until shutdown.
export function poolLimits(env: Environment, domains: number) {
  const read = (name: string, fallback: number, min: number, max: number) => {
    const raw = env[name]
    if (raw === undefined) return fallback
    if (!/^[1-9][0-9]{0,5}$/.test(raw) || +raw < min || +raw > max)
      throw Error(name + ' 必须为 ' + min + ' 至 ' + max + ' 的整数。')
    return Number(raw)
  }
  return {
    max: read('CONSORS_PG_POOL_MAX', domains, domains, 64),
    probeMs: read('CONSORS_PG_PROBE_MS', 15000, 1000, 300000),
  }
}
