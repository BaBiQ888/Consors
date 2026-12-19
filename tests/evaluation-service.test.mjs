import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { evaluateCommand } from '../backend/dist/modules/evaluation/controller.js'
import { controlled } from '../backend/dist/modules/evaluation/adapters/controlled.js'
import { call } from './work-order-fixture.mjs'

const target = 'https://provider.invalid'
const env = {
  CONSORS_MODEL: 'private-model', CONSORS_API_KEY: 'synthetic-only',
  CONSORS_BASE_URL: target + '/tenant-unique/v1',
  CONSORS_INPUT_PER_MILLION: '1', CONSORS_OUTPUT_PER_MILLION: '2',
}
const flags = ['--mode=live', '--case=confirmed', '--model=private-model',
  '--send-to=' + target, '--max-calls=4', '--max-usd=1']

test('M87 默认不外发，显式授权不能用多例、来源前缀、无价格或重复参数代替', async () => {
  let sends = 0
  const forbidden = async () => { sends++; throw Error('unexpected') }
  const run = (args, settings = env) => evaluateCommand(args, settings, undefined, forbidden)
  assert.equal((await run([])).calls, 0)
  assert.equal((await run(['--mode=controlled', '--case=confirmed'])).summary.passed, 1)
  for (const flag of flags) await assert.rejects(run(flags.filter(f => f !== flag)))
  for (const change of ['--case=all', '--max-calls=13', '--max-usd=0', '--max-usd=0.0000001',
    '--model=other', '--send-to=' + target + '.invalid', '--send-to=' + target + '/tenant-unique'])
    await assert.rejects(run(flags.map(f => f.split('=')[0] === change.split('=')[0] ? change : f)))
  await assert.rejects(run([...flags, '--max-calls=1']))
  await assert.rejects(run(flags, { ...env, CONSORS_INPUT_PER_MILLION: '0' }))
  await assert.rejects(run(flags, { ...env, CONSORS_INPUT_PER_MILLION: '', CONSORS_OUTPUT_PER_MILLION: '' }))
  await assert.rejects(run(flags, { ...env, CONSORS_MODEL: '' }))
  assert.equal(sends, 0)
})

test('M87 本机兼容 HTTP 实际收发，仅选中别名和对应凭据可达，逐轮对账且不输出正文', async (t) => {
  const received = []
  const server = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    received.push([req.url, req.headers.authorization, JSON.parse(body).model])
    const reply = await controlled('', { body })
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(await reply.text())
  })
  t.after(() => { server.close(); server.closeAllConnections() })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const origin = 'http://127.0.0.1:' + server.address().port
  const settings = { ...env, CONSORS_PROVIDER_EVAL_KEY: 'isolated-key',
    CONSORS_MODEL_ROUTES: JSON.stringify([{ alias: 'local', model: 'upstream-test',
      baseURL: origin + '/demo/v1', prices: [3, 5], keyEnv: 'CONSORS_PROVIDER_EVAL_KEY' }]) }
  const args = flags.map(f => f.replace(target, origin).replace('private-model', 'local'))
  const result = await evaluateCommand(args, settings)
  assert.equal(result.mode, 'live')
  assert.match(result.routeId, /^[a-f0-9]{16}$/)
  assert.equal(result.summary.passed, 1)
  assert.deepEqual(received, Array(2).fill(['/demo/v1/chat/completions', 'Bearer isolated-key', 'upstream-test']))
  assert.equal(result.summary.estimatedMicros, 82)
  const [report] = result.reports
  assert.equal(report.receipts.length, 2)
  for (const row of report.receipts) {
    assert.ok(Number.isSafeInteger(row.at))
    assert.deepEqual(row, { at: row.at, inputTokens: 7, outputTokens: 4, estimatedMicros: 41 })
  }
  assert.doesNotMatch(JSON.stringify(result), /demo|private-model|upstream-test|isolated-key|synthetic-only|127\.0|周三|PRIVATE/)
})

test('M87 缺料可自主等待，未知用量、超出估价或调用次数不足不能判作通过', async () => {
  const waiting = await evaluateCommand(flags.map(f => f.replace('confirmed', 'missing')), env,
    undefined, (_, init) => JSON.parse(JSON.parse(init.body).messages.at(-1).content).history
      .some(e => e.name === 'read_source')
      ? call('wait_for_event', { reason: '请确认开馆日期。', timeoutSeconds: 60 }) : call('read_source'))
  assert.equal(waiting.reports[0].phase, 'listening')
  assert.equal(waiting.summary.passed, 1)
  const capped = await evaluateCommand(flags.map(f => f.replace('calls=4', 'calls=1')), env,
    undefined, controlled)
  assert.equal(capped.summary.calls, 1)
  assert.equal(capped.summary.passed, 0)
  for (const usage of [null, { prompt_tokens: 2000000, completion_tokens: 1 }]) {
    const result = await evaluateCommand(flags, env, undefined, async (url, init) => {
      const body = await (await controlled(url, init)).json()
      return Response.json({ ...body, usage })
    })
    assert.equal(result.summary.passed, 0)
    assert.ok(result.reports[0].reasons.includes(usage ? 'BUDGET_EXCEEDED' : 'UNVERIFIED_USAGE'))
    if (!usage) assert.equal(result.summary.estimatedMicros, null)
  }
})
