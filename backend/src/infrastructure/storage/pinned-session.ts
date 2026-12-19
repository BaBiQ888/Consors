import type { PoolClient } from 'pg'
import type { SqlValue } from './database.ts'

// The pg service worker issues synchronous statements and uses explicit
// transaction boundaries. A probe may not run between BEGIN and COMMIT,
// including after a SQL error or a rollback to a nested savepoint.
export class PinnedSession {
  readonly #client: PoolClient
  readonly #schema: string
  #transaction = false
  #running = false
  #probing?: Promise<boolean>
  #cancel?: () => void
  #closed = false

  constructor(client: PoolClient, schema: string) {
    this.#client = client
    this.#schema = schema
  }

  get busy() {
    return this.#transaction || this.#running || !!this.#probing
  }

  async query(sql: string, values?: SqlValue[]) {
    if (this.#running) throw Error('存储域正在执行请求。')
    this.#running = true
    try {
      if (this.#probing && !(await this.#probing)) throw Error('连接探测失败。')
      if (this.#closed) throw Error('存储域已关闭。')
      const result = await this.#client.query(sql, values)
      if (/^\s*(?:BEGIN\b|START\s+TRANSACTION\b)/i.test(sql)) this.#transaction = true
      if (/^\s*(?:COMMIT|ROLLBACK)\s*;?\s*$/i.test(sql)) this.#transaction = false
      return result
    } finally {
      this.#running = false
    }
  }

  probe() {
    if (this.#probing) return this.#probing
    if (this.#closed) return Promise.resolve(false)
    if (this.busy) return Promise.resolve(true)
    // Bound the time a new request can spend behind a probe. Even the
    // driver's 12s query deadline must fit inside the worker's 16s wait.
    const result = new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => resolve(false), 2000)
      this.#cancel = () => {
        clearTimeout(timer)
        resolve(false)
      }
      void this.#client.query(
        `SELECT current_schema()::text = $1::text AND EXISTS (
           SELECT 1 FROM pg_catalog.pg_locks WHERE locktype='advisory'
             AND pid=pg_backend_pid() AND granted AND classid=187416
             AND objid::bigint=(hashtext($1::text)::bigint & 4294967295) AND objsubid=2
         ) AS healthy`,
        [this.#schema],
      ).then((reply) => resolve(reply.rows[0]?.healthy === true), () => resolve(false))
    })
    this.#probing = result.catch(() => false).finally(() => {
      this.#cancel?.()
      this.#cancel = undefined
      this.#probing = undefined
    })
    return this.#probing
  }

  close() {
    if (this.#closed) return
    this.#closed = true
    this.#cancel?.()
    this.#client.release(true)
  }
}
