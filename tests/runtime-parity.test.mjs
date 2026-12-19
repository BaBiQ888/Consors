import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { options, services } from '../backend/dist/bootstrap/services.js'
import { createHandler, httpListener } from '../backend/dist/http/gateway.js'
import { api } from '../shared/dist/contracts/api.js'
import { call, people } from './work-order-fixture.mjs'

const company = 'bookshop'
const owner = 'lin'
const model = 'loopback'
const employees = people.slice(0, 2)
const chat = {
  action: 'submit',
  ticket: {
    id: 'chat',
    kind: 'private',
    engine: 'model',
    name: model,
    target: 'chat',
    role: '编辑',
    prompt: '摘录书名',
    source: { id: 'doc', name: '书名.md', text: '私聊独有资料' },
    scope: { company, owner, source: 'doc', task: 'chat' },
  },
}

async function until(check) {
  for (let i = 0; i < 200; i++) {
    const result = await check()
    if (result) return result
    await delay(10)
  }
  assert.fail('未观察到预期的工作状态')
}

async function office(t, answer) {
  const dir = await mkdtemp(join(tmpdir(), 'consors-parity-'))
  const page = createServer()
  const seen = []
  const provider = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    const payload = JSON.parse(body)
    seen.push(payload)
    const reply = await answer(payload)
    if (!reply) return // The provider received the request but did not acknowledge it.
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(await reply.text())
  })
  let app, listener
  t.after(async () => {
    await app?.close()
    for (const server of [page, provider]) {
      server.close()
      server.closeAllConnections()
    }
    await rm(dir, { recursive: true, force: true })
  })
  for (const server of [page, provider]) {
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
  }
  const destination = 'http://127.0.0.1:' + provider.address().port
  const env = {
    CONSORS_PORT: String(page.address().port),
    CONSORS_BASE_URL: destination + '/v1',
    CONSORS_MODEL: model,
    CONSORS_INPUT_PER_MILLION: '1',
    CONSORS_OUTPUT_PER_MILLION: '2',
  }
  async function open() {
    if (listener) page.off('request', listener)
    await app?.close()
    const config = options([], env)
    const { settings } = config
    app = await services(config, env, dir)
    const handle = createHandler(settings, null, fetch, app.duty, app.cloud, app.harness)
    listener = httpListener(handle, settings)
    page.on('request', listener)
    async function send(data, legacy, status = 200) {
      const command = { client: 'c'.repeat(48), company, ...data }
      const source = data.op ? 'harness' : 'duty'
      const response = await fetch(settings.origin + (legacy ? api[source] : api.agentRuntime), {
        method: 'POST',
        signal: AbortSignal.timeout(5000),
        headers: {
          origin: settings.origin,
          'X-Consors': settings.token,
          'content-type': 'application/json',
        },
        body: JSON.stringify(legacy ? command : { version: 1, source, command }),
      })
      const value = await response.json()
      assert.equal(response.status, status, JSON.stringify(value).slice(0, 300))
      if (legacy || !response.ok) return value
      const { receipt, ...envelope } = value
      assert.deepEqual(envelope, { version: 1, source, action: data.op ?? data.action })
      return receipt
    }
    return {
      legacy: (data, status) => send(data, true, status),
      runtime: (data, status) => send(data, false, status),
    }
  }
  const post = await open()
  await post.legacy({ action: 'limit', target: '', calls: 8, usd: null })
  return { ...post, reopen: open, seen, destination }
}

test('M80 · 复核等待时负责人可办私聊，跨入口重放及重启保留同一会话、事件和费用', async (t) => {
  const gate = Promise.withResolvers()
  t.after(() => gate.resolve())
  const { runtime, legacy, reopen, seen, destination } = await office(t, async (payload) => {
    if (!payload.tools?.length)
      return Response.json({
        choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: '书名摘录' } }],
        usage: { prompt_tokens: 7, completion_tokens: 4 },
      })
    const input = JSON.parse(payload.messages.at(-1).content)
    if (input.employee === employees[1].name) {
      await gate.promise
      return call('finish', { text: '周五开放' })
    }
    if (input.history.some((e) => e.type === 'reply' && e.text.includes('周五')))
      return call('finish', { text: '已确认周五开放' })
    return call('request_review', { to: 'he', text: '请核对开放日期' })
  })
  const order = {
    op: 'submit',
    id: 'review',
    owner,
    employees,
    approved: true,
    engine: 'model',
    limit: 8,
    goal: '复核开放日期',
    source: '书店周五开放',
    grants: [],
    routes: employees.map(({ id }) => ({ owner: id, alias: model, model, destination })),
  }
  await runtime(order)
  await until(() => seen.length >= 2)
  assert.equal((await legacy(order)).tasks[0].phase, 'waiting')
  await legacy(chat)
  await runtime(chat)
  const sync = { action: 'sync' }
  const privateJob = await until(async () =>
    (await runtime(sync)).jobs.find((j) => j.id === 'chat' && j.status === 'done'),
  )
  const status = { op: 'workStatus', owner }
  const pending = await runtime(status)
  assert.deepEqual(pending, await legacy(status))
  assert.deepEqual(Object.fromEntries(pending.items.map((j) => [j.id, j.state])), {
    review: 'waiting',
    chat: 'done',
  })
  gate.resolve()
  const board = await until(async () => {
    const value = await legacy({ op: 'read' })
    return value.tasks[0].phase === 'done' && value
  })
  const [lead, peer] = board.tasks
  assert.equal(lead.result, '已确认周五开放')
  assert.equal(lead.history.filter((e) => e.type === 'reply').length, 1)
  assert.equal(board.sessions.length, 2)
  assert.equal(lead.session, privateJob.sessionId)
  assert.notEqual(lead.session, peer.session)
  assert.equal(privateJob.sessionTurn, 2)
  assert.equal(board.sessions.find((s) => s.owner === owner).turns, 3)
  assert.doesNotMatch(JSON.stringify(seen.at(-1)), /私聊独有资料|书名摘录/)
  const ledger = await runtime(sync)
  assert.deepEqual(ledger.totals, { used: 4, held: 0, amount: 60, unknown: 0 })
  const again = await reopen()
  await runtime(order, 403) // The previous page token must no longer authorize commands.
  const replay = await again.legacy(order)
  assert.deepEqual(replay.tasks, board.tasks)
  assert.deepEqual(replay.sessions, board.sessions)
  assert.deepEqual((await again.runtime(chat)).totals, ledger.totals)
  for (const changed of [
    { ...order, goal: '不同目标' },
    { ...chat, ticket: { ...chat.ticket, prompt: '不同指令' } },
  ]) {
    assert.deepEqual(await again.runtime(changed, 400), await again.legacy(changed, 400))
  }
  assert.deepEqual((await again.legacy(sync)).jobs, ledger.jobs)
  assert.equal(seen.length, 4)
})

test('M80 · 模型已收件但回执未知，重启后经旧入口重放不会再发或再扣费', async (t) => {
  const { runtime, legacy, reopen, seen } = await office(t, () => undefined)
  await runtime(chat)
  await until(() => seen.length === 1)
  const sync = { action: 'sync' }
  const before = await legacy(sync)
  assert.equal(before.jobs[0].status, 'calling')
  const again = await reopen()
  const replay = await again.legacy(chat)
  assert.equal(replay.jobs.length, 1)
  assert.equal(replay.jobs[0].status, 'uncertain')
  assert.equal(replay.jobs[0].called, before.jobs[0].called)
  assert.deepEqual(replay.totals, before.totals)
  assert.equal(replay.totals.used, 1)
  assert.equal((await again.runtime({ op: 'workStatus', owner })).items[0].state, 'uncertain')
  const { sessions } = await again.runtime({ op: 'sessions', owners: [owner] })
  assert.equal(sessions.length, 1)
  assert.equal(sessions[0].id, before.jobs[0].sessionId)
  assert.equal(sessions[0].turns, 1)
  assert.deepEqual((await again.runtime(sync)).jobs, replay.jobs)
  assert.equal(seen.length, 1)
})

test('M84 · 旧入口和统一内核共享订阅，换服务后旧批准不能跨版本，证据只计一次', async (t) => {
  const { runtime, legacy, reopen, seen, destination } = await office(t, (payload) => {
    const { history } = JSON.parse(payload.messages.at(-1).content)
    const observation = history.find((e) => e.type === 'wake')
    return observation?.text === '本次仅周二开放'
      ? call('finish', { text: '请周二来馆。' })
      : call('wait_for_event', { reason: '等最终日期', timeoutSeconds: 60 })
  })
  const id = 'day'
  await runtime({
    op: 'submit', id, owner, employees, approved: true, engine: 'model', limit: 4,
    goal: '确定对外通知', source: '', grants: [],
    routes: employees.map(({ id }) => ({ owner: id, alias: model, model, destination })),
  })
  const read = { op: 'read' }
  const { version, revision } = await until(async () => (await legacy(read)).tasks[0].wake)
  const command = { op: 'wake', id, version, revision, approved: true, mode: 'quiet' }
  await runtime({ ...command, action: 'submit' }, 400)
  await legacy(command)
  const submit = { ...command, revision: revision + 1, mode: 'evidence',
    eventId: 'confirmed', text: '本次仅周二开放' }
  const ack = await runtime(submit)
  assert.deepEqual(ack, { accepted: true, id, mode: 'evidence', version, revision: 2, duplicate: false })
  assert.equal((await legacy(submit)).duplicate, true)
  assert.equal(seen.length, 1)
  const next = await reopen()
  await next.runtime({ ...command, mode: 'resume' }, 400)
  await runtime(submit, 403)
  await next.legacy({ ...command, mode: 'resume', revision: ack.revision })
  const done = await until(async () => {
    const task = (await next.runtime(read)).tasks[0]
    return task.phase === 'done' && task
  })
  assert.equal(done.result, '请周二来馆。')
  assert.equal((await next.runtime(submit)).duplicate, true)
  assert.equal(seen.length, 2)
  assert.equal((await next.legacy({ action: 'sync' })).totals.used, 2)
})
