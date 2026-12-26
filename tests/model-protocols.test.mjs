import { test } from 'node:test'
import assert from 'node:assert/strict'
import { config } from '../backend/dist/providers/settings.js'
import { routeFor, publicRoutes } from '../backend/dist/providers/model-routes.js'
import { ChatCompletionsProvider } from '../backend/dist/providers/chat-completions.js'
import { runDecisionModel } from '../backend/dist/modules/employees/adapters/decision-model.js'
import { modelEndpoint, protocols, revealsCredential } from '../shared/dist/contracts/model-protocols.js'

const key = 'synthetic-credential'
const base = 'https://proxy.invalid/tenant/v1'
const input = { system: '平台要求', input: '本轮状态', tools: [] }
const signal = new AbortController().signal
const usage = { input: 7, output: 4 }
const args = { text: '完成' }
const fn = { name: 'finish', arguments: JSON.stringify(args) }
const native = {
  'openai-chat': [ '/chat/completions', 'authorization', tool => ({
    choices: [{ finish_reason: tool ? 'tool_calls' : 'stop', message: {
      role: 'assistant', ...(tool ? { tool_calls: [{ type: 'function', function: fn }] } : { content: args.text }),
    } }], usage: { prompt_tokens: 7, completion_tokens: 4 },
  }) ],
  'openai-responses': [ '/responses', 'authorization', tool => ({
    status: 'completed', output: [tool ? { type: 'function_call', ...fn }
      : { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: args.text }] }],
    usage: { input_tokens: 7, output_tokens: 4 },
  }) ],
  anthropic: [ '/messages', 'x-api-key', tool => ({
    role: 'assistant', stop_reason: tool ? 'tool_use' : 'end_turn',
    content: [tool ? { type: 'tool_use', name: fn.name, input: args } : { type: 'text', text: args.text }],
    usage: { input_tokens: 5, cache_read_input_tokens: 2, output_tokens: 4 },
  }) ],
  gemini: [ '/models/demo:generateContent', 'x-goog-api-key', tool => ({
    candidates: [{ finishReason: 'STOP', content: { role: 'model',
      parts: [tool ? { functionCall: { name: fn.name, args } } : args] } }],
    usageMetadata: { promptTokenCount: 7, candidatesTokenCount: 3, thoughtsTokenCount: 1 },
  }) ],
  ollama: [ '/api/chat', 'authorization', tool => ({
    done: true, done_reason: 'stop', message: { role: 'assistant', content: tool ? '' : args.text,
      ...(tool ? { tool_calls: [{ function: { name: fn.name, arguments: args } }] } : {}) },
    prompt_eval_count: 7, eval_count: 4,
  }) ],
}
const settingsFor = protocol => config({ CONSORS_MODEL_PROTOCOL: protocol, CONSORS_MODEL: 'demo',
  CONSORS_API_KEY: key, CONSORS_BASE_URL: base + '/' })

for (const protocol of Object.keys(protocols)) {
  test('M33 / M71 · ' + protocol + ' 普通生成、工具、员工决策与用量', async () => {
    const [suffix, header, reply] = native[protocol]
    const settings = settingsFor(protocol)
    const target = routeFor(settings, 'demo')
    assert.equal(target.endpoint, base + suffix)
    assert.equal(modelEndpoint(base + suffix + '/', protocol, 'demo').endpoint, target.endpoint)
    assert.deepEqual(publicRoutes(settings), [{ alias: 'demo', model: 'demo',
      destination: 'https://proxy.invalid', prices: null }])
    const sent = []
    const transport = async (url, options) => {
      sent.push({ url, ...options })
      return Response.json(reply(sent.length !== 1))
    }
    const adapter = new ChatCompletionsProvider(transport)
    assert.deepEqual(await adapter.complete(target, input, signal), { body: args.text, usage })
    const forced = await adapter.complete(target, { ...input,
      tools: [{ name: 'finish', description: '提交', parameters: { type: 'object' } }] }, signal)
    assert.deepEqual(JSON.parse(forced.body), { name: 'finish', arguments: args })
    assert.deepEqual(await runDecisionModel({ alias: 'demo', ...input, signal, settings, transport }),
      { action: 'finish', text: args.text, usage })
    assert.equal(sent.length, 3)
    for (const [i, req] of sent.entries()) {
      const h = new Headers(req.headers)
      assert.equal(req.url, base + suffix)
      assert.equal(req.redirect, 'error')
      assert.equal(h.get(header), header === 'authorization' ? 'Bearer ' + key : key)
      assert.equal([...h.values()].filter(v => v.includes(key)).length, 1)
      assert.ok(!req.body.includes(key) && req.body.includes(input.system) && req.body.includes(input.input))
      const b = JSON.parse(req.body)
      if (protocol !== 'gemini') assert.equal(b.model, 'demo')
      if (protocol === 'anthropic') assert.equal(h.get('anthropic-version'), '2023-06-01')
      if (protocol === 'openai-responses') assert.equal(b.store, false)
      if (!i) assert.equal(b.tools, undefined)
      else {
        assert.match(JSON.stringify(b.tools), /"finish"/)
        if (protocol === 'gemini') assert.equal(b.toolConfig.functionCallingConfig.mode, i === 1 ? 'ANY' : 'AUTO')
        if (protocol === 'anthropic') assert.equal(b.tool_choice.type, i === 1 ? 'any' : 'auto')
        if (protocol.startsWith('openai')) assert.equal(b.tool_choice, i === 1 ? 'required' : 'auto')
      }
    }
  })
}

test('M33 / M71 · 传输异常只公开连接诊断，保留待核对语义且不重发', async () => {
  const settings = settingsFor('openai-responses')
  const target = routeFor(settings, 'demo')
  for (const [code, hints] of [
    ['ECONNREFUSED', [/拒绝连接/, /代理/]],
    ['ENOTFOUND', [/域名/]],
    ['CERT_HAS_EXPIRED', [/证书/]],
    ['UND_ERR_CONNECT_TIMEOUT', [/超时/]],
    ['VENDOR_UNKNOWN', []],
  ]) {
    let calls = 0
    const transport = async () => {
      calls++
      const cause = Object.assign(Error(target.endpoint + ' ' + key), { code })
      throw new TypeError('fetch failed ' + input.input, { cause })
    }
    function verify(error, fallback) {
      for (const hint of hints) assert.match(error.message, hint)
      if (!hints.length) assert.equal(error.message, fallback)
      for (const secret of [key, 'proxy.invalid', input.input, code])
        assert.ok(!error.message.includes(secret))
      assert.equal(error.usage, undefined)
      assert.notEqual(error.unsent, true)
      return true
    }
    await assert.rejects(new ChatCompletionsProvider(transport).complete(target, input, signal), error => {
      assert.equal(error.uncertain, true)
      return verify(error, '连接模型失败，请检查服务是否启动，接口是否兼容。')
    })
    assert.equal(calls, 1)
    await assert.rejects(runDecisionModel({ alias: 'demo', ...input, signal, settings, transport }),
      error => verify(error, '未取得有效模型回执，请先核对服务与用量。'))
    assert.equal(calls, 2)
  }
})

test('M33 · 保留代理前缀，原生模型切换，拒绝跨协议后缀、错参和凭据地址', () => {
  assert.equal(modelEndpoint('https://api.anthropic.com', 'anthropic').endpoint, 'https://api.anthropic.com/v1/messages')
  assert.equal(modelEndpoint('http://[::1]:11434/api/', 'ollama').endpoint, 'http://[::1]:11434/api/chat')
  for (const url of ['http://example.org', 'https://k@host', base + '?key=k', base + '#k', base + '/messages'])
    assert.throws(() => modelEndpoint(url, 'openai-chat'))
  assert.throws(() => modelEndpoint(base, 'gemini', '../model'))
  assert.throws(() => settingsFor('unsupported'))
  const c = config({ CONSORS_MODEL_PROTOCOL: 'gemini', CONSORS_MODEL: 'one', CONSORS_MODELS: 'two',
    CONSORS_BASE_URL: base, CONSORS_API_KEY: key,
    CONSORS_MODEL_ROUTES: JSON.stringify([{ alias: 'local', protocol: 'ollama', model: 'x:1',
      baseURL: 'http://localhost:11434' }]) })
  assert.equal(routeFor(c, 'two').endpoint, base + '/models/two:generateContent')
  assert.equal(routeFor(c, 'local').endpoint, 'http://localhost:11434/api/chat')
  assert.equal(routeFor(c, 'local').key, undefined)
})

test('M71 · 拒绝多次调用、截断、拒答和凭据回显，保留用量且不重试', async () => {
  const multiple = native.anthropic[2](true)
  multiple.content.push(multiple.content[0])
  const truncated = { ...native['openai-responses'][2](true), status: 'incomplete' }
  const refusal = { ...native.gemini[2](true), promptFeedback: { blockReason: 'SAFETY' } }
  const echo = { ...native.ollama[2](false), message: { role: 'assistant', content: key } }
  for (const [protocol, reply] of Object.entries({ anthropic: multiple, 'openai-responses': truncated,
    gemini: refusal, ollama: echo })) {
    let calls = 0
    await assert.rejects(runDecisionModel({ alias: 'demo', ...input, signal, settings: settingsFor(protocol),
      transport: async () => { calls++; return Response.json(reply) } }),
    e => { assert.deepEqual(e.usage, usage); return !e.message.includes(key) })
    assert.equal(calls, 1)
  }
})

test('M71 · 直连与员工决策共用凭据回显判定，短密钥只按完全相同处理', () => {
  assert.equal(revealsCredential('前缀 ' + key + ' 后缀', key), true)
  assert.equal(revealsCredential(JSON.stringify({ text: key }), key), true)
  assert.equal(revealsCredential('abc', 'abc'), true)
  assert.equal(revealsCredential('abcd 里含 abc', 'abc'), false)
  assert.equal(revealsCredential(key, undefined), false)
  assert.equal(revealsCredential(key, ''), false)
})
