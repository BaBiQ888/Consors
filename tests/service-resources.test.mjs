import assert from 'node:assert/strict'
import { getEventListeners, once } from 'node:events'
import { createServer, request } from 'node:http'
import { test } from 'node:test'
import { setImmediate, setTimeout } from 'node:timers/promises'
import { config, createHandler, httpListener } from '../backend/dist/http/gateway.js'
import { complete } from '../backend/dist/providers/chat-completions.js'
import { deadline, readJson } from '../backend/dist/providers/response.js'
import { openStripe } from '../backend/dist/modules/organization/adapters/stripe.js'
import { webHandler } from '../frontend/host/bridge.mjs'
import { api } from '../shared/dist/contracts/api.js'
import { load } from './load.mjs'

const MiB = 1024 * 1024
const bounded = { timeout: 10000 }
const stream = (options = {}, size = 65536) => {
  let pulls = 0
  let cancels = 0
  const body = new ReadableStream(
    {
      pull(controller) {
        pulls++
        if (size) controller.enqueue(new Uint8Array(size))
      },
      cancel() {
        cancels++
      },
    },
    { highWaterMark: 0 },
  )
  return { response: new Response(body, options), stats: () => [pulls, cancels, body.locked] }
}

test(
  '资源 · 供应商按实际字节限流，声明长度过大或错误响应直接取消，超限不重发',
  bounded,
  async () => {
    const signal = new AbortController().signal
    for (const [options, pulls] of [
      [{ headers: { 'content-length': '1' } }, 17],
      [{ headers: { 'content-length': String(MiB + 1) } }, 0],
      [{ status: 401 }, 0],
    ]) {
      const sample = stream(options)
      let calls = 0
      await assert.rejects(
        complete(
          { model: 'fixture', endpoint: 'https://example.invalid' },
          { system: '', input: '', tools: [] },
          signal,
          async () => {
            calls++
            return sample.response
          },
        ),
        { uncertain: options.status !== 401 },
      )
      assert.equal(calls, 1)
      assert.deepEqual(sample.stats(), [pulls, 1, false])
      assert.equal(getEventListeners(signal, 'abort').length, 0)
    }
    const exact = new Response('"好"' + ' '.repeat(MiB - 5))
    assert.equal(await readJson(exact, signal), '好')
    assert.equal(exact.body.locked, false)
    const sample = stream()
    const billing = openStripe(
      {
        CONSORS_STRIPE_MODE: 'test',
        CONSORS_STRIPE_SECRET: 'sk_test_LOCAL_FIXTURE',
        CONSORS_STRIPE_WEBHOOK_SECRET: 'whsec_ONLY_IN_MEMORY',
        CONSORS_STRIPE_PRICE: 'price_Flat',
        CONSORS_STRIPE_USAGE_PRICE: 'price_Volume',
        CONSORS_STRIPE_METER: 'done',
        CONSORS_STRIPE_RETURN_URL: 'https://billing.invalid/',
      },
      async () => sample.response,
    )
    await assert.rejects(billing.catalog(), { status: 502 })
    assert.deepEqual(sample.stats(), [17, 1, false])
  },
)

test('资源 · 网页在解析模型与云端响应前检查长度，保留错误状态', bounded, async (t) => {
  const models = await load('frontend/infrastructure/transport/models.ts')
  const cloud = await load('frontend/infrastructure/transport/cloud.ts')
  let next
  const old = Object.getOwnPropertyDescriptor(globalThis, 'document')
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: {
      querySelector: () => ({ dataset: { token: 'fixture', model: 'demo', destination: 'local' } }),
    },
  })
  t.after(() => {
    if (old) Object.defineProperty(globalThis, 'document', old)
    else delete globalThis.document
  })
  t.mock.method(globalThis, 'fetch', async () => next.response)
  next = stream()
  await assert.rejects(models.invoke({}, new AbortController().signal), /超限/)
  assert.deepEqual(next.stats(), [17, 1, false])
  next = stream({ headers: { 'content-length': String(17 * MiB + 1) } })
  await assert.rejects(cloud.cloudRequest({}), { status: 0 })
  assert.deepEqual(next.stats(), [0, 1, false])
  next = stream({ status: 401 })
  await assert.rejects(cloud.cloudRequest({}), { status: 401 })
  assert.deepEqual(next.stats(), [2, 1, false])
})

test('资源 · 等待首字节期间可取消，成功及超时均移除计时器、读锁和监听器', bounded, async () => {
  const parent = new AbortController()
  const done = deadline(parent.signal, 10)
  done.close()
  const timeout = deadline(parent.signal, 10)
  const first = stream({}, 0)
  const timed = assert.rejects(readJson(first.response, timeout.signal), { name: 'AbortError' })
  await setTimeout(25)
  await timed
  assert.equal(done.signal.aborted, false)
  assert.equal(timeout.expired, true)
  timeout.close()
  assert.deepEqual(first.stats(), [1, 1, false])
  const next = stream({}, 0)
  const waiting = readJson(next.response, parent.signal)
  await setImmediate()
  parent.abort()
  await assert.rejects(waiting, { name: 'AbortError' })
  assert.deepEqual(next.stats(), [1, 1, false])
  assert.equal(getEventListeners(parent.signal, 'abort').length, 0)
})

async function listen(t) {
  const server = createServer().listen(0, '127.0.0.1')
  await once(server, 'listening')
  const port = server.address().port
  const origin = 'http://127.0.0.1:' + port
  async function close() {
    if (!server.listening) return
    const closed = once(server, 'close')
    server.close()
    server.closeAllConnections()
    await closed
  }
  t.after(close)
  const settings = { ...config({}, true), origin }
  const headers = { origin, 'content-type': 'application/json', 'x-consors': settings.token }
  function post(path, payload = '{}', signal) {
    return new Promise((resolve, reject) => {
      const req = request(
        origin + path,
        { method: 'POST', headers, signal, agent: false },
        (res) => {
          const parts = []
          res.on('error', reject)
          res.on('data', (chunk) => parts.push(chunk))
          res.on('end', () =>
            resolve({
              status: res.statusCode,
              body: Buffer.concat(parts).toString(),
              headers: res.headers,
            }),
          )
        },
      )
      req.on('error', reject)
      if (typeof payload === 'function') payload(req)
      else req.end(payload)
    })
  }
  return { server, settings, post, port, close }
}

test('资源 · 解析前拒绝过深或过密的 JSON，字符串里的括号和转义不计入结构', bounded, async (t) => {
  const { server, settings, post } = await listen(t)
  let calls = 0
  const cloud = {
    request() {
      calls++
      return {}
    },
  }
  server.on(
    'request',
    httpListener(createHandler(settings, null, undefined, undefined, cloud), settings),
  )
  for (const input of [
    '['.repeat(129) + ']'.repeat(129),
    '[' + '[],'.repeat(100000) + '0]',
    '[' + '0,'.repeat(400001) + '0]',
  ]) {
    assert.equal((await post(api.cloud, input)).status, 400)
  }
  assert.equal(calls, 0)
  const escaped = JSON.stringify({
    raw: JSON.stringify({ note: '"'.repeat(1000) + '[{'.repeat(1000) }),
  })
  assert.equal((await post(api.cloud, escaped)).status, 200)
  assert.equal(calls, 1)
})

test('资源 · 分块请求越界立即返回 413，API 首段到达无需等待完整响应', bounded, async (t) => {
  const { server, settings, post } = await listen(t)
  let calls = 0
  const handler = createHandler(settings, null, undefined, { request: () => ++calls })
  const gate = Promise.withResolvers()
  server.on(
    'request',
    httpListener(async (req) => {
      if (!req.url.endsWith(api.harness)) return handler(req)
      await req.text()
      const response = new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(Buffer.from('first'))
            gate.promise.then(() => {
              controller.enqueue(Buffer.from('second'))
              controller.close()
            })
          },
        }),
      )
      response.arrayBuffer = () => assert.fail('不能拷贝完整响应')
      return response
    }, settings),
  )
  const over = await post(api.duty, (req) => req.write(Buffer.alloc(160001)))
  assert.equal(over.status, 413)
  assert.equal(over.headers.connection, 'close')
  assert.equal(calls, 0)
  assert.equal((await post(api.duty)).status, 200)
  const result = await fetch(settings.origin + api.harness, {
    method: 'POST',
    body: '{}',
    headers: { connection: 'close' },
  })
  const reader = result.body.getReader()
  assert.equal(new TextDecoder().decode((await reader.read()).value), 'first')
  gate.resolve()
  assert.equal(new TextDecoder().decode((await reader.read()).value), 'second')
  assert.equal((await reader.read()).done, true)
})

test('资源 · 写回中途断开时立即取消暂停的响应流，释放在途额度', bounded, async (t) => {
  const { server, settings, post } = await listen(t)
  const stopped = Promise.withResolvers()
  let calls = 0
  server.on(
    'request',
    httpListener(async (req) => {
      await req.text()
      if (calls++) return Response.json({})
      return new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(Buffer.from('first'))
          },
          cancel() {
            stopped.resolve(req.signal.aborted)
          },
        }),
      )
    }, settings),
  )
  const ac = new AbortController()
  const response = await fetch(settings.origin + api.cloud, {
    method: 'POST',
    body: '{}',
    signal: ac.signal,
  })
  await response.body.getReader().read()
  ac.abort()
  assert.equal(await stopped.promise, true)
  assert.equal((await post(api.cloud)).status, 200)
})

test('资源 · 同步请求按路由预留，员工可并行，饱和不排队，工作结束释放配额', bounded, async (t) => {
  const { server, settings, post } = await listen(t)
  const gate = Promise.withResolvers()
  const cloudStarted = Promise.withResolvers()
  const allStarted = Promise.withResolvers()
  let calls = 0
  const slow = {
    async request() {
      calls++
      if (calls === 3) cloudStarted.resolve()
      if (calls === 32) allStarted.resolve()
      await gate.promise
      return { accepted: true }
    },
  }
  server.on(
    'request',
    httpListener(createHandler(settings, null, undefined, slow, slow, slow), settings),
  )
  const pending = Array.from({ length: 3 }, () => post(api.cloud))
  await cloudStarted.promise
  assert.equal((await post(api.cloud)).status, 503)
  assert.equal(calls, 3)
  pending.push(
    ...Array.from({ length: 29 }, (_, i) => post(api.duty, JSON.stringify({ employee: i }))),
  )
  await allStarted.promise
  const rejected = await post(api.harness)
  assert.equal(rejected.status, 503)
  assert.equal(rejected.headers['retry-after'], '1')
  assert.equal(calls, 32)
  gate.resolve()
  assert.ok((await Promise.all(pending)).every((r) => r.status === 200))
  assert.equal((await post(api.cloud)).status, 200)
  assert.equal((await post(api.harness)).status, 200)
})

test(
  '资源 · 页面代理拒绝超大会话并关闭上游，浏览器断开会终止正在等待的 API 调用',
  bounded,
  async (t) => {
    const upstream = await listen(t)
    const web = await listen(t)
    const interrupted = Promise.withResolvers()
    const started = Promise.withResolvers()
    const stopped = Promise.withResolvers()
    upstream.server.on('request', (req, res) => {
      if (req.method === 'GET') {
        res.once('close', interrupted.resolve)
        res.writeHead(200, { 'content-type': 'application/json' })
        res.write(Buffer.alloc(256 * 1024 + 1))
        return
      }
      res.once('close', stopped.resolve)
      started.resolve()
    })
    web.server.on('request', webHandler('', { web: web.port, api: upstream.port }))
    const response = await fetch(web.settings.origin, { headers: { connection: 'close' } })
    assert.equal(response.status, 503)
    await response.text()
    await interrupted.promise
    const ac = new AbortController()
    const pending = web.post(api.harness, '{}', ac.signal)
    await started.promise
    ac.abort()
    await assert.rejects(pending, { name: 'AbortError' })
    await stopped.promise
  },
)

test('资源 · 多轮请求回收连接和计时器，记录垃圾回收后的内存趋势', { timeout: 30000 }, async (t) => {
  const { server, settings, post, close } = await listen(t)
  const source = new AbortController()
  const duty = {
    async request() {
      const result = await complete(
        { endpoint: 'https://example.invalid', model: 'fixture' },
        { system: '', input: '', tools: [] },
        source.signal,
        async () => Response.json({ choices: [{ message: { content: '收到' } }] }),
      )
      return result
    },
  }
  const handler = createHandler(settings, null, undefined, duty, undefined, { request: assert.fail })
  server.on('request', httpListener(handler, settings))
  const command = { client: 'c'.repeat(48), company: 'shop', action: 'sync' }
  const legacy = JSON.stringify(command)
  const current = JSON.stringify({ version: 1, source: 'duty', command })
  const samples = []
  for (let round = 0; round < 4; round++) {
    for (let i = 0; i < 16; i++) {
      const batch = await Promise.all(
        Array.from({ length: 8 }, (_, n) =>
          n % 2 ? post(api.agentRuntime, current) : post(api.duty, legacy),
        ),
      )
      for (const [n, result] of batch.entries()) {
        assert.equal(result.status, 200)
        const value = JSON.parse(result.body)
        assert.equal((n % 2 ? value.receipt : value).body, '收到')
      }
    }
    await setImmediate()
    await setImmediate()
    global.gc?.()
    const { heapUsed, arrayBuffers, rss } = process.memoryUsage()
    const listeners = getEventListeners(source.signal, 'abort').length
    const sockets = await new Promise((resolve) => server.getConnections((err, n) => resolve(n)))
    assert.equal(sockets, 0)
    assert.equal(listeners, 0)
    samples.push({ round: round + 1, heapUsed, arrayBuffers, rss, listeners, sockets })
  }
  await close()
  await setImmediate()
  await setImmediate()
  assert.equal(server.listening, false)
  const remaining = process
    .getActiveResourcesInfo()
    .filter((name) => /TCP(Server|Socket)Wrap/i.test(name))
  assert.deepEqual(remaining, [])
  t.diagnostic(JSON.stringify({ gc: !!global.gc, requests: 512, samples, remaining }))
})
