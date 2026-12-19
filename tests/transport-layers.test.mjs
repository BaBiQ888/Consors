import { test } from 'node:test'
import assert from 'node:assert/strict'
import { JSDOM } from 'jsdom'
import { api } from '../shared/dist/contracts/api.js'
import { load } from './load.mjs'

const [http, employees, execution, connectors, sync, models] = await Promise.all([
  load('frontend/infrastructure/transport/http.ts'),
  load('frontend/infrastructure/transport/employees.ts'),
  load('frontend/infrastructure/transport/execution.ts'),
  load('frontend/infrastructure/transport/connectors.ts'),
  load('frontend/modules/platform/application/cloud.ts'),
  load('frontend/modules/employees/application/pi.ts'),
])

const duty = '<meta name="consors-duty" data-token="office-key">'
const cloud = '<meta name="consors-cloud" data-token="station-key">'
const gateway =
  '<meta name="consors-gateway" data-token="office-key" data-model="writer" data-destination="local">'

function page(t, meta = duty + cloud + gateway) {
  const w = new JSDOM('<head>' + meta + '</head>', { url: 'https://consors.invalid/' }).window
  const calls = []
  let reply = async () => Response.json({})
  const globals = {
    window: w,
    document: w.document,
    localStorage: w.localStorage,
    fetch: async (path, options) => {
      calls.push({ path, options, body: JSON.parse(options.body) })
      return reply(path, options)
    },
  }
  for (const [name, value] of Object.entries(globals)) {
    const original = Object.getOwnPropertyDescriptor(globalThis, name)
    Object.defineProperty(globalThis, name, { configurable: true, value })
    t.after(() => {
      if (original) Object.defineProperty(globalThis, name, original)
      else delete globalThis[name]
    })
  }
  t.after(() => w.close())
  return {
    calls,
    answer: (fn) => {
      reply = fn
    },
    meta: (name) => w.document.querySelector('meta[name="consors-' + name + '"]'),
  }
}

test('传输边界 · 只开放网页接口，禁止任意地址、节点和回调，业务数据无法改变凭证', async (t) => {
  const { calls } = page(t)
  const signal = new AbortController().signal
  const payload = {
    url: 'https://unused.invalid',
    headers: { 'X-Consors': 'spoof' },
    credentials: 'include',
  }
  for (const [key, path] of Object.entries(api)) {
    if (['worker', 'webhook', 'openWork', 'openApps', 'agentRuntime'].includes(key)) continue
    await http.post(key, payload, signal, '离线')
    const call = calls.at(-1)
    assert.equal(call.path, path)
    assert.deepEqual(call.body, payload)
    assert.equal(call.options.method, 'POST')
    assert.equal(call.options.mode, 'same-origin')
    assert.equal(call.options.credentials, 'omit')
    assert.equal(call.options.redirect, 'error')
    assert.equal(call.options.cache, 'no-store')
    assert.equal(call.options.keepalive, false)
    assert.equal(call.options.signal, signal)
    assert.deepEqual(call.options.headers, {
      'Content-Type': 'application/json',
      'X-Consors': key === 'cloud' ? 'station-key' : 'office-key',
    })
  }
  const count = calls.length
  for (const other of [
    'worker',
    'webhook',
    'openWork', 'openApps',
    'agentRuntime',
    'constructor',
    '__proto__',
    api.cloud,
    'https://unused.invalid',
  ]) {
    await assert.rejects(http.post(other, {}, signal, '离线'), /不接受页面请求/)
  }
  assert.equal(calls.length, count)
})

test('传输边界 · 仅独立同步站不可执行本机命令，离线页不发请求', async (t) => {
  const { calls, meta } = page(t, cloud)
  assert.equal(sync.cloudToken(), true)
  assert.equal(http.hasLocalService(), false)
  assert.equal(models.gateway(), null)
  await assert.rejects(employees.callTools({}), /请先启动本机服务/)
  await assert.rejects(employees.callHarness('company', {}), /请先启动本机服务/)
  await assert.rejects(execution.desktopRequest('company', {}), /请从本机服务/)
  await assert.rejects(models.invoke({}, new AbortController().signal), /单文件版/)
  assert.equal(calls.length, 0)
  await sync.cloudPost({ action: 'list' })
  assert.equal(calls[0].path, api.cloud)
  meta('cloud').remove()
  assert.equal(sync.cloudToken(), false)
  await assert.rejects(
    sync.cloudPost({ action: 'list' }),
    (e) => e instanceof sync.CloudError && e.status === 0,
  )
  assert.equal(calls.length, 1)
})

test('传输边界 · 公开模型快照不含令牌，配置变化、复制快照或再次加载后不得借旧授权访问', async (t) => {
  const { calls, meta } = page(t)
  const info = models.gateway()
  assert.equal(Object.hasOwn(info, 'token'), false)
  assert.doesNotMatch(JSON.stringify(info), /office-key/)
  assert.equal(models.currentModel(info), true)
  assert.equal(models.currentModel(structuredClone(info)), false)
  const consent = http.modelInfo(),
    local = http.localApproval()
  await http.post('duty', { action: 'sync' }, undefined, '离线', consent)
  const check = () => http.post('duty', { action: 'submit' }, undefined, '离线', consent)
  meta('duty').dataset.token = 'replacement'
  assert.equal(local(), false)
  await assert.rejects(check(), /重新授权/)
  meta('duty').dataset.token = 'office-key'
  meta('gateway').dataset.destination = 'new-model'
  assert.equal(models.currentModel(info), false)
  await assert.rejects(check(), /重新授权/)
  meta('gateway').dataset.destination = 'local'
  meta('gateway').dataset.token = 'next'
  assert.equal(models.currentModel(info), false)
  await assert.rejects(check(), /重新授权/)
  assert.equal(calls.length, 1)
})

test('传输边界 · 同步站优先，其次本机，旧会话迟到的 401 不注销现有账号', async (t) => {
  const { calls, meta, answer } = page(t)
  meta('cloud').remove()
  const user = (session) => ({ session, username: 'test', expires: Date.now() + 10000 })
  sync.setSession(user('old'))
  t.after(() => sync.setSession())
  answer(() => Response.json({ error: '过期' }, { status: 401 }))
  const pending = sync.cloudPost({ action: 'jobs', op: 'list', session: 'old' })
  sync.setSession(user('new'))
  await assert.rejects(pending, (e) => e instanceof sync.CloudError && e.status === 401)
  assert.equal(sync.currentSession()?.session, 'new')
  assert.equal(calls[0].options.headers['X-Consors'], 'office-key')
  await assert.rejects(sync.cloudPost({ session: 'new' }), /过期/)
  assert.equal(sync.currentSession(), undefined)
})

test('传输边界 · 原公司和客户端优先，400 与 413 明确拒绝，断连不重试', async (t) => {
  const { calls, answer } = page(t)
  await execution.desktopRequest('office', { action: 'list' })
  const { client } = calls.at(-1).body
  assert.match(client, /^[0-9a-f]{48}$/)
  await employees.callHarness('office', { client: 'ignored', company: 'ignored', action: 'sync' })
  assert.deepEqual(calls.at(-1).body, { client, company: 'office', action: 'sync' })
  const submit = () => employees.syncDuty('office', { action: 'sync' }, ['a'], ['b'])
  answer(() => Response.json({ error: '拒绝' }, { status: 400 }))
  assert.deepEqual(await submit(), { accepted: false, message: '拒绝' })
  assert.deepEqual(calls.at(-1).body, {
    client,
    company: 'office',
    action: 'sync',
    pending: ['a'],
    ack: ['b'],
  })
  assert.ok(calls.at(-1).options.signal instanceof AbortSignal)
  answer(() => new Response('', { status: 413 }))
  assert.deepEqual(await submit(), { accepted: false, message: '资料过长，请精简后再提交。' })
  answer(() => new Response('', { status: 404 }))
  await assert.rejects(employees.callHarness('office', {}), /缺少员工后台/)
  answer(() => {
    throw Error('offline')
  })
  await assert.rejects(submit(), /offline/)
  await assert.rejects(
    connectors.appsRequest({ action: 'send' }, new AbortController().signal),
    /勿重复操作/,
  )
  assert.equal(calls.length, 7)
})

test('传输边界 · 浏览器关闭允许离页保活，取消的动作不能继续发送', async (t) => {
  const { calls } = page(t)
  await connectors.dynamicRequest({ action: 'close' })
  await connectors.dynamicRequest({ action: 'window', op: 'close' })
  await connectors.dynamicRequest({ action: 'open' })
  await employees.callTools({ action: 'close' })
  const stopped = AbortSignal.abort()
  await assert.rejects(connectors.dynamicRequest({ action: 'open' }, stopped), {
    name: 'AbortError',
  })
  assert.deepEqual(
    calls.map((c) => c.options.keepalive),
    [true, true, false, false],
  )
})

test('传输边界 · 请求发出后切换账户并复用表单，迟到的拒绝按原始请求处理', async (t) => {
  const { calls, answer } = page(t)
  const user = (session) => ({ session, username: 'test', expires: Date.now() + 10000 })
  sync.setSession(user('before'))
  t.after(() => sync.setSession())
  answer(() => Response.json({ error: '已退出' }, { status: 401 }))
  const data = { session: 'before', action: 'jobs', op: 'list' }
  const pending = sync.cloudPost(data)
  sync.setSession(user('after'))
  data.session = 'after'
  await assert.rejects(pending, (e) => e instanceof sync.CloudError && e.status === 401)
  assert.equal(calls[0].body.session, 'before')
  assert.equal(sync.currentSession()?.session, 'after')
})

test('传输边界 · 仅轮换值班服务凭证时旧模型确认应立即失效', async (t) => {
  const { meta, calls } = page(t)
  const old = models.gateway()
  meta('duty').dataset.token = 'new'
  assert.equal(models.currentModel(old), false)
  assert.equal(calls.length, 0)
})

test('传输边界 · 模型响应先核对正文和用量，错误字段只采信字符串', async (t) => {
  const { answer } = page(t)
  const { invoke } = await load('frontend/infrastructure/transport/models.ts')
  const request = () => invoke({}, new AbortController().signal)
  answer(async () => Response.json({ body: 'fixture', usage: { input: 5, output: -1 } }))
  assert.deepEqual(await request(), { body: 'fixture', usage: { input: 5, output: null } })
  answer(async () => Response.json({ body: 123 }))
  await assert.rejects(request(), /没有返回正文/)
  answer(async () => Response.json({ error: { detail: 'fixture' } }, { status: 502 }))
  await assert.rejects(request(), /模型请求未成功/)
})
