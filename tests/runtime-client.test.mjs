import { test } from 'node:test'
import assert from 'node:assert/strict'
import { JSDOM } from 'jsdom'
import { api } from '../shared/dist/contracts/api.js'
import { commandAction } from '../shared/dist/contracts/agent-runtime.js'
import { renderPage } from '../shared/dist/contracts/session.js'
import { load } from './load.mjs'

const http = await load('frontend/infrastructure/transport/http.ts')
const { callHarness, callTools, interactiveDuty, syncDuty } = await load(
  'frontend/infrastructure/transport/employees.ts',
)
const { requestDutyHistory } = await load('frontend/infrastructure/transport/dutyHistory.ts')
const client = 'c'.repeat(48)
const local = { token: 'page', duty: true, cloud: true }
const page = (session) => renderPage('<head></head>', session)

function browser(t, session, reply) {
  const w = new JSDOM(page(session), { url: 'https://consors.invalid/' }).window
  w.localStorage.setItem('consors:duty:v1', client)
  const calls = []
  const globals = {
    document: w.document,
    localStorage: w.localStorage,
    fetch: async (url, options) => {
      const data = JSON.parse(options.body)
      calls.push({ url, data, options })
      return reply(data, url)
    },
  }
  for (const [name, value] of Object.entries(globals)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name)
    Object.defineProperty(globalThis, name, { configurable: true, value })
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, name, previous)
      else delete globalThis[name]
    })
  }
  t.after(() => w.close())
  return calls
}

const result = (input, receipt) =>
  Response.json({ version: 1, source: input.source, action: commandAction(input), receipt })

test('M80 值班按会话切换，增量、单票、旧员工入口和工具互不干扰', async (t) => {
  const calls = browser(t, { ...local, agentRuntime: ['duty'] }, (data, url) => {
    if (url !== api.agentRuntime) return Response.json({ ok: true })
    return result(data, data.command.since ? { unchanged: true, version: 'a' } : { jobs: [] })
  })
  assert.deepEqual(await syncDuty('office', { action: 'sync' }, ['x'], [], 'a'), {
    accepted: true, unchanged: true,
  })
  assert.deepEqual(calls[0].data, {
    version: 1, source: 'duty',
    command: {
      company: 'office', client, action: 'sync', pending: ['x'], ack: [], since: 'a', delta: true,
    },
  })
  const signal = new AbortController().signal
  const command = { action: 'sync', pending: ['x'] }
  assert.deepEqual(await interactiveDuty(client, 'office', command, signal), { jobs: [] })
  assert.equal(calls[1].data.command.view, 'receipt')
  assert.equal(calls[1].options.signal, signal)
  assert.deepEqual(await callHarness('office', { op: 'read' }), { ok: true })
  assert.deepEqual(calls[2].data, { client, company: 'office', op: 'read' })
  await callTools({ op: 'list' })
  assert.deepEqual(calls.map((c) => c.url), [api.agentRuntime, api.agentRuntime, api.harness, api.tools])
})

test('M80 员工按入口切换，页面认证、公司和原有状态查询保持不变', async (t) => {
  const state = { sessions: [], revision: 'next' }
  const calls = browser(t, { ...local, agentRuntime: ['harness'] }, (data, url) =>
    url === api.agentRuntime ? result(data, state) : Response.json({ jobs: [] }),
  )
  const command = { op: 'sessions', owners: ['a'], client: 'ignored', company: 'ignored' }
  assert.deepEqual(await callHarness('office', command), state)
  const { data, url, options } = calls[0]
  assert.equal(url, api.agentRuntime)
  assert.deepEqual(data, {
    version: 1, source: 'harness',
    command: { op: 'sessions', owners: ['a'], client, company: 'office' },
  })
  assert.equal(options.headers['X-Consors'], local.token)
  assert.equal(options.method, 'POST')
  assert.equal(options.mode, 'same-origin')
  assert.equal(options.credentials, 'omit')
  assert.equal(options.redirect, 'error')
  assert.equal(options.keepalive, false)
  await syncDuty('office', { action: 'sync' }, [], [])
  assert.equal(calls[1].url, api.duty)
  await assert.rejects(http.post('agentRuntime', data, undefined, '离线'), /不接受页面请求/)
  assert.equal(calls.length, 2)
})

test('M80 旧会话、无效声明和同步站不启用本机协议', async (t) => {
  for (const agentRuntime of [undefined, [], 'duty', ['harness"><img src=x>', 'worker']]) {
    assert.equal(page({ ...local, agentRuntime }), page(local))
  }
  const station = { token: 'station', cloud: true, agentRuntime: ['duty', 'harness'] }
  assert.doesNotMatch(page(station), /agent-runtime|consors-duty/)
  const calls = browser(t, station, () => assert.fail('禁止调用本机'))
  await assert.rejects(callHarness('office', { op: 'read' }), /请先启动本机服务/)
  await assert.rejects(syncDuty('office', { action: 'sync' }, [], []), /重新连接本机服务/)
  assert.equal(calls.length, 0)
})

test('M80 只接受匹配的回执，错误、断线和取消均不回旧接口重发', async (t) => {
  let answer
  const calls = browser(t, { ...local, agentRuntime: ['harness', 'duty'] }, () => answer())
  const submit = (signal) => callHarness('office', { op: 'submit', id: 'job' }, signal)
  const ok = { version: 1, source: 'harness', action: 'submit', receipt: { accepted: true } }
  const invalid = [
    {}, ok.receipt, { ...ok, version: 2 }, { ...ok, source: 'duty' }, { ...ok, action: 'stop' },
    { ...ok, receipt: [] }, { ...ok, receipt: null }, { ...ok, receipt: { error: '拒绝' } },
    { ...ok, extra: true },
  ]
  for (const value of invalid) {
    answer = () => Response.json(value)
    await assert.rejects(submit(), /结果未知/)
  }
  const duty = () => syncDuty('office', { action: 'submit' }, ['job'], [])
  answer = () => Response.json({ error: '拒绝' }, { status: 400 })
  assert.deepEqual(await duty(), { accepted: false, message: '拒绝' })
  answer = () => Response.json(ok, { status: 400 })
  await assert.rejects(duty(), /结果未知/)
  answer = () => Response.json({ error: 'x'.repeat(64 * 1024) }, { status: 400 })
  await assert.rejects(duty(), /超限/)
  answer = () => Response.json({ error: '不存在' }, { status: 404 })
  await assert.rejects(submit(), /缺少员工后台/)
  answer = () => Promise.reject(Error('连接中断'))
  await assert.rejects(submit(), /连接中断/)
  await assert.rejects(submit(AbortSignal.abort()), { name: 'AbortError' })
  const ctrl = new AbortController()
  answer = () => {
    ctrl.abort(new DOMException('超时', 'TimeoutError'))
    return Response.json(ok)
  }
  await assert.rejects(submit(ctrl.signal), { name: 'TimeoutError' })
  assert.equal(calls.length, invalid.length + 6)
  assert.ok(calls.every(({ url }) => url === api.agentRuntime))
})

test('M80 历史仍只读且有界，模型授权绑定原页面', async (t) => {
  const session = {
    ...local, agentRuntime: ['duty'], model: 'writer', models: ['writer'],
    destination: 'local', routes: [{ alias: 'writer', destination: 'local' }],
  }
  let receipt = { jobs: [], nextCursor: null }
  const calls = browser(t, session, (data) => result(data, receipt))
  const signal = new AbortController().signal
  const history = () => requestDutyHistory('office', 20, 'next', signal)
  assert.deepEqual(await history(), receipt)
  assert.deepEqual(calls[0].data.command, {
    client, company: 'office', action: 'sync', view: 'history', limit: 20, cursor: 'next',
  })
  receipt = { jobs: [{ message: 'x'.repeat(70 * 1024) }] }
  await assert.rejects(history(), /超限/)
  const approval = http.modelInfo()
  const command = { client, company: 'office', action: 'sync', view: 'receipt', pending: ['a'] }
  const check = () => http.post('duty', command, signal, '离线', approval)
  const res = await check()
  assert.deepEqual(await res.json(17 * 1024 * 1024), receipt)
  document.querySelector('meta[name="consors-gateway"]').dataset.token = 'rotated'
  await assert.rejects(check(), /重新授权/)
  assert.equal(calls.length, 3)
})
