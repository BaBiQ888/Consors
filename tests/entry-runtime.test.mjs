import assert from 'node:assert/strict'
import { test } from 'node:test'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { setTimeout as delay } from 'node:timers/promises'
import { createHandler, httpListener } from '../backend/dist/http/gateway.js'
import { options, services } from '../backend/dist/bootstrap/services.js'
import { api } from '../shared/dist/contracts/api.js'
import { call, people } from './work-order-fixture.mjs'

const version = 'e'.repeat(64)
const company = 'library'
const client = 'b'.repeat(48)
const model = 'review'

async function office(t, choose) {
  const dir = await mkdtemp(join(tmpdir(), 'consors-entry-'))
  const seen = []
  const provider = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    const data = JSON.parse(JSON.parse(body).messages.at(-1).content)
    seen.push(data.employee)
    const reply = choose ? choose(data) :
      data.employee === people[1].name
        ? call('finish', { text: '周五开馆' })
        : data.history.some((e) => e.type === 'reply')
          ? call('finish', { text: '复核后确认周五开馆' })
          : call('request_review', { to: 'he', text: '请核实开放日期。' })
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(await reply.text())
  })
  const page = createServer()
  let app, listener
  t.after(async () => {
    for (const server of [page, provider]) {
      server.close()
      server.closeAllConnections()
    }
    await app?.close()
    await rm(dir, { recursive: true, force: true })
  })
  for (const server of [page, provider]) {
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
  }
  const destination = 'http://127.0.0.1:' + provider.address().port
  async function start(legacy = false) {
    if (listener) page.off('request', listener)
    await app?.close()
    const env = {
      CONSORS_PORT: String(page.address().port),
      CONSORS_MODEL: model,
      CONSORS_BASE_URL: destination + '/v1',
      CONSORS_RUNTIME_ENTRIES: legacy ? 'legacy' : 'duty,harness',
    }
    const config = options([], env)
    const { settings } = config
    app = await services(config, env, dir)
    const handle = createHandler(settings, null, fetch, app.duty, app.cloud, app.harness)
    listener = httpListener(handle, settings)
    page.on('request', listener)
    const session = await (await fetch(settings.origin)).json()
    assert.equal(session.entryWork, 1)
    assert.equal(session.entryFeedback, 1)
    assert.equal(!!session.agentRuntime, !legacy)
    return async (params, status = 200) => {
      const command = { client, company, ...params }
      const source = command.op ? 'harness' : 'duty'
      const response = await fetch(settings.origin + (legacy ? api[source] : api.agentRuntime), {
        method: 'POST',
        signal: AbortSignal.timeout(5000),
        headers: {
          'Content-Type': 'application/json',
          'X-Consors': session.token,
          origin: settings.origin,
        },
        body: JSON.stringify(legacy ? command : { version: 1, source, command }),
      })
      const data = await response.json()
      assert.equal(response.status, status, JSON.stringify(data).slice(0, 180))
      return legacy || !response.ok ? data : data.receipt
    }
  }
  const employees = people.slice(0, 2)
  const order = {
    op: 'submit',
    owner: 'lin',
    approved: true,
    engine: 'model',
    employees,
    limit: 6,
    goal: '请同事核对日期',
    source: '周五开馆',
    grants: [],
    routes: employees.map(({ id }) => ({ owner: id, alias: model, model, destination })),
  }
  const post = await start()
  await post({ action: 'limit', target: '', calls: 12, usd: null })
  return { post, start, seen, order }
}

async function final(post, origin) {
  for (let i = 0; i < 200; i++) {
    const page = await post({ op: 'entry', origin })
    if (['done', 'help', 'stopped'].includes(page.items[0]?.phase)) return page.items[0]
    await delay(10)
  }
  assert.fail('工作单未到预期阶段')
}

test('M81 原入口主单与同事共享项目额度，改回旧协议仍能按原版本验收', async (t) => {
  const { post, start, order, seen } = await office(t)
  const origin = { kind: 'chat', id: 'books' }
  const job = { ...order, id: 'review', origin: { ...origin, version } }
  await post({ action: 'limit', target: origin.id, calls: 3, usd: null })
  assert.deepEqual(await post(job), { accepted: true, id: job.id })
  const item = await final(post, origin)
  assert.equal(item.phase, 'done')
  assert.equal(item.used, 3)
  assert.equal(item.result, '复核后确认周五开馆')
  assert.deepEqual(seen, [people[0].name, people[1].name, people[0].name])
  const ledger = await post({ action: 'sync' })
  assert.equal(ledger.jobs.length, 3)
  assert.ok(ledger.jobs.every((r) => r.target === 'books'))
  const other = { kind: 'revision', id: origin.id }
  await post({ ...job, id: 'rewrite', origin: { ...other, version } })
  assert.equal((await final(post, other)).phase, 'help')
  const legacy = await start(true)
  assert.deepEqual(await legacy(job), { accepted: true, id: job.id })
  const accept = {
    op: 'acceptDelivery',
    approved: true,
    id: job.id,
    deliveryVersion: item.deliveryVersion,
  }
  await legacy({ ...accept, deliveryVersion: '0'.repeat(64) }, 400)
  assert.equal((await legacy(accept)).accepted, true)
  const current = await final(legacy, origin)
  assert.equal(current.review.decision, 'accepted')
  assert.equal(current.deliveryVersion, item.deliveryVersion)
  assert.equal((await legacy({ action: 'sync' })).totals.used, 3)
  assert.equal(seen.length, 3)
})

test('M81 会议在成员接手前用完额度时停止发送，议题之间不共享交稿', async (t) => {
  const { post, order, seen } = await office(t)
  const origin = { kind: 'meeting', id: 'weekly', topic: 0 }
  await post({ action: 'limit', target: origin.id, calls: 1, usd: null })
  await post({ ...order, id: 'discussion', origin: { ...origin, version } })
  const item = await final(post, origin)
  assert.equal(item.phase, 'help')
  assert.equal(item.deliveryVersion, undefined)
  assert.deepEqual(seen, [people[0].name])
  assert.equal((await post({ action: 'sync' })).totals.used, 1)
  assert.deepEqual((await post({ op: 'entry', origin: { ...origin, topic: 1 } })).items, [])
  await post({ op: 'entry', origin: { ...origin, topic: 4 } }, 400)
})

test('M81 两种网页协议都不能以即时派工登记周期计划的工作', async (t) => {
  const { post, start, order, seen } = await office(t)
  const origin = { kind: 'schedule', id: 'morning' }
  const job = { ...order, id: 'manual', origin: { ...origin, version } }
  await post(job, 400)
  const legacy = await start(true)
  await legacy(job, 400)
  assert.deepEqual((await legacy({ op: 'entry', origin })).items, [])
  assert.equal((await legacy({ action: 'sync' })).totals.used, 0)
  assert.deepEqual(seen, [])
})

test('M88 统一协议补证后重启，旧协议重放不会再次唤醒或计费', async (t) => {
  const { post, start, order, seen } = await office(t, ({ history }) => {
    const evidence = history.find((e) => e.type === 'wake')
    return evidence ? call('finish', { text: evidence.text }) :
      call('wait_for_event', { reason: '日期？', timeoutSeconds: 60 })
  })
  const id = 'report'
  const source = { kind: 'meeting', id: 'venue', topic: 1 }
  const origin = { ...source, version }
  await post({ ...order, id, origin })
  for (let i = 0; i < 150; i++) {
    const page = await post({ op: 'entry', origin: source })
    if (page.items[0]?.phase === 'listening') {
      assert.ok(!JSON.stringify(page).includes('日期？'))
      break
    }
    await delay(10)
  }
  const wait = await post({ op: 'entryWait', id, origin })
  assert.equal(wait.reason, '日期？')
  const command = {
    op: 'entryEvidence', origin, id, version: wait.version, revision: wait.revision,
    eventId: 'evidence', approved: true, text: '周六开馆',
  }
  await post({ ...command, origin: { ...origin, topic: 0 } }, 400)
  assert.equal((await post(command)).duplicate, false)
  const item = await final(post, source)
  assert.equal(item.result, command.text)
  const legacy = await start(true)
  assert.equal((await legacy(command)).duplicate, true)
  assert.equal((await legacy({ action: 'sync' })).totals.used, 2)
  assert.equal(seen.length, 2)
})
