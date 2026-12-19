import assert from 'node:assert/strict'
import { getEventListeners } from 'node:events'
import { setImmediate } from 'node:timers/promises'
import test from 'node:test'
import { handleTools } from '../backend/dist/modules/tools/registry.js'

async function client(type, transport, signal) {
  const conn = { id: 'demo', label: '测试', type, url: 'https://example.invalid/' }
  if (type === 'mcp') conn.tools = ['summary']
  const env = { CONSORS_CONNECTORS: JSON.stringify([conn]) }
  const call = (data) => handleTools(data, signal, transport, env)
  const [{ id, key }] = (await call({ action: 'catalog' })).connectors
  const request = { id, key, company: 'A', owner: 'B', tool: '', input: {} }
  return {
    list: () => call({ id, key, action: 'list', confirm: true }),
    probe: () => call({ id, key, action: 'probe', confirm: true }),
    async prepare() {
      const { nonce } = await call({ ...request, action: 'prepare' })
      return () => call({ ...request, action: 'run', nonce })
    },
  }
}

// All fake transports settle in microtasks. A pending cancel must not block the caller.
function settled(call) {
  return Promise.race([call, setImmediate().then(() => assert.fail('调用仍在等待流结束'))])
}

function pending({ headers, status, chunk, onRead } = {}) {
  let cancelled = 0
  const body = new ReadableStream(
    {
      start(controller) {
        if (chunk) controller.enqueue(chunk)
      },
      pull() {
        onRead?.()
      },
      cancel() {
        cancelled++
        return new Promise(() => {})
      },
    },
    { highWaterMark: 0 },
  )
  return {
    response: new Response(body, { headers, status }),
    released() {
      assert.equal(cancelled, 1)
      assert.equal(body.locked, false)
    },
  }
}

test('M14 · MCP 初始化拒绝无效会话标识和响应类型时直接取消正文', async () => {
  for (const [headers, message] of [
    [{ 'mcp-session-id': 'bad id', 'content-type': 'application/json' }, /会话标识/],
    [{ 'content-type': 'text/plain' }, /Streamable HTTP/],
  ]) {
    const source = pending({ headers })
    const mcp = await client('mcp', () => source.response)
    await assert.rejects(settled(mcp.list()), message)
    source.released()
  }
})

test('M14 · 网页和应用拒绝非文本响应后释放正文，单次确认不能重放', async () => {
  for (const type of ['web', 'app']) {
    const source = pending({ headers: { 'content-type': 'image/png' } })
    const run = await (await client(type, () => source.response)).prepare()
    await assert.rejects(settled(run()), /仅支持 HTML/)
    source.released()
    await assert.rejects(run(), /确认已失效/)
  }
})

test('M14 · 请求失败、声明超限、分块超限均不等待底层取消完成', async () => {
  for (const [init, message] of [
    [{ status: 503 }, /工具请求失败/],
    [{ headers: { 'content-length': '262145' } }, /超过 256 KiB/],
    [{ chunk: new Uint8Array(262145) }, /超过 256 KiB/],
  ]) {
    const source = pending(init)
    const run = await (await client('web', () => source.response)).prepare()
    await assert.rejects(settled(run()), message)
    source.released()
  }
})

test('M14 · 探测和 MCP 通知舍弃正文，SSE 收到匹配结果后立即释放读取器', async () => {
  const probe = pending()
  const app = await client('app', () => probe.response)
  assert.deepEqual(await settled(app.probe()), { status: 200 })
  probe.released()

  const init = Response.json({
    jsonrpc: '2.0',
    id: 1,
    result: { protocolVersion: '2025-06-18', capabilities: { tools: {} } },
  })
  const notification = pending({ status: 202 })
  const events = pending({
    headers: { 'content-type': 'text/event-stream' },
    chunk: new TextEncoder().encode('data: {"jsonrpc":"2.0","id":2,"result":{"tools":[]}}\n\n'),
  })
  const responses = [init, notification.response, events.response]
  const { signal } = new AbortController()
  let active
  const mcp = await client(
    'mcp',
    (_, opts) => {
      active = opts.signal
      return responses.shift()
    },
    signal,
  )
  assert.deepEqual(await settled(mcp.list()), { tools: [] })
  assert.equal(getEventListeners(signal, 'abort').length, 0)
  assert.equal(getEventListeners(active, 'abort').length, 0)
  assert.equal(init.body.locked, false)
  notification.released()
  events.released()
})

test('M14 · 传输忽略取消时也能停止等待正文，提示核对执行结果且不自动重发', async () => {
  const controller = new AbortController()
  const source = pending({ onRead: () => controller.abort() })
  let calls = 0
  const app = await client(
    'app',
    () => {
      calls++
      return source.response
    },
    controller.signal,
  )
  const run = await app.prepare()
  await assert.rejects(settled(run()), /中断.*核对/)
  source.released()
  assert.equal(calls, 1)
})
