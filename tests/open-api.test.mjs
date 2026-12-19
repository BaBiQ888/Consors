import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { options } from '../backend/dist/bootstrap/services.js'
import { createHandler, httpListener } from '../backend/dist/http/gateway.js'
import { api } from '../shared/dist/contracts/api.js'
import { people } from './work-order-fixture.mjs'

const token = randomBytes(32).toString('hex')
const scope = {
  app: 'library',
  company: 'books',
  client: randomBytes(24).toString('hex'),
  employee: people[0],
}
const raw = JSON.stringify({ ...scope, token })
const settings = (value = raw, model = 'review') =>
  options([], { CONSORS_MODEL: model, CONSORS_OPEN_WORK: value }).settings
const probe = { version: 1, op: 'capabilities' }
const job = {
  version: 1, op: 'submit', id: 'notice', goal: '请核实开馆日期', source: '', limit: 3, approved: true,
}
const headers = { 'content-type': 'application/json', authorization: 'Bearer ' + token }

// Run the same contract against both transports. Keep the socket checks
// independent so a restricted host can still exercise the entire HTTP handler.
function contract(name, exercise) {
  test(name, (t) => exercise(t, office))
  test('进程内 · ' + name, (t) => exercise(t, inProcess))
}

function handler(cfg, openWork) {
  const request = () => assert.fail('不得回退到整份工作台或值班操作')
  return createHandler(cfg, null, undefined, { request }, undefined, { request, openWork })
}

function inProcess(_t, openWork, cfg = settings()) {
  const handle = handler(cfg, openWork)
  return client(cfg, (url, init) => handle(new Request(url, {
    ...init, headers: { host: new URL(url).host, ...init?.headers },
  })))
}

async function office(t, openWork, cfg = settings()) {
  const server = createServer().listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    server.close()
    server.closeAllConnections()
  })
  cfg.origin = 'http://127.0.0.1:' + server.address().port
  server.on('request', httpListener(handler(cfg, openWork), cfg))
  return client(cfg, fetch)
}

function client(cfg, send) {
  async function post(command, status, extra = {}) {
    const response = await send(cfg.origin + api.openWork, {
      method: 'POST',
      headers: { ...headers, ...extra },
      body: typeof command === 'string' ? command : JSON.stringify(command),
    })
    assert.equal(response.status, status)
    assert.equal(response.headers.get('cache-control'), 'no-store')
    const result = await response.json()
    assert.ok(!JSON.stringify(result).includes(token))
    return result
  }
  return { post, cfg, send }
}

contract('M86 开放配置显式启用、拒绝无效授权且不显示密钥', async (t, office) => {
  const { post } = await office(t, assert.fail, settings(''))
  assert.equal((await post(probe, 404)).code, 'NOT_FOUND')
  const invalid = (patch) => JSON.stringify({ ...scope, token, ...patch })
  for (const value of [
    raw + '}', raw.repeat(100), invalid({ token: 'bad' }), invalid({ client: 'client' }),
    invalid({ app: '' }), invalid({ company: 'a/b' }), invalid({ routes: [] }),
    invalid({ employee: { ...scope.employee, profile: { ...scope.employee.profile, model: null } } }),
    invalid({ employee: { ...scope.employee, profile: { ...scope.employee.profile, model: 'other' } } }),
  ]) assert.throws(() => settings(value), /^Error: 请检查 CONSORS_OPEN_WORK 配置、员工权限及默认模型。$/)
  assert.throws(() => settings(raw, ''), /CONSORS_OPEN_WORK/)
  assert.ok(!JSON.stringify(settings()).includes(token))
})

contract('M86 本机页面不展示机器授权，机器路径拒绝页面、来源、错误令牌及超限正文', async (t, office) => {
  const { post, cfg, send } = await office(t, assert.fail)
  const session = await (await send(cfg.origin)).text()
  assert.ok(!session.includes(token) && !session.includes(scope.client))
  for (const extra of [
    { authorization: '' }, { authorization: 'Bearer ' + 'f'.repeat(64) },
    { origin: cfg.origin }, { 'sec-fetch-site': 'same-origin' }, { 'x-consors': cfg.token },
  ]) assert.equal((await post(probe, 403, extra)).code, 'FORBIDDEN')
  assert.equal((await post(probe, 400, { 'content-type': 'text/plain' })).code, 'INVALID_REQUEST')
  assert.equal((await post('{', 400)).code, 'INVALID_REQUEST')
  assert.equal((await post('测'.repeat(22000), 413)).code, 'TOO_LARGE')
  assert.deepEqual(await post(probe, 200), {
    version: 1,
    receipt: {
      app: scope.app, owner: scope.employee.id,
      operations: ['capabilities', 'submit', 'status', 'evidence', 'cancel', 'accept'],
    },
  })
})

contract('M86 开放命令只转交声明字段，禁止身份、路由、授权及内部命令注入', async (t, office) => {
  const seen = []
  const { post } = await office(t, (identity, command, signal) => {
    assert.ok(!signal.aborted)
    seen.push({ identity, command })
    return { id: command.id, accepted: true }
  })
  const ticket = {
    version: 1, op: 'evidence', id: job.id, wakeVersion: 'wake', revision: 1,
    eventId: 'today', text: '周三开放', approved: true,
  }
  const status = { version: 1, op: 'status', id: job.id }
  const accept = { version: 1, op: 'accept', id: job.id, deliveryVersion: '0'.repeat(64), approved: true }
  const cancel = { version: 1, op: 'cancel', id: job.id, approved: true }
  for (const command of [
    null, { ...probe, version: 2 }, { ...probe, op: 'read' }, { ...job, client: scope.client },
    { ...job, grants: [] }, { ...job, routes: [] }, { ...job, owner: 'other' },
    { ...job, limit: 25 }, { ...job, approved: false }, { ...job, source: '文'.repeat(12001) },
    { ...ticket, revision: -1 }, { ...ticket, text: ' ' }, { ...ticket, eventId: [] },
    { ...status, ifRevision: 'x' }, { ...status, id: 'a'.repeat(65) },
    { ...accept, approved: 1 }, { ...cancel, approved: false }, { ...cancel, op: 'resolve' },
  ]) assert.equal((await post(command, 400)).code, 'INVALID_REQUEST')
  assert.equal(seen.length, 0)
  const valid = [job, status, { ...status, ifRevision: '0'.repeat(64) }, ticket, accept, cancel]
  for (const command of valid)
    assert.deepEqual(await post(command, 200), { version: 1, receipt: { id: job.id, accepted: true } })
  assert.deepEqual(seen, valid.map((command) => ({ identity: { ...scope, model: 'review' }, command })))
})

contract('M86 工单不可见、版本冲突和故障仅返回稳定错误码，命令不自动重试', async (t, office) => {
  let calls = 0
  const { post } = await office(t, (_, command) => {
    calls++
    throw Object.assign(Error(token), { code: command.id })
  })
  for (const [id, status] of [['NOT_FOUND', 404], ['FORBIDDEN', 403], ['CONFLICT', 409], ['other', 503]]) {
    const data = await post({ ...job, id }, status)
    assert.equal(data.code, status === 503 ? 'UNAVAILABLE' : id)
    assert.deepEqual(Object.keys(data).sort(), ['code', 'error'])
  }
  assert.equal(calls, 4)
})
