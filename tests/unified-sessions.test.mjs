import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { DatabaseSync } from 'node:sqlite'
import { createServer } from 'node:http'
import { once, getEventListeners } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'
import { services, options } from '../backend/dist/bootstrap/services.js'
import { createHandler, httpListener } from '../backend/dist/http/gateway.js'
import { openEmployeeRepository } from '../backend/dist/modules/employees/application/recovery.js'
import { createSessions, spaceOf } from '../backend/dist/modules/employees/application/sessions.js'
import { openHarness } from '../backend/dist/modules/employees/runtime.js'

const client = 'c'.repeat(48),
  company = 'bookshop',
  owner = 'lin',
  key = JSON.stringify([client, company])
const space = spaceOf(key)
const person = {
  id: owner,
  name: '林',
  role: '编辑',
  profile: { tools: ['build_brief'], system: '', model: null },
}
function task(id) {
  return {
    op: 'submit',
    approved: true,
    id,
    owner,
    engine: 'local',
    limit: 8,
    goal: '提取要点',
    source: '单独授权的 36 个名额',
    grants: [],
    employees: [person],
  }
}
function ticket(id, kind = 'private', by = owner) {
  return {
    id,
    kind,
    engine: 'model',
    name: 'loopback',
    target: id,
    role: '编辑',
    prompt: '整理' + id,
    source: { id: 'doc', name: id + '.md', text: '仅供' + id + '查看的原文。' },
    scope: { company, owner: by, source: 'doc', task: id },
    ...(kind === 'revision' ? { feedback: { note: '保留标题', action: 'model' } } : {}),
  }
}
async function until(fn) {
  for (let i = 0; i < 180; i++) {
    const value = await fn()
    if (value) return value
    await delay(8)
  }
  assert.fail('等待员工状态超时')
}
async function dirFor(t) {
  const root = await mkdtemp(join(tmpdir(), 'consors-sessions-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  return root
}
async function listen(t, handler) {
  const server = createServer(handler)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    server.close()
    server.closeAllConnections()
  })
  return server
}

test('实际双端口 · 私聊暂停时其他员工可以交稿，同员工会议、返工、自主派工和脚本共用会话', async (t) => {
  const dir = await dirFor(t)
  const inputs = []
  const gate = Promise.withResolvers()
  t.after(() => gate.resolve())
  const model = await listen(t, async (req, res) => {
    let text = ''
    for await (const part of req) text += part
    inputs.push(JSON.parse(text))
    if (inputs.length === 1) await gate.promise
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(
      JSON.stringify({
        choices: [
          {
            finish_reason: 'stop',
            message: { role: 'assistant', content: '# 活动\n\n请核对会议时间。' },
          },
        ],
        usage: { prompt_tokens: 12, completion_tokens: 8 },
      }),
    )
  })
  const api = await listen(t)
  const env = {
    CONSORS_PORT: String(api.address().port),
    CONSORS_MODEL: 'loopback',
    CONSORS_BASE_URL: 'http://127.0.0.1:' + model.address().port + '/v1',
  }
  const config = options([], env)
  const { settings } = config
  const app = await services(config, env, dir)
  t.after(() => app.close())
  const handle = createHandler(settings, '<head></head>', fetch, app.duty, app.cloud, app.harness)
  api.on('request', httpListener(handle, settings))
  async function post(name, body) {
    const res = await fetch(settings.origin + '/api/' + name, {
      method: 'POST',
      headers: {
        origin: settings.origin,
        'X-Consors': settings.token,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ client, company, ...body }),
    })
    const value = await res.json()
    assert.equal(res.status, 200, JSON.stringify(value).slice(0, 300))
    return value
  }
  const call = (body) => post('harness', body)
  const send = (ticket) => post('duty', { action: 'submit', ticket })
  const jobs = async () => (await post('duty', { action: 'sync' })).jobs
  const done = async (id) =>
    until(async () => {
      const job = (await jobs()).find((j) => j.id === id)
      if (['failed', 'needsInput', 'uncertain'].includes(job?.status))
        assert.fail(JSON.stringify(job))
      return job?.status === 'done' && job
    })
  await post('duty', { action: 'limit', target: '', calls: 8, usd: null })
  await send(ticket('private1'))
  await until(() => inputs.length === 1)
  const [first] = (await call({ op: 'sessions', owners: [owner] })).sessions
  assert.equal(first.turns, 1)
  await assert.rejects(
    app.harness.request({
      client,
      company,
      op: 'preference',
      owner,
      session: first.id,
      approved: true,
      previous: '',
      text: '不可改动',
    }),
    /结束/,
  )
  await call(task('autonomous'))
  await send(ticket('other', 'private', 'mei'))
  assert.notEqual((await done('other')).sessionId, first.id)
  assert.equal((await call({ op: 'read' })).tasks[0].phase, 'queued')
  await call(task('willstop'))
  await call({ op: 'stop', id: 'willstop' })
  await send(ticket('meeting', 'reply'))
  await send(ticket('redo', 'revision'))
  assert.equal(inputs.length, 2)
  const status = (filter = {}) => call({ op: 'workStatus', ...filter })
  const pending = await status({ owner })
  assert.deepEqual(Object.fromEntries(pending.items.map(({ id, state }) => [id, state])), {
    private1: 'running',
    autonomous: 'queued',
    meeting: 'queued',
    redo: 'queued',
    willstop: 'stopped',
  })
  assert.equal(pending.items.length, 5)
  assert.equal((await status({ owner, ifRevision: pending.revision })).unchanged, true)
  assert.equal((await status({ owner: 'mei' })).items[0].state, 'done')
  assert.doesNotMatch(JSON.stringify(pending), /名额|原文|整理/)
  gate.resolve()
  const privateJob = await done('private1')
  const meeting = await done('meeting')
  const redo = await done('redo')
  for (const row of [privateJob, meeting, redo]) assert.equal(row.sessionId, first.id)
  const board = await until(async () => {
    const b = await call({ op: 'read' })
    return b.tasks[0].phase === 'done' && b
  })
  const completed = await status({ owner, ifRevision: pending.revision })
  assert.notEqual(completed.revision, pending.revision)
  assert.equal(completed.items.filter((item) => item.state === 'done').length, 4)
  assert.equal(board.tasks[0].session, first.id)
  assert.equal(board.tasks[1].phase, 'stopped')
  const employee = board.sessions.find((s) => s.owner === owner)
  assert.equal(employee.turns, 3 + board.tasks[0].attempts)
  const preference = '用短句并保留日期'
  await call({
    op: 'preference',
    owner,
    session: first.id,
    approved: true,
    previous: '',
    text: preference,
  })
  const event = { op: 'record', owner, kind: 'reply', id: 'm16/message-1' }
  const { session } = await call(event)
  assert.equal(session.turns, employee.turns + 1)
  assert.deepEqual((await call(event)).session, session)
  await send({ ...ticket('next', 'revision'), sessionPreference: '伪造偏好' })
  const end = await done('next')
  assert.equal(end.sessionTurn, session.turns + 1)
  assert.match(inputs.at(-1).messages[0].content, /用短句并保留日期/)
  assert.doesNotMatch(JSON.stringify(inputs.at(-1)), /伪造偏好|private1|仅供meeting|36 个名额/)
  assert.equal(inputs.length, 5)
  const summary = await call({ op: 'sessions', owners: [owner] })
  assert.equal(summary.sessions.length, 1)
  assert.deepEqual(Object.keys(summary).sort(), ['revision', 'sessions'])
  assert.deepEqual((await call({ op: 'sessions', client: 'b'.repeat(48) })).sessions, [])
  assert.deepEqual((await call({ op: 'sessions', company: 'another' })).sessions, [])
  app.close()
  const reopened = await services(config, env, dir)
  try {
    const restored = await reopened.harness.request({ client, company, ...event })
    assert.deepEqual(restored.session, summary.sessions[0])
  } finally {
    reopened.close()
  }
})

test('会话队列 · 等待取消、过载、执行中撤销和关闭均释放监听，不提前放行下一轮', async () => {
  const db = openEmployeeRepository(':memory:')
  const lanes = createSessions(db.sessionStore, { maxActive: 2, maxWaiting: 2, perOwner: 1 })
  const gate = Promise.withResolvers()
  try {
    const ctrl = new AbortController()
    const input = { space, owner, kind: 'private' }
    const running = lanes.run({ ...input, signal: ctrl.signal }, () => gate.promise)
    ctrl.abort()
    const wait = new AbortController()
    const blocked = lanes.run({ ...input, signal: wait.signal }, () => assert.fail())
    await assert.rejects(
      lanes.run(input, () => assert.fail()),
      /队列已满/,
    )
    wait.abort()
    await assert.rejects(blocked)
    assert.equal(getEventListeners(wait.signal, 'abort').length, 0)
    const next = lanes.run(input, (s) => s.turns)
    assert.equal(await lanes.run({ ...input, owner: 'mei' }, (s) => s.turns), 1)
    assert.deepEqual(lanes.stats(), { active: 1, waiting: 1 })
    gate.resolve()
    await running
    assert.equal(await next, 2)
    const hold = Promise.withResolvers()
    const last = lanes.run(input, () => hold.promise)
    const pending = lanes.run(input, () => assert.fail())
    lanes.close()
    await assert.rejects(pending, /已关闭/)
    hold.resolve()
    await last
    assert.deepEqual(lanes.stats(), { active: 0, waiting: 0 })
  } finally {
    gate.resolve()
    lanes.close()
    db.close()
  }
})

test('旧会话事务迁移 · 保留编号、偏好，脚本防重表有界，索引命中且删除级联', async (t) => {
  const path = join(await dirFor(t), 'old.sqlite')
  const legacy = new DatabaseSync(path)
  const existing = { owner, id: 'old', turns: 12, created: 1, updated: 2, preference: '按时间排序' }
  legacy.exec('CREATE TABLE m72_state(scope TEXT PRIMARY KEY,body TEXT NOT NULL) STRICT')
  legacy
    .prepare('INSERT INTO m72_state VALUES(?,?)')
    .run(
      key,
      JSON.stringify({ company, sessions: [existing], grants: [], employees: [], tasks: [] }),
    )
  legacy.close()
  const db = openEmployeeRepository(path)
  assert.deepEqual(db.read(key).sessions, [existing])
  for (let i = 0; i < 150; i++) db.sessionStore.advance(space, owner, 'reply', 'event' + i)
  assert.equal(db.sessionStore.advance(space, owner, 'reply', 'event149').turns, 162)
  db.close()
  function inspect(after) {
    const raw = new DatabaseSync(path)
    try {
      assert.equal(
        raw.prepare('SELECT count(*) AS n FROM employee_events').get().n,
        after ? 0 : 128,
      )
      assert.equal(
        raw.prepare('SELECT count(*) AS n FROM employee_sessions').get().n,
        after ? 0 : 1,
      )
      assert.deepEqual(raw.prepare('PRAGMA foreign_key_check').all(), [])
      const plan = raw
        .prepare('EXPLAIN QUERY PLAN SELECT * FROM employee_sessions WHERE space=? AND owner=?')
        .get(space, owner)
      assert.match(plan.detail, /SEARCH .*INDEX.*space=.*owner=/)
      if (!after)
        assert.doesNotMatch(raw.prepare('SELECT body FROM m72_state').get().body, /按时间排序/)
    } finally {
      raw.close()
    }
  }
  inspect(false)
  const next = openEmployeeRepository(path)
  next.remove(key)
  next.close()
  inspect(true)
})

test('未改变的版本和单人查询不加载工作单，写入立即失效', async (t) => {
  const store = openEmployeeRepository(':memory:')
  let reads = 0
  const service = openHarness({
    store: {
      ...store,
      read(k) {
        reads++
        return store.read(k)
      },
    },
    settings: {},
    duty: {},
  })
  t.after(() => {
    service.close()
    store.close()
  })
  const call = (body) => service.request({ client, company, ...body })
  const revision = (await call({ op: 'read' })).revision
  reads = 0
  assert.deepEqual(await call({ op: 'read', ifRevision: revision }), { unchanged: true, revision })
  await call({ op: 'sessions', owners: [owner] })
  assert.equal(reads, 0)
  await call({ op: 'record', owner, kind: 'reply', id: 'meeting-001' })
  const partial = await call({ op: 'read', ifRevision: revision, sessionChanges: true })
  assert.equal(partial.sessionsOnly, true)
  assert.equal('tasks' in partial, false)
  assert.equal(reads, 0)
  const full = await call({ op: 'read', ifRevision: revision })
  assert.notEqual(full.revision, revision)
  assert.equal(full.sessions[0].turns, 1)
})
