import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { isMainThread, receiveMessageOnPort, type MessagePort } from 'node:worker_threads'

export type SqlValue = SQLInputValue
export interface Statement<T> {
  get(...values: SqlValue[]): T | undefined
  all(...values: SqlValue[]): T[]
  run(...values: SqlValue[]): { changes: number | bigint }
}
export interface SQLiteStatement<T> extends Statement<T> {
  iterate(...values: SqlValue[]): IterableIterator<T>
  setReadBigInts(enabled: boolean): void
}
type Row = Record<string, unknown>
interface Connection {
  exec(sql: string): void
  close(): void
}
export interface SqliteDatabase extends Connection {
  dialect?: 'sqlite'
  prepare<T = Row>(sql: string): SQLiteStatement<T>
}
type Migration = () => unknown
export interface PostgresDatabase extends Connection {
  dialect: 'postgres'
  prepare<T = Row>(sql: string): Statement<T>
  migrate(name: string, version: number, work: Migration | Migration[]): void
}
export type Database = SqliteDatabase | PostgresDatabase
export const isPostgres = (db: Database): db is PostgresDatabase => db.dialect === 'postgres'

// The selected projection is specified by the repository issuing the SQL.
// SQLite returns plain records, including nulls. Do not coerce integer values.
export function sqliteDatabase(path: string): SqliteDatabase {
  const connection = new DatabaseSync(path)
  return {
    exec: (sql) => connection.exec(sql),
    close: () => connection.close(),
    prepare<T>(sql: string) {
      const statement = connection.prepare(sql)
      return {
        get: (...values: SqlValue[]) => statement.get(...values) as T | undefined,
        all: (...values: SqlValue[]) => statement.all(...values) as T[],
        run: (...values: SqlValue[]) => statement.run(...values),
        iterate: (...values: SqlValue[]) => statement.iterate(...values) as IterableIterator<T>,
        setReadBigInts: (enabled: boolean) => statement.setReadBigInts(enabled),
      }
    },
  }
}
export interface DatabaseHandle {
  port: MessagePort
  state: Int32Array<SharedArrayBuffer>
}
export type QueryMethod = 'exec' | 'get' | 'all' | 'run'

// Only repository SQL goes through this translator. Values never enter the SQL
// text. DDL, function bodies and transaction commands use exec unchanged.
export function parameters(sql: string) {
  let index = 0
  return sql.replace(/'(?:''|[^'])*'|"(?:""|[^"])*"|\?/g, (token) =>
    token === '?' ? '$' + ++index : token,
  )
}

export function database({ port, state }: DatabaseHandle, importing = false): PostgresDatabase {
  if (isMainThread) throw Error('同步数据库接口只允许在服务工作线程使用。')
  let closed = false
  function request<T>(method: QueryMethod, sql: string, values?: SqlValue[]): T {
    if (closed) throw Error('数据库连接已关闭。')
    Atomics.store(state, 0, 0)
    port.postMessage({ method, sql, values })
    // A response is posted before notification. Never reuse an ambiguous
    // connection after a timeout, including during rollback or shutdown.
    if (Atomics.wait(state, 0, 0, 16000) === 'timed-out') {
      port.postMessage({ method: 'timeout' })
      close()
      throw Error('数据库响应超时，须核对提交状态。')
    }
    const reply: { fatal?: boolean; code?: string; result: T } | undefined = receiveMessageOnPort(port)?.message
    if (!reply || reply.fatal) {
      close()
      throw Error('数据库连接中断，须核对提交状态。')
    }
    if (reply.code) throw Object.assign(Error('数据库操作失败。'), { code: reply.code })
    return reply.result
  }
  function close() {
    if (closed) return
    closed = true
    port.close()
  }
  const db: PostgresDatabase = {
    dialect: 'postgres',
    exec: (sql) => request('exec', sql),
    prepare<T>(sql: string): Statement<T> {
      const text = parameters(sql)
      return {
        get: (...args) => request('get', text, args),
        all: (...args) => request('all', text, args),
        run: (...args) => request('run', text, args),
      }
    },
    migrate(name, version, work) {
      if (!/^[a-z][a-z0-9_]{0,63}$/.test(name) || !Number.isSafeInteger(version) || version < 1)
        throw Error('数据库迁移标识不正确。')
      db.exec(importing ? 'SAVEPOINT install_schema' : 'BEGIN')
      try {
        db.exec(`CREATE TABLE IF NOT EXISTS consors_migrations (
          name text PRIMARY KEY, version integer NOT NULL CHECK(version > 0),
          installed_at timestamptz NOT NULL DEFAULT now())`)
        const current =
          db.prepare<{version: number}>('SELECT version FROM consors_migrations WHERE name=?').get(name)?.version ?? 0
        // A full chain supports both a fresh schema and an existing older
        // one. Legacy single-step callers must still reject a skipped version.
        const chain = Array.isArray(work)
        if (current > version || (chain ? work.length !== version : current < version - 1))
          throw Error('数据库版本不兼容。')
        if (current < version) {
          for (const install of chain ? work.slice(current) : [work]) {
            const result = install()
            if (result && typeof result === 'object' && 'then' in result && typeof result.then === 'function')
              throw Error('迁移必须同步执行。')
          }
          db.prepare(
            `INSERT INTO consors_migrations(name,version) VALUES(?,?)
            ON CONFLICT(name) DO UPDATE SET version=excluded.version,installed_at=now()`,
          ).run(name, version)
        }
        db.exec(importing ? 'RELEASE install_schema' : 'COMMIT')
      } catch (error) {
        db.exec(importing ? 'ROLLBACK TO install_schema' : 'ROLLBACK')
        throw error
      }
    },
    close,
  }
  return db
}
