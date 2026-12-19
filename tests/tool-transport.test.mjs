import assert from 'node:assert/strict'
import { getEventListeners } from 'node:events'
import { setImmediate as flush } from 'node:timers/promises'
import test from 'node:test'
import * as adapter from '../backend/dist/modules/employees/adapters/mcp.js'
import { handleTools } from '../backend/dist/modules/tools/registry.js'

const definition = {
  type: 'mcp',
  id: 'office',
  label: '本次核对',
  url: 'https://example.invalid/bridge',
  tokenEnv: 'CONSORS_TOOL_EXAMPLE',
  tools: ['review'],
}
const spec = { name: 'review', inputSchema: { type: 'object' } }
const init = { protocolVersion: '2025-06-18', capabilities: { tools: {} } }

async function office() {
  const env = {
    CONSORS_CONNECTORS: JSON.stringify([definition]),
    CONSORS_TOOL_EXAMPLE: 'sample-only-one',
  }
  const methods = []
  const [meta] = (await handleTools({ action: 'catalog' }, undefined, undefined, env)).connectors
  const item = {
    connector: meta.id,
    key: meta.key,
    tool: spec.name,
    schema: JSON.stringify(spec.inputSchema, null, 2),
  }
  const order = {
    company: 'shop',
    owner: 'an',
    item,
    args: { topic: '日期' },
    env,
    verify() {},
  }
  const request = {
    company: order.company,
    owner: order.owner,
    id: meta.id,
    key: meta.key,
    tool: item.tool,
    schema: item.schema,
    input: order.args,
  }
  async function ticket() {
    const { nonce } = await handleTools({ ...request, action: 'prepare' }, undefined, undefined, env)
    return { ...request, action: 'run', nonce }
  }
  function transport(onRequest) {
    return async (_, opts) => {
      const { method, params, id } = JSON.parse(opts.body)
      methods.push(method)
      const result = await onRequest?.(method, params, id)
      if (result instanceof Response) return result
      if (method === 'notifications/initialized') return new Response(null, { status: 202 })
      const fallback =
        method === 'initialize'
          ? init
          : method === 'tools/list'
            ? { tools: [spec] }
            : { content: [{ type: 'text', text: '回信' }] }
      return Response.json({ jsonrpc: '2.0', id, result: result ?? fallback })
    }
  }
  return { env, item, order, methods, ticket, transport }
}

test('M83 只在内部绑定实际凭据，预览拒绝未列入名单的工具，失效连接互相隔离', async () => {
  const { env, item } = await office()
  const first = adapter.mcpBinding(item, env)
  const destination = await adapter.previewDestination(item, env)
  assert.deepEqual(destination, {
    origin: 'https://example.invalid',
    label: definition.label,
    tool: item.tool,
  })
  assert.match(first, /^[a-f0-9]{64}$/)
  env.CONSORS_TOOL_EXAMPLE = 'sample-only-two'
  assert.notEqual(adapter.mcpBinding(item, env), first)
  const broken = { ...definition, id: 'other', tokenEnv: 'CONSORS_TOOL_UNSET' }
  env.CONSORS_CONNECTORS = JSON.stringify([broken, definition])
  assert.deepEqual(await adapter.previewDestination(item, env), destination)
  await assert.rejects(adapter.previewDestination({ ...item, tool: 'different' }, env))
  delete env.CONSORS_TOOL_EXAMPLE
  assert.throws(() => adapter.mcpBinding(item, env), /配置/)
  await assert.rejects(adapter.previewDestination(item, env), /配置/)
})

test('M83 分页期间轮换凭据、撤销名单或更换目标，停止在实际发送前', async () => {
  for (const change of [
    (env) => (env.CONSORS_TOOL_EXAMPLE = 'sample-only-two'),
    (env) => (env.CONSORS_CONNECTORS = '[]'),
    (env) => {
      env.CONSORS_CONNECTORS = JSON.stringify([{ ...definition, url: 'https://example.invalid/new' }])
    },
  ]) {
    const { env, order, methods, transport } = await office()
    const run = transport((method) => {
      if (method === 'tools/list') change(env)
    })
    await assert.rejects(adapter.runMcp({ ...order, transport: run }))
    assert.deepEqual(methods, ['initialize', 'notifications/initialized', 'tools/list'])
  }
})

test('M83 同名工具和不完整目录拒绝执行，包括已找到目标后的分页', async () => {
  for (const list of [
    () => ({ tools: [spec, spec] }),
    ({ cursor }) => (cursor ? { tools: [spec] } : { tools: [spec], nextCursor: 'second' }),
    ({ cursor }) => ({ tools: cursor ? [] : [spec], nextCursor: 'repeated' }),
    ({ cursor = '' }) => ({ tools: cursor ? [] : [spec], nextCursor: cursor + 'x' }),
  ]) {
    const { order, methods, transport } = await office()
    const run = transport((method, params) => (method === 'tools/list' ? list(params) : undefined))
    await assert.rejects(adapter.runMcp({ ...order, transport: run }), /重名|重复|分页/)
    assert.ok(!methods.includes('tools/call'))
    assert.ok(methods.filter((m) => m === 'tools/list').length <= 4)
  }
})

test('M83 在途参数固定到本次确认，并发重放和失效后的迟到正文均不采用', async () => {
  const { env, methods, transport, ticket } = await office()
  const request = await ticket()
  const held = Promise.withResolvers()
  const started = Promise.withResolvers()
  let sent
  const send = transport(async (method, params) => {
    if (method === 'tools/list') {
      started.resolve()
      await held.promise
    }
    if (method === 'tools/call') {
      sent = params.arguments
      env.CONSORS_TOOL_EXAMPLE = 'sample-only-two'
    }
  })
  const first = handleTools(request, undefined, send, env)
  await started.promise
  await assert.rejects(handleTools(request, undefined, send, env), /确认/)
  request.input.topic = '其他'
  held.resolve()
  await assert.rejects(first)
  assert.deepEqual(sent, { topic: '日期' })
  assert.equal(methods.filter((m) => m === 'tools/call').length, 1)
})

test('M83 外部调用等不到响应头时在截止时间退出，父监听和迟到响应均释放', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { env, ticket } = await office()
  const { signal } = new AbortController()
  const delayed = Promise.withResolvers()
  let inner,
    calls = 0,
    discarded = 0
  const send = (_, options) => {
    calls++
    inner = options.signal
    return delayed.promise
  }
  const request = await ticket()
  const pending = handleTools(request, signal, send, env)
  t.mock.timers.tick(18000)
  const finished = await Promise.race([
    pending.then(() => 'unexpected', (error) => error.message),
    flush().then(() => 'stalled'),
  ])
  const body = new ReadableStream({
    cancel() {
      discarded++
    },
  })
  delayed.resolve(new Response(body))
  await flush()
  assert.match(finished, /中断.*核对/)
  assert.equal(discarded, 1)
  assert.equal(inner.aborted, true)
  for (const active of [signal, inner]) assert.equal(getEventListeners(active, 'abort').length, 0)
  await assert.rejects(handleTools(request, signal, send, env), /确认/)
  assert.equal(calls, 1)
})

test('M83 审批后授权立刻失效，内部预检票据及时回收', async () => {
  const { order, methods, transport } = await office()
  const send = transport()
  // The registry allows 200 simultaneous preparations. Revocation must not
  // occupy one of those slots until the 120-second expiration.
  for (let i = 0; i <= 200; i++) {
    let checks = 0
    const verify = () => {
      if (++checks === 2) throw Error('撤权')
    }
    await assert.rejects(adapter.runMcp({ ...order, transport: send, verify }), /撤权/)
  }
  assert.deepEqual(methods, [])
  assert.equal(await adapter.runMcp({ ...order, transport: send }), '回信')
})

test('M83 拒绝回显连接凭据和网络超限正文，目录截断由运行时处理', async () => {
  const { env, order, transport } = await office()
  const run = (text) =>
    adapter.runMcp({
      ...order,
      transport: transport((method) =>
        method === 'tools/call' ? { content: [{ type: 'text', text }] } : undefined,
      ),
    })
  const denied = () => new Response(env.CONSORS_TOOL_EXAMPLE, { status: 401 })
  await assert.rejects(adapter.runMcp({ ...order, transport: denied }), {
    message: '工具请求失败，凭据无效或权限不足，请先核对外部执行结果',
  })
  const blocked = { message: '服务响应包含凭据，已停止显示' }
  await assert.rejects(run(env.CONSORS_TOOL_EXAMPLE), blocked)
  const description = 'x'.repeat(355) + env.CONSORS_TOOL_EXAMPLE
  const catalog = transport((method) => {
    if (method === 'tools/list') return { tools: [{ ...spec, description }] }
  })
  await assert.rejects(adapter.runMcp({ ...order, transport: catalog }), blocked)
  await assert.rejects(run('x'.repeat(262145)), /超过 256 KiB/)
  const body = '测'.repeat(32000)
  assert.equal(await run(body), body)

  const stream = transport((method, _, id) => {
    if (method !== 'tools/call') return
    const result = { content: [{ type: 'text', text: '收到' }] }
    const frame = 'data: ' + JSON.stringify({ jsonrpc: '2.0', id, result }) + '\r\n\r\n'
    const data = new ReadableStream({
      start(controller) {
        for (const byte of new TextEncoder().encode(frame)) controller.enqueue(Uint8Array.of(byte))
        controller.close()
      },
    })
    return new Response(data, { headers: { 'content-type': 'text/event-stream' } })
  })
  assert.equal(await adapter.runMcp({ ...order, transport: stream }), '收到')
})
