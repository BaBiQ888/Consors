import assert from 'node:assert/strict'
import { EventEmitter, once } from 'node:events'
import { setImmediate as flush } from 'node:timers/promises'
import { test } from 'node:test'
import { leaseDatabases } from '../backend/dist/infrastructure/storage/postgres.js'
import { poolLimits } from '../backend/dist/infrastructure/storage/config.js'

const env = { CONSORS_DATABASE_URL: 'postgresql://example@127.0.0.1/isolated' }
const row = (value) => ({ rows: [value], rowCount: 1 })

// Exercise the real worker bridge and lease lifecycle with a controlled
// driver. No sockets, connection strings or schema names enter health().
function adapter(t, hook = () => {}) {
  const clients = []
  let failures = 0, ended = 0, max
  class Session extends EventEmitter {
    sql = []
    released = 0
    async query(sql, values) {
      this.sql.push(sql)
      if (sql.includes('pg_try_advisory_lock')) this.schema = values[0]
      const reply = hook(this, sql, values)
      if (reply !== undefined) return reply
      if (sql.includes('pg_try_advisory_lock')) return row({ owned: true })
      if (sql.includes('pg_catalog.pg_locks')) return row({ healthy: values[0] === this.schema })
      return row({ name: this.schema })
    }
    release(destroy) {
      assert.equal(destroy, true)
      this.released++
      this.emit('end')
    }
  }
  class Pool extends EventEmitter {
    constructor(options) {
      super()
      max = options.max
    }
    async connect() {
      const client = new Session()
      clients.push(client)
      return client
    }
    async end() { ended++ }
  }
  async function open(extra = {}, domains = ['employees'], prefix = '', options = {}) {
    const group = await leaseDatabases({ ...env, ...extra }, domains, () => { failures++ },
      prefix, { driver: { Pool }, ...options })
    t.after(() => group.close())
    return group
  }
  return { clients, open, status: () => ({ failures, ended, max }) }
}

async function exec(group, sql, domain = 'employees') {
  const { port } = group.handles[domain]
  const result = once(port, 'message')
  port.postMessage({ method: 'exec', sql })
  return (await result)[0]
}

test('M91 按域预检连接上限，独占连接不重复借用，关闭幂等且不触发故障', async (t) => {
  assert.deepEqual(poolLimits({}, 2), { max: 2, probeMs: 15000 })
  const f = adapter(t)
  for (const value of ['0', '1', '65', '3.5', '03', '1e2', ''])
    await assert.rejects(f.open({ CONSORS_PG_POOL_MAX: value }, ['employees', 'duty']), /POOL_MAX/)
  for (const value of ['999', '300001', '-1000', ' 15000'])
    await assert.rejects(f.open({ CONSORS_PG_PROBE_MS: value }), /PROBE_MS/)
  assert.equal(f.clients.length, 0)
  const g = await f.open({ CONSORS_PG_POOL_MAX: '5' }, ['employees', 'duty'])
  assert.equal(f.clients.length, 2)
  assert.equal(await g.probe(), true)
  assert.deepEqual(g.health(), {
    state: 'ready', max: 5, connections: 2, busy: 0, probes: 2, failures: 0,
  })
  await Promise.all([g.close(), g.close()])
  assert.equal(await g.probe(), false)
  assert.equal(g.health().state, 'closed')
  assert.equal(g.health().connections, 0)
  assert.deepEqual(f.status(), { max: 5, ended: 1, failures: 0 })
  assert.deepEqual(f.clients.map((c) => c.released), [1, 1])
})

test('M91 事务和业务执行期间不插探测，约束错误与回滚保存点不会提前恢复探测', async (t) => {
  const waiting = Promise.withResolvers()
  const entered = Promise.withResolvers()
  const f = adapter(t, (_, sql) => {
    if (sql === 'write') throw Object.assign(Error('内部参数'), { code: '23505' })
    if (sql === 'slow') {
      entered.resolve()
      return waiting.promise
    }
  })
  const g = await f.open()
  for (const sql of ['BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY', 'SAVEPOINT a', 'write',
    'ROLLBACK TO a; RELEASE a']) {
    const answer = await exec(g, sql)
    if (sql === 'write') assert.deepEqual(answer, { code: '23505' })
    assert.equal(await g.probe(), true)
    assert.equal(g.health().busy, 1)
  }
  await exec(g, 'ROLLBACK')
  assert.equal(g.health().probes, 0)
  const slow = exec(g, 'slow')
  await entered.promise
  await g.probe()
  assert.equal(g.health().probes, 0)
  waiting.resolve(row({}))
  await slow
  assert.equal(await g.probe(), true)
  assert.equal(g.health().probes, 1)
})

test('M91 探测合并，失去锁时等待中的写入不发送且新业务不会触发透明重连', async (t) => {
  const hold = Promise.withResolvers()
  const f = adapter(t, (_, sql) => sql.includes('pg_catalog.pg_locks') ? hold.promise : undefined)
  const g = await f.open()
  const first = g.probe()
  const second = g.probe()
  const write = exec(g, 'must not execute')
  // Wait for the request to reach the bridge before failing the probe.
  await flush()
  await flush()
  hold.resolve(row({ healthy: false }))
  assert.deepEqual(await Promise.all([first, second]), [false, false])
  assert.deepEqual(await write, { fatal: true })
  await g.close()
  assert.equal(f.clients.length, 1)
  assert.equal(f.clients[0].sql.includes('must not execute'), false)
  assert.deepEqual(g.health(), {
    state: 'failed', max: 1, connections: 0, busy: 0, probes: 1, failures: 1,
  })
  assert.deepEqual(f.status(), { max: 1, ended: 1, failures: 1 })
})

test('M91 周期探测超时只退出一次，关闭后迟到的探测与连接事件不重启定时器', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] })
  const hold = Promise.withResolvers()
  const f = adapter(t, (_, sql) => sql.includes('pg_catalog.pg_locks') ? hold.promise : undefined)
  const g = await f.open({ CONSORS_PG_PROBE_MS: '1000' })
  t.mock.timers.tick(1000)
  assert.equal(g.health().probes, 1)
  t.mock.timers.tick(1999)
  assert.equal(g.health().state, 'ready')
  t.mock.timers.tick(1)
  await flush()
  assert.equal(g.health().state, 'failed')
  await g.close()
  hold.resolve(row({ healthy: true }))
  f.clients[0].emit('error', Error('内部详情'))
  t.mock.timers.tick(30000)
  await flush()
  assert.equal(g.health().probes, 1)
  assert.equal(f.status().failures, 1)
  assert.equal(f.clients[0].released, 1)
})

test('M91 多域部分启动失败释放全部已借连接，测试恢复只允许已有隔离 schema', async (t) => {
  const f = adapter(t, (c, sql) =>
    c.schema === 'consors_duty' && sql.includes('pg_try_advisory_lock') ? row({ owned: false }) : undefined)
  await assert.rejects(f.open({}, ['employees', 'duty']), /占用/)
  assert.deepEqual(f.clients.map((c) => c.released), [1, 1])
  assert.equal(f.status().ended, 1)
  const resume = { resumeTestSchema: true }
  await assert.rejects(f.open({}, ['employees'], '', resume), /独立测试/)
  await f.open({}, ['employees'], 'test_' + 'a'.repeat(20) + '_', resume)
  assert.equal(f.clients[2].sql.some((s) => s.startsWith('CREATE SCHEMA')), false)
})

test('M91 已发写入结果未知时只反馈故障，不重放 SQL、不泄露参数', async (t) => {
  const f = adapter(t, (_, sql) => {
    if (sql === 'unknown') throw Object.assign(Error('内部参数'), { code: '08006' })
  })
  const g = await f.open()
  assert.deepEqual(await exec(g, 'unknown'), { fatal: true })
  await g.close()
  assert.deepEqual(f.clients[0].sql.filter((sql) => sql === 'unknown'), ['unknown'])
  assert.equal(f.status().failures, 1)
  assert.doesNotMatch(JSON.stringify(g.health()), /内部参数|08006|consors|isolated|example/)
})
