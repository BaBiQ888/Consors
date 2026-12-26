import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFile, fork } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { connect, createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'
import { promisify } from 'node:util'
import { Worker, isMainThread, workerData } from 'node:worker_threads'
import { connectionOptions, schemas } from '../backend/dist/infrastructure/storage/config.js'
import { database } from '../backend/dist/infrastructure/storage/database.js'
import { leaseDatabases } from '../backend/dist/infrastructure/storage/postgres.js'
import { openEmployeeRepository } from '../backend/dist/modules/employees/application/recovery.js'
import { spaceOf } from '../backend/dist/modules/employees/application/sessions.js'
import { verifyInterruptedWork } from './interrupted-work.mjs'

const url = process.env.CONSORS_TEST_DATABASE_URL
const owner = 'editor'
const key = JSON.stringify(['fixture', 'office'])
const space = spaceOf(key)
const event = 'receipt1'
const command = promisify(execFile)

// Use an explicitly designated disposable local DB. No fallback to the service
// URL, libpq defaults or a production schema, even when running the child.
function target(value) {
  const options = connectionOptions({ CONSORS_DATABASE_URL: value })
  if (options.host !== '127.0.0.1' || options.ssl || !options.password ||
      !/^consors_test(?:_[a-z0-9_]+)?$/.test(options.database))
    throw Error('仅可使用回环地址、独立口令和 consors_test 临时库。')
  return options
}

function runRepository({ handle, seed }) {
  verifyRepository(openEmployeeRepository(undefined, database(handle)), seed)
}

// Exercise the exact recovery fixture off-line too. This verifies the journal
// invariants, not the PostgreSQL driver, process lock or dump utilities.
function verifyRepository(store, seed) {
  try {
    verifyInterruptedWork(store, seed)
    const session = store.sessionStore.advance(space, owner, 'reply', event)
    assert.equal(session.turns, 1)
    const state = store.read(key)
    if (seed) {
      // Commit an in-flight model call but do not send any model traffic.
      state.tasks.push({
        id: 'job', root: 'job', owner, session: session.id, engine: 'model',
        phase: 'thinking', attempts: 1, created: 1, updated: 1, history: [],
        usage: { input: 0, output: 0, unknown: 0 },
        pending: { id: 'external1', name: 'model', args: {} },
      })
      store.write(key, state)
    } else {
      const [item] = state.tasks
      assert.equal(item.session, session.id)
      assert.equal(item.phase, 'uncertain')
      assert.equal(item.attempts, 1)
      assert.equal(item.usage.unknown, 1)
      assert.deepEqual(item.receipts, ['external1'])
      assert.equal(item.history.filter((e) => e.type === 'recovery').length, 1)
      assert.equal(store.workStatus(key, { limit: 1 }).items[0].status, 'uncertain')
    }
  } finally {
    store.close()
  }
}

async function applyLease(bundle, seed) {
  const handle = bundle.handles.employees
  const worker = new Worker(new URL(import.meta.url), {
    workerData: { handle, seed }, transferList: [handle.port], env: {}, execArgv: [],
  })
  try {
    const [code] = await once(worker, 'exit', { signal: AbortSignal.timeout(20000) })
    assert.equal(code, 0)
  } finally {
    await worker.terminate()
  }
}

async function acquire(value, prefix, fail) {
  target(value)
  assert.match(prefix, /^test_[a-f0-9]{20}_$/)
  return leaseDatabases({ CONSORS_DATABASE_URL: value }, ['employees'], fail, prefix,
    { resumeTestSchema: true })
}

// A second OS process attempts to open the very same employee repository.
// Only the precise ownership error counts as contention.
async function contender(prefix, expected, address = url) {
  const p = fork(new URL(import.meta.url), ['claim', prefix], {
    env: { CONSORS_TEST_DATABASE_URL: address }, execArgv: [], stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
  })
  try {
    const [code] = await once(p, 'exit', { signal: AbortSignal.timeout(30000) })
    assert.equal(code, expected)
  } finally {
    if (p.exitCode === null && p.signalCode === null) p.kill()
  }
}

async function claim() {
  let lease
  try {
    lease = await acquire(url, process.argv[3], () => { process.exitCode = 1 })
    await applyLease(lease, false)
  } catch (error) {
    process.exitCode = error.message === 'PostgreSQL 存储域已由其他服务占用。' ? 2 : 1
  } finally {
    await lease?.close()
  }
}

// Break only our own connection. No server-wide settings, connection
// termination privileges or modifications to the database daemon.
async function relay(port) {
  let front, back
  function disconnect() {
    front?.destroy()
    back?.destroy()
  }
  const server = createServer((socket) => {
    if (front) return socket.destroy()
    front = socket
    back = connect(port, '127.0.0.1')
    for (const stream of [front, back]) stream.on('error', disconnect).on('close', disconnect)
    front.pipe(back).pipe(front)
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const forwarded = new URL(url)
  forwarded.port = String(server.address().port)
  return {
    url: forwarded.href, disconnect,
    close() {
      disconnect()
      return new Promise((resolve) => server.close(resolve))
    },
  }
}

async function lockCount(client, schema) {
  const result = await client.query(`SELECT count(*)::int AS n FROM pg_locks
    WHERE locktype='advisory' AND granted AND classid=187416 AND objsubid=2
      AND database=(SELECT oid FROM pg_database WHERE datname=current_database())
      AND objid::bigint=(hashtext($1)::bigint & 4294967295)`, [schema])
  return result.rows[0].n
}

async function checkReleased(client, schema) {
  // The server may observe the TCP close a moment after the local socket.
  for (let i = 0; i < 80; i++) {
    if (await lockCount(client, schema) === 0) return
    await pause(25)
  }
  assert.fail('员工库锁尚未释放。')
}

async function checkRows(client, schema) {
  const args = [space, owner, event]
  const query = 'SELECT turn FROM ' + schema + '.employee_events WHERE space=$1 AND owner=$2 AND event=$3'
  const rows = await client.query(query, args)
  assert.deepEqual(rows.rows, [{ turn: '1' }])
  await client.query('BEGIN')
  try {
    // Check index eligibility, not the optimizer's preferences for one row.
    await client.query('SET LOCAL enable_seqscan=off')
    const plan = await client.query('EXPLAIN (FORMAT JSON, COSTS OFF) ' + query, args)
    assert.match(JSON.stringify(plan.rows), /employee_events_pkey|employee_event_tail/)
  } finally {
    await client.query('ROLLBACK')
  }
  const result = await client.query('SELECT id FROM ' + schema + '.employee_sessions WHERE space=$1 AND owner=$2',
    [space, owner])
  assert.equal(result.rows.length, 1)
  return result.rows[0].id
}

async function restore(client, options, schema, owned) {
  const folder = await mkdtemp(join(tmpdir(), 'consors-pg-'))
  const file = join(folder, 'copy.dump')
  const env = {
    PATH: process.env.PATH, PGHOST: options.host, PGPORT: String(options.port), PGDATABASE: options.database,
    PGUSER: options.user, PGPASSWORD: options.password, PGSSLMODE: 'disable', PGCONNECT_TIMEOUT: '5',
  }
  async function run(program, args) {
    try {
      await command(program, ['--no-password', ...args], { env, timeout: 20000, maxBuffer: 256 * 1024 })
    } catch {
      throw Error(program + ' 未完成，请核对客户端版本、目录权限及临时库。')
    }
  }
  try {
    await run('pg_dump', ['--format=custom', '--schema=' + schema, '--file=' + file])
    const saved = schema + '_saved'
    await client.query('ALTER SCHEMA ' + schema + ' RENAME TO ' + saved)
    owned.clear()
    owned.add(saved)
    await run('pg_restore', ['--single-transaction', '--no-owner', '--no-privileges', '--dbname=' + options.database, file])
    owned.add(schema)
  } finally {
    await rm(folder, { recursive: true, force: true })
  }
}

async function verifyRecovery() {
  const options = target(url)
  const prefix = 'test_' + randomBytes(10).toString('hex') + '_'
  const schema = prefix + schemas.employees
  const { Client } = (await import('pg')).default
  const admin = new Client(options)
  let disconnected = false
  admin.on('error', () => { disconnected = true })
  try {
    await admin.connect()
    const check = await admin.query(
      'SELECT current_database()=$1 AND current_user=$2 AS verified', [options.database, options.user],
    )
    assert.equal(check.rows[0].verified, true)
    await admin.query('CREATE SCHEMA ' + schema)
    const owned = new Set([schema])
    try {
      const proxy = await relay(options.port)
      let failed = 0
      try {
        const lease = await acquire(proxy.url, prefix, () => { failed++ })
        try {
          await applyLease(lease, true)
          assert.equal(await lease.probe(), true)
          assert.equal(lease.health().connections, 1)
          assert.equal(await lockCount(admin, schema), 1)
          await contender(prefix, 2)
          assert.equal(failed, 0)
          proxy.disconnect()
          for (let i = 0; i < 100 && !failed; i++) await pause(50)
          assert.equal(failed, 1)
        } finally {
          await lease.close()
          assert.equal(lease.health().connections, 0)
        }
      } finally {
        await proxy.close()
      }
      await checkReleased(admin, schema)
      const employee = await checkRows(admin, schema)
      await contender(prefix, 0)
      await checkReleased(admin, schema)
      assert.equal(await checkRows(admin, schema), employee)
      await restore(admin, options, schema, owned)
      await contender(prefix, 0)
      await checkReleased(admin, schema)
      assert.equal(await checkRows(admin, schema), employee)
    } finally {
      await admin.query('DROP SCHEMA ' + [...owned].join(', ') + ' CASCADE')
      assert.equal(disconnected, false)
    }
  } finally {
    await admin.end()
  }
}

// An operator controls the two disposable clusters. This test has no server
// control credentials and never executes a stop or promotion command.
async function verifyFailover(standbyURL) {
  const primary = target(url)
  const standby = target(standbyURL)
  assert.notEqual(primary.port, standby.port)
  assert.equal(primary.database, standby.database)
  assert.equal(primary.user, standby.user)
  const { Client } = (await import('pg')).default
  const reader = new Client(standby)
  const prefix = 'test_' + randomBytes(10).toString('hex') + '_'
  const schema = prefix + schemas.employees
  const recovering = async () => (await reader.query('SELECT pg_is_in_recovery() AS active')).rows[0].active
  let promoted = false
  let failures = 0
  await reader.connect()
  try {
    assert.equal(await recovering(), true)
    const lease = await leaseDatabases({ CONSORS_DATABASE_URL: url }, ['employees'],
      () => { failures++ }, prefix)
    try {
      await applyLease(lease, true)
      assert.equal(await lease.probe(), true)
      await contender(prefix, 2)
      // Wait for the final commit, not merely the schema creation or an early event.
      const writer = new Client(primary)
      let position
      try {
        await writer.connect()
        position = (await writer.query('SELECT pg_current_wal_lsn() AS pos')).rows[0].pos
      } finally {
        await writer.end()
      }
      let caughtUp = false
      for (let i = 0; i < 150 && !caughtUp; i++) {
        const result = await reader.query('SELECT pg_last_wal_replay_lsn() >= $1::pg_lsn AS ready', [position])
        caughtUp = result.rows[0].ready
        if (!caughtUp) await pause(100)
      }
      assert.equal(caughtUp, true)
      const session = await checkRows(reader, schema)
      assert.equal(failures, 0)
      console.log('已核对备库事件。仅限隔离测试集群，请停旧主库后提升备库。')
      for (let i = 0; i < 450 && (!failures || await recovering()); i++) await pause(200)
      assert.equal(failures, 1)
      assert.equal(await recovering(), false)
      promoted = true
      assert.equal(await lease.probe(), false)
      await lease.close()
      assert.equal(lease.health().connections, 0)
      await contender(prefix, 0, standbyURL)
      await checkReleased(reader, schema)
      await contender(prefix, 0, standbyURL)
      await checkReleased(reader, schema)
      assert.equal(await checkRows(reader, schema), session)
    } finally {
      await lease.close()
    }
  } finally {
    try {
      if (promoted) await reader.query('DROP SCHEMA ' + schema + ' CASCADE')
    } finally {
      await reader.end()
    }
  }
}

if (!isMainThread) runRepository(workerData)
else if (process.send && process.argv[2] === 'claim') await claim()
else {
  test('M91 原生恢复隔离门禁仅允许显式指定的本机临时库', () => {
    const local = 'postgresql://tester@127.0.0.1:5432/consors_test'
    const fixture = new URL(local)
    fixture.password = randomBytes(12).toString('hex')
    assert.equal(target(fixture.href).database, 'consors_test')
    assert.throws(() => target(local))
    assert.throws(() => target(undefined))
    fixture.pathname = '/production'
    assert.throws(() => target(fixture.href))
    fixture.pathname = '/consors_test'
    fixture.hostname = 'db.example.invalid'
    assert.throws(() => target(fixture.href))
  })
  test('M91 以 SQLite 检查恢复夹具，未决调用重启两次仅登记一次', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'consors-recovery-'))
    try {
      const file = join(dir, 'fixture.sqlite')
      verifyRepository(openEmployeeRepository(file), true)
      verifyRepository(openEmployeeRepository(file), false)
      verifyRepository(openEmployeeRepository(file), false)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
  if (process.env.CONSORS_TEST_STANDBY_URL) {
    test('M85 主备切换后新进程接管在途工单，不重记回执', { timeout: 150000 }, async () => {
      await verifyFailover(process.env.CONSORS_TEST_STANDBY_URL)
    })
  }
  test('M91 原生 PostgreSQL 双进程争用、断流、接管与备份恢复仅保留一次回执', {
    timeout: 180000, skip: !url && '需要独立回环 CONSORS_TEST_DATABASE_URL',
  }, async () => {
    try {
      await verifyRecovery()
    } catch (error) {
      if (error instanceof assert.AssertionError) throw error
      throw Error('原生恢复复验中断。请核对临时库、配套工具与隔离环境。')
    }
  })
}
