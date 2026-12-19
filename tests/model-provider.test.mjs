import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DirectGenerationService, GenerationError, ProviderError } from '../backend/dist/application/model-provider.js'
import { ChatCompletionsProvider } from '../backend/dist/providers/chat-completions.js'
import { config } from '../backend/dist/providers/settings.js'
import { routeFor, publicRoutes } from '../backend/dist/providers/model-routes.js'

const route = { endpoint: 'https://fixture.invalid/chat/completions', model: 'demo' }
const request = { input: '合成内容', system: '摘录', tools: [] }
const result = { body: '完成', usage: { input: 2, output: 1 } }

test('M33 · 可替换适配器只执行一次，忙碌、失败与中止后释放执行位置', async () => {
  const gate = Promise.withResolvers()
  const calls = []
  const provider = {
    async complete(target, input, signal) {
      calls.push({ target, input, signal })
      if (calls.length === 1) return gate.promise
      if (calls.length === 2) throw Error('private-provider-detail')
      if (calls.length === 3) throw new ProviderError('请求已取消。', undefined, true)
      return result
    },
  }
  const service = new DirectGenerationService((data) => {
    if (!data) throw Error('未授权')
    return { route, request }
  }, provider)
  const signal = new AbortController().signal
  await assert.rejects(service.run(null, signal), { kind: 'input' })
  const active = service.run(true, signal)
  await assert.rejects(service.run(true, signal), { kind: 'busy' })
  assert.equal(service.isBusy(), true)
  assert.deepEqual(calls, [{ target: route, input: request, signal }])
  gate.resolve(result)
  assert.deepEqual(await active, result)
  await assert.rejects(service.run(true, signal), (error) =>
    error instanceof GenerationError && error.kind === 'provider' && !error.message.includes('private'))
  assert.equal(service.isBusy(), false)
  await assert.rejects(service.run(true, signal), { message: '请求已取消。' })
  assert.deepEqual(await service.run(true, signal), result)
  assert.equal(calls.length, 4)
})

test('M33 · 路由隔离配置与凭据，同一传输按别名取得独立目标', async () => {
  const secondary = {
    alias: 'review', model: 'review-model', baseURL: 'https://review.invalid/tenant',
    keyEnv: 'CONSORS_PROVIDER_REVIEW_KEY', prices: [1, 2],
  }
  const env = {
    CONSORS_MODEL: 'editor', CONSORS_BASE_URL: 'https://editor.invalid/private',
    CONSORS_API_KEY: 'fixture-primary', CONSORS_PROVIDER_REVIEW_KEY: 'fixture-secondary',
    CONSORS_MODEL_ROUTES: JSON.stringify([secondary]),
  }
  const settings = config(env)
  assert.throws(() => config({ ...env, CONSORS_PROVIDER_REVIEW_KEY: env.CONSORS_API_KEY }), /来源/)
  assert.doesNotMatch(JSON.stringify(publicRoutes(settings)), /fixture-|tenant|private/)
  const received = []
  const adapter = new ChatCompletionsProvider(async (url, init) => {
    received.push([url, init.headers.Authorization, JSON.parse(init.body).model])
    return Response.json({
      choices: [{ finish_reason: 'stop', message: { content: result.body } }],
      usage: { prompt_tokens: 2, completion_tokens: 1 },
    })
  })
  for (const alias of settings.models)
    assert.deepEqual(await adapter.complete(routeFor(settings, alias), request, new AbortController().signal), result)
  assert.deepEqual(received, [
    ['https://editor.invalid/private/chat/completions', 'Bearer fixture-primary', 'editor'],
    ['https://review.invalid/tenant/chat/completions', 'Bearer fixture-secondary', 'review-model'],
  ])
})

test('M33 · 未授权工具、非数组选项、截断和坏参数均拒绝，保留用量且不重试', async () => {
  const call = { type: 'function', function: { name: 'draft_markdown', arguments: '{}' } }
  const input = { ...request, tools: [{ name: 'draft_markdown' }], invalidTool: '未获准' }
  const tools = (calls) => ({ finish_reason: 'tool_calls', message: { tool_calls: calls } })
  const cases = [
    [tools([{ ...call, function: { name: 'unexpected', arguments: '{}' } }])],
    [tools([call, call])],
    { 0: tools([call]) },
    [{ finish_reason: 'length', message: { content: '未完成' } }],
    [tools([{ ...call, function: { name: 'draft_markdown', arguments: '{' } }])],
  ]
  const usage = { prompt_tokens: 2, completion_tokens: 1 }
  let sent = 0
  const provider = new ChatCompletionsProvider(async () => {
    const choices = cases[sent++] ?? [tools([call])]
    return Response.json({ choices, usage })
  })
  const service = new DirectGenerationService(() => ({ route, request: input }), provider)
  const signal = new AbortController().signal
  await assert.rejects(service.run({}, signal), { kind: 'provider', message: '未获准' })
  assert.equal(service.isBusy(), false)
  for (let i = 1; i < cases.length; i++) {
    await assert.rejects(provider.complete(route, input, signal), (error) => {
      assert.ok(error instanceof ProviderError)
      assert.deepEqual(error.usage, result.usage)
      return !error.uncertain
    })
  }
  assert.equal(sent, cases.length)
  const reply = await service.run({}, signal)
  assert.deepEqual(JSON.parse(reply.body), { name: 'draft_markdown', arguments: {} })
})
