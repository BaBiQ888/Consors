import { test } from 'node:test'
import assert from 'node:assert/strict'
import { getEventListeners } from 'node:events'
import { mkdtempSync, rmSync, existsSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { randomBytes } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { config } from '../backend/dist/providers/settings.js'
import { options, services } from '../backend/dist/bootstrap/services.js'
import { launchGroup } from '../backend/dist/bootstrap/postgres-services.js'
import {
  storageMode,
  connectionOptions,
  schemas,
} from '../backend/dist/infrastructure/storage/config.js'
import { database, parameters } from '../backend/dist/infrastructure/storage/database.js'
import { openEmployeeRepository } from '../backend/dist/modules/employees/application/recovery.js'

function directory(t) {
  const dir = mkdtempSync(join(tmpdir(), 'consors-config-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

test('M79.5 配置 · 明确选择，拒绝文件参数和远端明文，口令不会暴露', async (t) => {
  assert.equal(storageMode({}), 'sqlite')
  assert.throws(() => storageMode({ CONSORS_STORAGE: 'other' }))
  assert.throws(() => storageMode({ CONSORS_DATABASE_URL: 'invalid' }))
  assert.throws(() => database({}), /工作线程/)
  assert.equal(parameters(`SELECT 'what?', "?", ?, '?' || ?`), `SELECT 'what?', "?", $1, '?' || $2`)
  const dir = directory(t)
  const env = {
    CONSORS_STORAGE: 'postgres',
    CONSORS_DATABASE_URL: 'postgresql://u@sample.invalid/office',
  }
  const secret = join(dir, 'sample')
  writeFileSync(secret, 'fixture\n')
  env.CONSORS_DATABASE_PASSWORD_FILE = secret
  assert.equal(connectionOptions(env).ssl.rejectUnauthorized, true)
  assert.equal(connectionOptions(env).password, 'fixture')
  for (const suffix of ['?sslmode=disable', '?sslkey=x', '?password=fixture', '?options=x']) {
    assert.throws(
      () => connectionOptions({ ...env, CONSORS_DATABASE_URL: env.CONSORS_DATABASE_URL + suffix }),
      (error) => !error.message.includes('fixture'),
    )
  }
  env.CONSORS_DATABASE_URL = 'invalid'
  await assert.rejects(services(options([], env), env, dir))
  assert.equal(existsSync(join(dir, 'cloud.sqlite')), false)
})

test('M79.5 SQLite · 旧库基线、未来版本拒绝、关闭后释放资源', async (t) => {
  const dir = directory(t)
  const app = await services(options([], {}), {}, dir)
  await app.close()
  await app.close()
  assert.throws(() => app.resources.scope({ space: 'a', owner: 'b' }))
  for (const name of ['cloud', 'duty', 'harness']) {
    const db = new DatabaseSync(join(dir, name + '.sqlite'))
    assert.equal(db.prepare('PRAGMA user_version').get().user_version, name === 'harness' ? 3 : 1)
    db.close()
  }
  const file = join(dir, 'harness.sqlite')
  const db = new DatabaseSync(file)
  db.exec('PRAGMA user_version=4')
  db.close()
  assert.throws(() => openEmployeeRepository(file), /较新/)
  const read = new DatabaseSync(file)
  assert.equal(read.prepare('PRAGMA user_version').get().user_version, 4)
  read.close()
})

const url = process.env.CONSORS_TEST_DATABASE_URL
const live = { skip: !url && '需要独立临时 CONSORS_TEST_DATABASE_URL', timeout: 60000 }
async function group(t, domains) {
  const prefix = 'test_' + randomBytes(10).toString('hex') + '_'
  const env = { CONSORS_DATABASE_URL: url, CONSORS_STORAGE: 'postgres' }
  const station = await launchGroup(env, domains, config({}, true), prefix)
  t.after(async () => {
    await station.close()
    const { Client } = (await import('pg')).default
    for (const domain of domains) {
      const client = new Client(connectionOptions(env))
      await client.connect()
      try {
        await client.query('DROP SCHEMA ' + prefix + schemas[domain] + ' CASCADE')
      } finally {
        await client.end()
      }
    }
  })
  return station
}

test('M79.5 PG站点 · 登录、权限错误、请求上限与关闭', live, async (t) => {
  const app = await group(t, ['hosted'])
  assert.equal(app.harness, undefined)
  await assert.rejects(app.cloud.worker({}), { name: 'CloudError', status: 403 })
  const account = { username: 'workstation', password: 'test-only-password-0123' }
  const { session } = await app.cloud.request({ action: 'register', ...account })
  assert.deepEqual(await app.cloud.request({ action: 'list', session }), { items: [] })
  const started = performance.now()
  const latencies = []
  const initial = process.memoryUsage().rss
  let peak = initial
  for (let i = 0; i < 50; i++) {
    const before = performance.now()
    assert.equal((await app.cloud.request({ action: 'list', session })).items.length, 0)
    latencies.push(performance.now() - before)
    peak = Math.max(peak, process.memoryUsage().rss)
  }
  latencies.sort((a, b) => a - b)
  t.diagnostic(
    `登录后 50 次空目录查询合计 ${(performance.now() - started).toFixed(1)} ms，P95 ${latencies[47].toFixed(1)} ms，RSS 采样最大增量 ${peak - initial} B`,
  )
  const batch = await Promise.allSettled(
    Array.from({ length: 33 }, () => app.cloud.request({ action: 'station' })),
  )
  assert.equal(batch.filter((r) => r.status === 'fulfilled').length, 32)
  assert.equal(batch[32].reason.status, 503)
  await app.close()
  await assert.rejects(app.cloud.request({ action: 'station' }), { status: 503 })
})

test('M79.5 PG办公 · 同一员工队列、值班账本、跨单记忆与取消清理', live, async (t) => {
  const { harness, duty } = await group(t, ['employees', 'duty'])
  const scope = { client: 'c'.repeat(48), company: 'sample' }
  const controller = new AbortController()
  const read = () => harness.request({ ...scope, op: 'read' }, controller.signal)
  assert.deepEqual((await read()).tasks, [])
  assert.deepEqual((await duty.request({ ...scope, action: 'sync' })).jobs, [])
  const owner = 'lin'
  await harness.request({
    ...scope,
    op: 'submit',
    approved: true,
    id: 'sample_task',
    owner,
    engine: 'local',
    limit: 8,
    goal: '核对',
    source: '本次有 36 个名额',
    grants: [],
    employees: [
      {
        id: owner,
        name: '林',
        role: '编辑',
        profile: { tools: ['build_brief'], system: '', model: null },
      },
    ],
  })
  let state
  for (let i = 0; i < 100; i++) {
    state = await read()
    if (state.tasks[0].phase === 'done') break
    await delay(20)
  }
  assert.equal(state.tasks[0].phase, 'done')
  const { sessions } = await harness.request({ ...scope, op: 'sessions', owners: [owner] })
  assert.equal(sessions.length, 1)
  const person = { ...scope, owner, session: sessions[0].id }
  const first = await harness.request({ ...person, op: 'memory' })
  await harness.request({
    ...person,
    op: 'saveMemory',
    approved: true,
    revision: first.revision,
    title: '格式',
    text: '先核对日期',
  })
  const directory = await harness.request({
    ...scope,
    op: 'memoryIndex',
    members: [{ owner, session: person.session }],
  })
  assert.deepEqual(directory.items[0].titles, ['格式'])
  assert.ok(!JSON.stringify(directory).includes('先核对日期'))
  assert.equal(getEventListeners(controller.signal, 'abort').length, 0)
  const pending = read()
  controller.abort()
  await assert.rejects(pending)
  assert.equal(getEventListeners(controller.signal, 'abort').length, 0)
})
