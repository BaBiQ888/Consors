import { isMainThread, receiveMessageOnPort } from 'node:worker_threads'

// Only repository SQL goes through this translator. Values never enter the SQL
// text. DDL, function bodies and transaction commands use exec unchanged.
export function parameters(sql) {
  let index = 0
  return sql.replace(/'(?:''|[^'])*'|"(?:""|[^"])*"|\?/g, (token) =>
    token === '?' ? '$' + ++index : token,
  )
}

export function database({ port, state }, importing = false) {
  if (isMainThread) throw Error('同步数据库接口只允许在服务工作线程使用。')
  let closed = false
  function request(method, sql, values) {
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
    const reply = receiveMessageOnPort(port)?.message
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
  const db = {
    dialect: 'postgres',
    exec: (sql) => request('exec', sql),
    prepare(sql) {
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
          db.prepare('SELECT version FROM consors_migrations WHERE name=?').get(name)?.version ?? 0
        // A full chain supports both a fresh schema and an existing older
        // one. Legacy single-step callers must still reject a skipped version.
        const chain = Array.isArray(work)
        if (current > version || (chain ? work.length !== version : current < version - 1))
          throw Error('数据库版本不兼容。')
        if (current < version) {
          for (const install of chain ? work.slice(current) : [work])
            if (typeof install()?.then === 'function') throw Error('迁移必须同步执行。')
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
