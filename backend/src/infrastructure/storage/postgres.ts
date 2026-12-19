import type { PoolClient } from 'pg'
import type { MessagePort } from 'node:worker_threads'
import type { Environment, StorageDomain } from './config.ts'
import type { DatabaseHandle, QueryMethod, SqlValue } from './database.ts'
import { MessageChannel } from 'node:worker_threads'
import { connectionOptions, schemas } from './config.ts'

type Query = { method: QueryMethod; sql: string; values?: SqlValue[] } |
  { method: 'timeout'; sql?: never; values?: never }

function safeInteger(value: string) {
  const n = Number(value)
  if (!Number.isSafeInteger(n)) throw Error('数据库整数超出精确范围。')
  return n
}

// A pinned session owns its schema, advisory lock and all nested transactions.
// Never reconnect behind a running state machine or replay a failed write.
export async function leaseDatabases(env: Environment, domains: StorageDomain[], onFailure: () => void, prefix = '') {
  if (prefix && !/^test_[a-f0-9]{20}_$/.test(prefix)) throw Error('测试命名空间无效。')
  const options = connectionOptions(env)
  if (
    !domains.length ||
    new Set(domains).size !== domains.length ||
    domains.some((name) => !Object.hasOwn(schemas, name))
  )
    throw Error('存储域无效。')
  const { default: pg } = await import('pg')
  const pool = new pg.Pool({
    ...options,
    max: domains.length,
    allowExitOnIdle: true,
    types: {
      getTypeParser(oid, format) {
        if (format !== 'binary' && (oid === 20 || oid === 1700)) return safeInteger
        return pg.types.getTypeParser(oid, format)
      },
    },
  })
  const handles: Record<string, DatabaseHandle> = {}
  const leases: { client: PoolClient; port: MessagePort; ended: Promise<void> }[] = []
  let closing: Promise<void> | undefined,
    failed = false
  function fail() {
    if (!closing && !failed) {
      failed = true
      onFailure()
    }
  }
  pool.on('error', fail)
  function close() {
    return (closing ??= (async () => {
      for (const { client, port } of leases) {
        port.close()
        // Destroy rather than requeue a connection with a session lock.
        client.release(true)
      }
      // Pool.end can resolve once release(true) removes the last lease,
      // before the socket has actually dropped its advisory lock.
      await pool.end()
      let timer: NodeJS.Timeout | undefined
      try {
        await Promise.race([
          Promise.all(leases.map(lease => lease.ended)),
          new Promise(resolve => { timer = setTimeout(resolve, 3000) }),
        ])
      } finally {
        clearTimeout(timer)
      }
    })())
  }
  try {
    for (const domain of domains) {
      const client = await pool.connect()
      const { port1, port2 } = new MessageChannel()
      const state = new Int32Array(new SharedArrayBuffer(4))
      const ended = new Promise<void>(resolve => client.once('end', resolve))
      leases.push({ client, port: port1, ended })
      client.on('error', fail)
      client.on('end', fail)
      const schema = prefix + schemas[domain]
      const lock = await client.query(
        'SELECT pg_try_advisory_lock(187416, hashtext($1)) AS owned',
        [schema],
      )
      if (!lock.rows[0]?.owned) throw Error('PostgreSQL 存储域已由其他服务占用。')
      await client.query((prefix ? 'CREATE SCHEMA ' : 'CREATE SCHEMA IF NOT EXISTS ') + schema)
      await client.query('SET search_path TO ' + schema)
      if ((await client.query('SELECT current_schema() AS name')).rows[0]?.name !== schema)
        throw Error('存储域不可用。')
      port1.on('message', async ({ method, sql, values }: Query) => {
        if (method === 'timeout') return fail()
        let reply: { result?: unknown; fatal?: boolean; code?: string }
        try {
          const answer = await client.query(sql, values)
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
        port1.postMessage(reply)
        Atomics.store(state, 0, 1)
        Atomics.notify(state, 0)
        if (reply.fatal) fail()
      })
      handles[domain] = { port: port2, state }
    }
    if (failed) throw Error()
    return { handles, close }
  } catch (error) {
    await close()
    if (error instanceof Error && error.message === 'PostgreSQL 存储域已由其他服务占用。') throw error
    throw Error('无法连接或初始化 PostgreSQL，请检查依赖、权限和服务状态。')
  }
}
