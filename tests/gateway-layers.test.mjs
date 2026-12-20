import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { api, stationPaths } from '../shared/dist/contracts/api.js'
import { renderPage } from '../shared/dist/contracts/session.js'
import { bindRoutes, byteLimit, allowsRequest } from '../backend/dist/http/routes.js'
import {
  config,
  createHandler,
  gatewayPage,
  httpListener,
  publicSession,
} from '../backend/dist/http/gateway.js'

const offline = '<head><meta content="connect-src \'none\'"></head><main></main>'
const model = config({
  CONSORS_MODEL: 'writer-$&-"><img id=invalid>',
  CONSORS_API_KEY: 'private-sample-only',
  CONSORS_BASE_URL: 'https://model.example.invalid/api/private-tenant',
})
const forbid = () => assert.fail('不允许真实网络或未授权调用')

async function open(
  t,
  { cfg = config({}, true), html = null, transport = forbid, duty, cloud, harness } = {},
) {
  const server = createServer().listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(async () => {
    const closed = once(server, 'close')
    server.close()
    server.closeAllConnections()
    await closed
  })
  const origin = 'http://127.0.0.1:' + server.address().port
  const settings = { ...cfg, origin }
  const handler = createHandler(settings, html, transport, duty, cloud, harness)
  server.on('request', httpListener(handler, settings))
  const json = { 'Content-Type': 'application/json' }
  const page = { ...json, origin, 'X-Consors': settings.token }
  const direct = (path, body = '{}', headers = page) =>
    handler(
      new Request(origin + path, {
        method: 'POST',
        headers: { host: new URL(origin).host, ...headers },
        body,
        duplex: 'half',
      }),
    )
  const post = (path, body = '{}', headers = page, signal) =>
    fetch(origin + path, {
      method: 'POST',
      headers,
      body,
      signal,
    })
  return { settings, handler, origin, page, json, direct, post }
}

test('网关分层 · 全部接口都声明模式、身份和原始字节上限', () => {
  const budgets = {
    duty: 160000,
    generate: 160000,
    modelConnections: 16 * 1024,
    tools: 160000,
    browser: 160000,
    apps: 160000,
    embeddings: 160000,
    recipe: 160000,
    runtime: 160000,
    openApps: 64 * 1024,
    openWork: 64 * 1024,
    harness: 1024 ** 2,
    agentRuntime: 1024 ** 2 + 128,
    desktop: 2 * 1024 ** 2,
    market: 1024,
    dynamic: 512 * 1024,
    workspace: 512 * 1024,
    cloud: 17 * 1024 ** 2,
    worker: 256 * 1024,
    webhook: 256 * 1024,
  }
  const actions = Object.fromEntries(Object.keys(api).map((name) => [name, () => name]))
  const local = bindRoutes(actions, false)
  const station = bindRoutes(actions, true)
  assert.deepEqual([...station.keys()].sort(), stationPaths.filter((v) => v !== '/').sort())
  assert.equal(local.size, Object.keys(api).length)
  for (const [name, path] of Object.entries(api)) {
    const route = local.get(path)
    assert.equal(route.run(), name)
    assert.equal(route.audience, ['worker', 'webhook', 'openWork', 'openApps'].includes(name) ? name : 'page')
    assert.equal(route.limit, budgets[name])
    assert.equal(byteLimit(path), budgets[name])
    assert.equal(allowsRequest('GET', path, false), false)
  }
  assert.equal(allowsRequest('POST', '/', false), false)
  assert.equal(allowsRequest('POST', api.duty + '?debug=1', false), false)
  assert.equal(allowsRequest('POST', api.generate, true), false)
})

test('网关分层 · 仅 API 的公开会话与 HTML 页面共用白名单，拒绝混合站点冒充独立站', async (t) => {
  const cfg = { ...model, localAdapters: true }
  const { origin, handler, settings } = await open(t, {
    cfg,
    duty: { request: forbid },
    cloud: { request: forbid },
  })
  const response = await fetch(origin)
  assert.equal(response.headers.get('cache-control'), 'no-store')
  const session = await response.json()
  assert.deepEqual(session, publicSession(settings, true, true))
  assert.deepEqual(
    Object.keys(session).sort(),
    ['token', 'model', 'models', 'routes', 'destination', 'localAdapters', 'cloud', 'duty'].sort(),
  )
  assert.equal(session.destination, 'https://model.example.invalid')
  assert.ok(session.localAdapters && session.cloud && session.duty)
  const rendered = renderPage(offline, session)
  assert.equal(rendered, gatewayPage(offline, settings, true, true))
  assert.match(rendered, /connect-src 'self'/)
  assert.match(rendered, /writer-\$&amp;-/)
  assert.doesNotMatch(rendered, /<img|private-sample|private-tenant/)
  assert.doesNotMatch(JSON.stringify(session), /private-sample|private-tenant/)
  const wrongHost = await handler(new Request(origin, { headers: { host: 'foreign.invalid' } }))
  assert.equal(wrongHost.status, 403)
  assert.doesNotMatch(await wrongHost.text(), new RegExp(settings.token))
  const mixed = await open(t, {
    cfg: { ...cfg, cloudOnly: true },
    duty: { request: forbid },
    cloud: { request: forbid },
  })
  const result = await (await fetch(mixed.origin)).json()
  assert.deepEqual(
    [
      result.cloud,
      result.duty,
      result.localAdapters,
      result.token,
      result.model,
      result.models,
      result.routes,
    ],
    [false, false, false, '', '', [], []],
  )
  assert.equal((await mixed.post(api.duty)).status, 404)
})

test('网关分层 · Fetch 和真实端口以字节计数，超限流在业务调用前退出', async (t) => {
  let calls = 0
  const duty = {
    request: (value) => {
      calls++
      return { size: value.length }
    },
  }
  const { direct, post, page } = await open(t, { duty })
  const limit = byteLimit(api.duty)
  const text = '测'.repeat(Math.floor((limit - 2) / 3))
  const body = JSON.stringify(text)
  const exact = body + ' '.repeat(limit - Buffer.byteLength(body))
  assert.equal(Buffer.byteLength(exact), limit)
  for (const send of [direct, post]) {
    assert.deepEqual(await (await send(api.duty, exact)).json(), { size: text.length })
    assert.equal((await send(api.duty, exact + ' ')).status, 413)
    assert.equal((await send(api.duty, '{')).status, 400)
    assert.equal((await send(api.duty + '?ignored=true')).status, 404)
    assert.equal(
      (await send(api.duty, '{}', { ...page, 'Content-Type': 'application/jsonp' })).status,
      403,
    )
    assert.equal((await send(api.duty, '{}', { ...page, 'X-Consors': 'stale' })).status, 403)
    assert.equal((await send(api.harness)).status, 404)
    assert.equal((await send(api.generate)).status, 404)
  }
  let cancelled = false
  const stream = new ReadableStream({
    pull(controller) {
      controller.enqueue(new Uint8Array(1024 * 64))
    },
    cancel() {
      cancelled = true
    },
  })
  assert.equal((await direct(api.duty, stream)).status, 413)
  assert.ok(cancelled)
  assert.equal(calls, 2)
})

test('网关分层 · 回调保持原始字节，工作节点与页面身份不可互用', async (t) => {
  let captured,
    calls = 0
  const cloud = {
    request: forbid,
    webhook(raw, signature) {
      calls++
      captured = [raw, signature]
    },
    worker() {
      calls++
      throw Object.assign(Error('hidden-internal-secret'), { name: 'CloudError', status: 409 })
    },
  }
  const { post, page, json } = await open(t, {
    cfg: { ...config({}, true), cloudOnly: true },
    cloud,
  })
  const bytes = Buffer.from('{  "original": "保持空格" }\r\n')
  for (const path of [api.webhook, api.worker]) {
    for (const headers of [
      page,
      { ...json, 'sec-fetch-site': 'same-origin' },
      { ...json, 'x-consors': '' },
    ]) {
      assert.equal((await post(path, bytes, headers)).status, 403)
    }
    assert.equal((await post(path, bytes, { 'Content-Type': 'text/plain' })).status, 415)
  }
  assert.equal((await post(api.worker, '{', json)).status, 400)
  assert.equal((await post(api.cloud, '{}', json)).status, 403)
  assert.equal((await post(api.webhook, bytes, json)).status, 400)
  assert.equal(
    (await post(api.webhook, bytes, { ...json, 'Stripe-Signature': 'a'.repeat(2049) })).status,
    400,
  )
  assert.equal(calls, 0)
  const ok = await post(api.webhook, bytes, { ...json, 'Stripe-Signature': 'sample' })
  assert.deepEqual(await ok.json(), { ok: true })
  assert.deepEqual(captured, [bytes, 'sample'])
  const conflict = await post(api.worker, '{}', json)
  assert.equal(conflict.status, 409)
  assert.doesNotMatch(await conflict.text(), /hidden-internal-secret/)
  assert.equal(calls, 2)
})

test('网关分层 · 等待请求体期间有其他生成先行时只派发一次，失败后释放占用', async (t) => {
  const started = Promise.withResolvers()
  const transport = Promise.withResolvers()
  let count = 0
  const { direct, post } = await open(t, {
    cfg: model,
    cloud: { request: () => ({ ready: true }) },
    transport: async () => {
      if (++count === 1) {
        started.resolve()
        return transport.promise
      }
      return Response.json({ choices: [{ message: { content: 'answer' } }] })
    },
  })
  const body = JSON.stringify({ role: '员工', prompt: '起草', source: '材料' })
  let controller
  const stream = new ReadableStream({
    start(c) {
      controller = c
    },
  })
  const slow = direct(api.generate, stream)
  const first = post(api.generate, body)
  await started.promise
  controller.enqueue(Buffer.from(body))
  controller.close()
  assert.equal((await slow).status, 409)
  assert.equal((await post(api.generate, body)).status, 409)
  assert.deepEqual(await (await post(api.cloud)).json(), { ready: true })
  transport.reject(Error('provider-secret'))
  const failed = await first
  assert.equal(failed.status, 502)
  assert.doesNotMatch(await failed.text(), /provider-secret/)
  assert.equal(count, 1)
  assert.equal((await post(api.generate, body)).status, 200)
  assert.equal(count, 2)
})

test(
  '网关分层 · 断开连接时取消运行中的本机操作，系统异常不暴露路径',
  { timeout: 10000 },
  async (t) => {
    const started = Promise.withResolvers()
    const cancelled = Promise.withResolvers()
    const { post, page } = await open(t, {
      duty: { request: forbid },
      harness: {
        async request(command, signal) {
          if (command.pending) {
            signal.addEventListener('abort', cancelled.resolve, { once: true })
            started.resolve()
            await cancelled.promise
            return {}
          }
          if (command.empty) throw null
          throw Object.assign(Error('ENOENT /private/hidden-driver-file'), { code: 'ENOENT' })
        },
      },
    })
    const ac = new AbortController()
    const pending = post(api.harness, '{"pending":true}', page, ac.signal)
    await started.promise
    ac.abort()
    await assert.rejects(pending, { name: 'AbortError' })
    await cancelled.promise
    for (const command of ['{}', '{"empty":true}']) {
      const res = await post(api.harness, command)
      assert.equal(res.status, 400)
      assert.doesNotMatch(await res.text(), /ENOENT|hidden-driver-file/)
    }
  },
)

test('网关分层 · 直接任务先检查员工权限与输入，再选择工具，拒绝时不调用供应商', async (t) => {
  let count = 0
  const upstream = async () => {
    count++
    throw Error('unexpected call')
  }
  const { post } = await open(t, { cfg: model, transport: upstream })
  for (const [changes, hint] of [
    [{ auto: true }, /员工权限/],
    [{ auto: true, profile: {} }, /AI 设置/],
    [{ planning: true }, /检查任务/],
    [{ audit: true, source: '格式不正确' }, /核查资料/],
    [{ auto: true, audit: true }, /检查任务/],
  ]) {
    const response = await post(
      api.generate,
      JSON.stringify({ role: '员工', source: '文本', prompt: '起草', ...changes }),
    )
    assert.equal(response.status, 400)
    assert.match((await response.json()).error, hint)
  }
  assert.equal(count, 0)
})
