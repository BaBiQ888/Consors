import { PinnedSession } from './pinned-session.ts'
import type { Environment, StorageDomain } from './config.ts'
import type { DatabaseHandle, QueryMethod, SqlValue } from './database.ts'
import { MessageChannel } from 'node:worker_threads'
import { connectionOptions, poolLimits, schemas } from './config.ts'

type Query = { method: QueryMethod; sql: string; values?: SqlValue[] } |
  { method: 'timeout'; sql?: never; values?: never }

function safeInteger(value: string) {
  const n = Number(value)
  if (!Number.isSafeInteger(n)) throw Error('数据库整数超出精确范围。')
  return n
}

// A pinned session owns its schema, advisory lock and all nested transactions.
// Never reconnect behind a running state machine or replay a failed write.
export async function leaseDatabases(
  env: Environment, domains: StorageDomain[], onFailure: () => void, prefix = '',
  { driver, resumeTestSchema = false }: { driver?: typeof import('pg').default; resumeTestSchema?: boolean } = {},
) {
  if (resumeTestSchema && !prefix) throw Error('恢复测试必须使用独立测试命名空间。')
  if (prefix && !/^test_[a-f0-9]{20}_$/.test(prefix)) throw Error('测试命名空间无效。')
  const options = connectionOptions(env)
  if (
    !domains.length ||
    new Set(domains).size !== domains.length ||
    domains.some((name) => !Object.hasOwn(schemas, name))
  )
    throw Error('存储域无效。')
  const { max, probeMs } = poolLimits(env, domains.length)
  const pg = driver ?? (await import('pg')).default
  const pool = new pg.Pool({
    ...options,
    max,
    allowExitOnIdle: true,
    types: {
      getTypeParser(oid, format) {
        if (format !== 'binary' && (oid === 20 || oid === 1700)) return safeInteger
        return pg.types.getTypeParser(oid, format)
      },
    },
  })
  const handles: Record<string, DatabaseHandle> = {}
  const leases: { session: PinnedSession; disconnect(): void; ended: Promise<void> }[] = []
  let closing: Promise<void> | undefined
  let interval: NodeJS.Timeout | undefined
  let state: 'ready' | 'closing' | 'closed' | 'failed' = 'ready'
  let failed = false
  let probes = 0
  function health() {
    return {
      state, max, connections: leases.length,
      busy: leases.filter(({ session }) => session.busy).length,
      probes, failures: failed ? 1 : 0,
    }
  }
  function fail() {
    if (state !== 'ready') return
    failed = true
    state = 'failed'
    // During acquisition the catch block owns partial leases. Once started,
    // fail closed even when no worker is listening to the failure callback.
    if (interval !== undefined) {
      void close().catch(() => {})
      onFailure()
    }
  }
  async function probe() {
    if (state !== 'ready') return false
    await Promise.all(leases.map(async ({ session }) => {
      if (!session.busy) probes++
      if (!(await session.probe())) fail()
    }))
    return state === 'ready'
  }
  pool.on('error', fail)
  function close() {
    clearInterval(interval)
    if (state === 'ready') state = 'closing'
    return (closing ??= (async () => {
      for (const { session, disconnect } of leases) {
        disconnect()
        session.close()
      }
      // Pool.end can resolve once release(true) removes the last lease,
      // before the socket has actually dropped its advisory lock.
      let timer: NodeJS.Timeout | undefined
      try {
        await Promise.race([
          Promise.all([pool.end(), ...leases.map((lease) => lease.ended)]),
          new Promise(resolve => { timer = setTimeout(resolve, 3000) }),
        ])
      } finally {
        clearTimeout(timer)
        leases.length = 0
        if (!failed) state = 'closed'
      }
    })())
  }
  try {
    for (const domain of domains) {
      const client = await pool.connect()
      const { port1, port2 } = new MessageChannel()
      const barrier = new Int32Array(new SharedArrayBuffer(4))
      const ended = new Promise<void>(resolve => client.once('end', resolve))
      const schema = prefix + schemas[domain]
      const session = new PinnedSession(client, schema)
      let pending = false
      function respond(reply: { result?: unknown; fatal?: boolean; code?: string }) {
        if (!pending) return
        pending = false
        port1.postMessage(reply)
        Atomics.store(barrier, 0, 1)
        Atomics.notify(barrier, 0)
      }
      function disconnect() {
        respond({ fatal: true })
        port1.close()
      }
      leases.push({ session, disconnect, ended })
      client.on('error', fail)
      client.on('end', fail)
      if (failed) throw Error()
      const lock = await client.query(
        'SELECT pg_try_advisory_lock(187416, hashtext($1)) AS owned',
        [schema],
      )
      if (!lock.rows[0]?.owned) throw Error('PostgreSQL 存储域已由其他服务占用。')
      if (!resumeTestSchema) await client.query((prefix ? 'CREATE SCHEMA ' : 'CREATE SCHEMA IF NOT EXISTS ') + schema)
      await client.query('SET search_path TO ' + schema)
      if ((await client.query('SELECT current_schema() AS name')).rows[0]?.name !== schema)
        throw Error('存储域不可用。')
      port1.on('message', async ({ method, sql, values }: Query) => {
        if (method === 'timeout' || pending) return fail()
        pending = true
        let reply: { result?: unknown; fatal?: boolean; code?: string }
        try {
          const answer = await session.query(sql, values)
          const result =
            method === 'run'
              ? { changes: answer.rowCount }
              : method === 'get'
                ? answer.rows[0]
                : method === 'all'
                  ? answer.rows
                  : undefined
          reply = { result }
        } catch (error) {
          // Never forward database details, SQL text, parameters or connection strings.
          const code = error && typeof error === 'object' && 'code' in error ? error.code : undefined
          reply =
            typeof code === 'string' && /^[0-9A-Z]{5}$/.test(code) && !/^(08|57P0)/.test(code) ? { code } : { fatal: true }
        }
        respond(reply)
        if (reply.fatal) fail()
      })
      handles[domain] = { port: port2, state: barrier }
    }
    if (failed) throw Error()
    interval = setInterval(() => { void probe() }, probeMs)
    interval.unref?.()
    return { handles, close, health, probe }
  } catch (error) {
    await close()
    if (error instanceof Error && error.message === 'PostgreSQL 存储域已由其他服务占用。') throw error
    throw Error('无法连接或初始化 PostgreSQL，请检查依赖、权限和服务状态。')
  }
}
