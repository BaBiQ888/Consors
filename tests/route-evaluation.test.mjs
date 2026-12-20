import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { routeCommand } from '../backend/dist/modules/evaluation/route-controller.js'
import { officeCache } from '../backend/dist/modules/evaluation/adapters/cache.js'
import { controlled } from '../backend/dist/modules/evaluation/adapters/controlled.js'

const env = {
  CONSORS_MODEL: 'primary', CONSORS_BASE_URL: 'http://127.0.0.1:11434/tenant-test',
  CONSORS_INPUT_PER_MILLION: '1', CONSORS_OUTPUT_PER_MILLION: '2',
  CONSORS_API_KEY: 'synthetic-only', CONSORS_PROVIDER_TRIAL_KEY: 'alternative-test',
  CONSORS_MODEL_ROUTES: JSON.stringify([{
    alias: 'trial', model: 'trial-upstream', baseURL: 'https://target.invalid/v1',
    prices: [1, 1], keyEnv: 'CONSORS_PROVIDER_TRIAL_KEY',
  }]),
}
const preview = async (settings = env) => (await routeCommand([], settings)).routes
function live(route, cache = 'scoped') {
  return ['--mode=live', '--case=confirmed', '--model=' + route.alias,
    '--send-to=' + route.destination, '--approve=' + route.routeId, '--cache=' + cache,
    '--privacy=' + (route.local ? 'local' : 'allow-remote'), '--max-calls=8', '--max-usd=1']
}
const policy = ['--mode=compare', '--privacy=local', '--prefer=estimate',
  '--max-calls=8', '--max-usd=1', '--max-ms=120000']
const compare = (runs, bills = [], args = policy, settings = env) =>
  routeCommand(args, settings, JSON.stringify({ runs, bills }))
const fake = (route, cache = 'scoped', settings = env) =>
  routeCommand(live(route, cache), settings, '', undefined, controlled)

test('M94 本机回环接入并核对供应商缓存回执，保留原价估算，跨办公室不复用键', async t => {
  const received = []
  const server = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    received.push(JSON.parse(body))
    const result = await (await controlled('', { body })).json()
    result.usage.prompt_tokens_details = { cached_tokens: received.length % 2 ? 0 : 4 }
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify(result))
  })
  t.after(() => { server.close(); server.closeAllConnections() })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const settings = { ...env, CONSORS_BASE_URL: 'http://127.0.0.1:' + server.address().port + '/v1' }
  const [route] = await preview(settings)
  const first = await routeCommand(live(route), settings)
  const second = await routeCommand(live(route), settings)
  const baseline = await routeCommand(live(route, 'default'), settings)
  assert.equal(received.length, 6)
  assert.equal(first.passed, true)
  assert.equal(first.phase, 'done')
  assert.deepEqual(first.reasons, [])
  assert.equal(first.cacheHits, 1)
  assert.equal(first.cacheUnknown, 0)
  assert.equal(first.cachedTokens, 4)
  assert.equal(first.inputTokens, 14)
  assert.equal(first.estimatedMicros, 30)
  assert.notEqual(first.runId, second.runId)
  assert.match(received[0].prompt_cache_key, /^[a-f0-9]{48}$/)
  assert.notEqual(received[0].prompt_cache_key, received[2].prompt_cache_key)
  assert.equal('prompt_cache_key' in received[4], false)
  assert.equal(baseline.cacheHits, 1)
  assert.doesNotMatch(JSON.stringify(first), /127\.0|primary|tenant-test|synthetic-only|PRIVATE|周三/)
  assert.ok(!JSON.stringify(first).includes(received[0].prompt_cache_key))
})

test('M94 原生 Messages 逐轮回放评测，拒绝旧协议授权及专有缓存参数', async () => {
  const settings = { ...env, CONSORS_MODEL_PROTOCOL: 'anthropic' }
  const [route] = await preview(settings)
  const requests = []
  async function provider(url, init) {
    const body = JSON.parse(init.body)
    requests.push({ url, body })
    const { choices } = await (await controlled('', { body: JSON.stringify({
      messages: body.messages, tools: body.tools.map(tool => ({ function: tool })),
    }) })).json()
    const fn = choices[0].message.tool_calls[0].function
    return Response.json({ role: 'assistant', stop_reason: 'tool_use',
      content: [{ type: 'tool_use', name: fn.name, input: JSON.parse(fn.arguments) }],
      usage: { input_tokens: 7, output_tokens: 4 } })
  }
  await assert.rejects(routeCommand(live(route), settings, '', undefined, provider))
  await assert.rejects(routeCommand(live((await preview())[0], 'default'), settings, '', undefined, provider))
  assert.equal(requests.length, 0)
  const result = await routeCommand(live(route, 'default'), settings, '', undefined, provider)
  assert.equal(result.passed, true)
  assert.equal(result.estimatedMicros, 30)
  assert.equal(requests.length, 2)
  for (const req of requests) {
    assert.equal(req.url, env.CONSORS_BASE_URL + '/messages')
    assert.equal('prompt_cache_key' in req.body, false)
  }
})

test('M94 相同员工同前缀才复用随机键，保留本轮输入，冲突及缺失回执标未知', () => {
  const meter = officeCache('scoped')
  const encode = (employee, turn, system = 'guide') => meter.adapter.encode({
    model: 'primary', tools: [], input: JSON.stringify({ employee, turn }), system,
  })
  const first = encode('lin', 1)
  const later = encode('lin', 2)
  assert.equal(first.prompt_cache_key, later.prompt_cache_key)
  assert.notEqual(first.messages[1].content, later.messages[1].content)
  assert.notEqual(first.prompt_cache_key, encode('lin', 3, 'new').prompt_cache_key)
  assert.notEqual(first.prompt_cache_key, encode('he', 1).prompt_cache_key)
  for (const detail of [{}, { prompt_cache_hit_tokens: 20 }, { prompt_cache_hit_tokens: 2,
    prompt_tokens_details: { cached_tokens: 1 } }, { prompt_cache_hit_tokens: 1, prompt_cache_miss_tokens: 7 },
    { prompt_cache_hit_tokens: 2, prompt_cache_miss_tokens: 5 }])
    meter.adapter.decode({ usage: { prompt_tokens: 7, ...detail } })
  assert.deepEqual(meter.observation(6), { cachedTokens: 2, cacheHits: 1, cacheUnknown: 5 })
  meter.close()
})

test('M94 比较同例用量、时延和人工核账，缺实扣不作零，按隐私与质量过滤', async () => {
  const [local, remote] = await preview()
  const a = await fake(local)
  const b = await fake(remote, 'default')
  const result = await compare([a, b])
  assert.equal(result.recommended.routeId, a.routeId)
  assert.equal(result.rows[0].cacheUnknown, 2)
  assert.equal(result.rows[0].actualMicros, null)
  assert.deepEqual(result.rows[1].rejected, ['PRIVACY'])
  const external = policy.map(f => f.replace('local', 'allow-remote'))
  const bill = external.map(f => f.replace('estimate', 'bill'))
  const latency = external.map(f => f.replace('estimate', 'latency'))
  assert.equal((await compare([a, b], [], external)).recommended.routeId, b.routeId)
  assert.equal((await compare([a, b], [], bill)).recommended, null)
  const paid = await compare([a, b], [{ runId: b.runId, routeId: b.routeId, actualMicros: 16 }], bill)
  assert.equal(paid.rows[1].differenceMicros, -6)
  assert.equal(paid.recommended.routeId, b.routeId)
  const slow = { ...a, durationMs: 500 }
  const fast = { ...b, durationMs: 1 }
  assert.equal((await compare([slow, fast], [], latency)).recommended.routeId, b.routeId)
  assert.equal((await compare([slow, { ...fast, passed: false, reasons: ['wrong_notice'] }], [], latency)).recommended.routeId, a.routeId)
  assert.equal((await compare([slow, fast], [], policy.map(f => f.replace('120000', '2')))).recommended, null)
  assert.equal((await compare([a, b], [{ runId: a.runId, routeId: a.routeId, actualMicros: 1000001 }]))
    .recommended, null)
  const stale = await compare([a, b], [], policy, { ...env, CONSORS_INPUT_PER_MILLION: '3' })
  assert.deepEqual(stale.rows[0].rejected, ['ROUTE_CHANGED'])
})

test('M94 拒绝缺例、换集、重复及错配账单，CLI 只离线读取有界样本', async () => {
  const [local] = await preview()
  const a = await fake(local)
  const b = await fake(local, 'default')
  const line = { runId: a.runId, routeId: a.routeId, actualMicros: 2 }
  for (const bad of [{ caseId: 'review' }, { suite: 'opening-v2' }, { cachedTokens: 15 },
    { mode: 'controlled' }, { runId: a.runId }, { extra: 'private' }])
    await assert.rejects(compare([a, { ...b, ...bad }]))
  await assert.rejects(compare([a, b], [line, line]))
  await assert.rejects(compare([a, b], [{ ...line, routeId: 'a'.repeat(32) }]))
  const script = fileURLToPath(new URL('../scripts/route-evaluation.mjs', import.meta.url))
  const run = input => spawnSync(process.execPath, [script, ...policy], { input, env, encoding: 'utf8' })
  const result = run(JSON.stringify({ runs: [a, b] }))
  assert.equal(result.status, 0, result.stderr)
  assert.equal(JSON.parse(result.stdout).callsSent, 0)
  assert.equal(run(' '.repeat(65537)).status, 2)
})

test('M94 隐私、同源路径改动、审批、参数、预算和凭据变更均在外发前阻断', async () => {
  const [local, remote] = await preview()
  let sent = 0
  const forbidden = async () => { sent++; throw Error() }
  const invoke = (args, settings = env) => routeCommand(args, settings, '', undefined, forbidden)
  const args = live(local)
  for (const flag of args) await assert.rejects(invoke(args.filter(item => item !== flag)))
  await assert.rejects(invoke(live(remote).map(f => f.replace('allow-remote', 'local'))))
  await assert.rejects(invoke(args, { ...env, CONSORS_BASE_URL: env.CONSORS_BASE_URL + '/different' }))
  await assert.rejects(invoke([...args, '--case=confirmed']))
  const blocked = await invoke(args.map(f => f.replace('--max-usd=1', '--max-usd=0.000001')))
  assert.equal(blocked.passed, false)
  assert.equal(sent, 0)
  const settings = { ...env }
  const changed = await routeCommand(args, settings, '', undefined, async (url, init) => {
    sent++
    settings.CONSORS_API_KEY = 'rotated'
    return controlled(url, init)
  })
  assert.equal(changed.passed, false)
  assert.ok(changed.reasons.includes('UNVERIFIED_USAGE'))
  assert.equal(sent, 1)
})
