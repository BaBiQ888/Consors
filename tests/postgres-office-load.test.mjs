import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { getEventListeners } from 'node:events'
import { test } from 'node:test'
import { setTimeout as pause } from 'node:timers/promises'
import { config } from '../backend/dist/providers/settings.js'
import { launchGroup } from '../backend/dist/bootstrap/postgres-services.js'
import { connectionOptions, schemas } from '../backend/dist/infrastructure/storage/config.js'

// Opt in only inside a disposable Compose network. The station is already
// running. The office group owns two new schemas and never opens hosted data.
const duration = process.env.CONSORS_TEST_OFFICE_SECONDS
test('M79.5 与 M85 · 隔离站点同网段办公线程限额、锁等待、持续读写和释放', {
  skip: !duration && '仅限专用临时 Compose 站点',
  timeout: 3720000,
}, async (t) => {
  assert.match(duration, /^[1-9]\d{0,3}$/)
  const seconds = Number(duration)
  assert.ok(seconds <= 3600)
  const { CONSORS_CONTAINER, CONSORS_DATABASE_URL, CONSORS_DATABASE_PASSWORD_FILE } = process.env
  assert.equal(CONSORS_CONTAINER, '1')
  assert.ok(CONSORS_DATABASE_URL === 'postgresql://consors_app@database:5432/consors')
  assert.ok(CONSORS_DATABASE_PASSWORD_FILE === '/run/secrets/consors_db')
  const env = {
    CONSORS_CONTAINER, CONSORS_DATABASE_URL, CONSORS_DATABASE_PASSWORD_FILE,
    CONSORS_STORAGE: 'postgres', CONSORS_PG_POOL_MAX: '2', CONSORS_PG_PROBE_MS: '2000',
    CONSORS_MONITOR_MS: '10000',
  }
  const { Client } = (await import('pg')).default
  const client = new Client({ ...connectionOptions(env), application_name: 'load-observer' })
  await client.connect()
  const domains = ['employees', 'duty']
  const prefix = 'test_' + randomBytes(10).toString('hex') + '_'
  const connections = async () => (await client.query(
    "SELECT count(*)::int AS count FROM pg_stat_activity WHERE datname=current_database() AND usename=current_user AND application_name='consors'",
  )).rows[0].count
  let app
  t.after(async () => {
    try {
      if (app) {
        await app.close()
        for (const domain of domains)
          await client.query('DROP SCHEMA ' + prefix + schemas[domain] + ' CASCADE')
      }
    } finally {
      await client.end()
    }
  })
  assert.equal(await connections(), 1)
  app = await launchGroup(env, domains, config({}, true), prefix)
  assert.equal(await connections(), 3)
  const scope = { client: 'd'.repeat(48), company: 'desk' }
  const { signal } = new AbortController()
  const read = () => app.harness.request({ ...scope, op: 'read' }, signal)
  const duty = () => app.duty.request({ ...scope, action: 'sync' })
  const burst = await Promise.allSettled(Array.from({ length: 33 }, () =>
    app.harness.request({ ...scope, op: 'read' })))
  assert.ok(burst.slice(0, 32).every((r) => r.status === 'fulfilled'))
  assert.equal(burst[32].reason.status, 503)
  await client.query('BEGIN')
  let blocked
  try {
    await client.query('LOCK TABLE ' + prefix + schemas.employees + '.m72_state IN ACCESS EXCLUSIVE MODE')
    const start = performance.now()
    await assert.rejects(read())
    blocked = Math.round(performance.now() - start)
    assert.ok(blocked >= 2900 && blocked < 10000)
  } finally {
    await client.query('ROLLBACK')
  }
  assert.deepEqual((await read()).tasks, [])
  const owner = 'editor'
  const start = performance.now()
  let cycles = 0, writes = 0, peak = 0, session
  const sample = () => {
    const { rss, heapUsed } = process.memoryUsage()
    peak = Math.max(peak, rss)
    return { ms: Math.round(performance.now() - start), cycles, writes, rss, heapUsed }
  }
  const first = sample()
  while (performance.now() - start < seconds * 1000) {
    if (cycles % 30 === 0) {
      // Hold the workload size steady after the first eight submissions.
      if (writes >= 8)
        await app.harness.request({ ...scope, op: 'remove', id: 'trial' + (writes - 8), approved: true })
      await app.harness.request({
        ...scope, op: 'submit', approved: true, id: 'trial' + writes, owner, engine: 'local',
        limit: 8, goal: '核对开放日座位数', source: '开放日 36 席。\n' + '合成资料。'.repeat(320),
        grants: [], employees: [{ id: owner, name: '林', role: '编辑',
          profile: { tools: ['build_brief'], system: '', model: null } }],
      })
      writes++
    }
    const board = await read()
    assert.equal(board.tasks.length, Math.min(writes, 8))
    assert.ok(board.tasks.every((task) => !['help', 'uncertain', 'stopped'].includes(task.phase)))
    if (cycles % 30 === 29) {
      assert.ok(board.tasks.every((task) => task.phase === 'done'))
      session ??= board.sessions[0].id
      assert.equal(board.sessions.length, 1)
      assert.equal(board.sessions[0].id, session)
      assert.equal(await connections(), 3)
    }
    assert.deepEqual((await duty()).jobs, [])
    assert.equal(getEventListeners(signal, 'abort').length, 0)
    cycles++
    const point = sample()
    if (cycles % 100 === 0) t.diagnostic(JSON.stringify(point))
    await pause(200)
  }
  for (let i = 0; i < 100 && (await read()).tasks.some((task) => task.phase !== 'done'); i++)
    await pause(50)
  assert.ok((await read()).tasks.every((task) => task.phase === 'done'))
  const last = sample()
  await app.close()
  assert.equal(await connections(), 1)
  t.diagnostic(JSON.stringify({ blocked, first, last, peak }))
})
