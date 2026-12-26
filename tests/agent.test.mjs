import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
import { JSDOM } from 'jsdom'
import { load } from './load.mjs'
import { config, gatewayPage } from '../backend/dist/http/gateway.js'
import { openDuty } from '../backend/dist/modules/workforce/application/duty.js'
import { execute } from '../backend/dist/generated/worker.js'
const { sampleText } = await load('shared/domain/platform/work.ts')
const { makeCompany, backup, restore, transition } = await load('shared/domain/office/model.ts')
const { defaults, toolNames, validateAccess } = await load('shared/domain/employees/agent.ts')
const { WorkQueue } = await load('frontend/modules/employees/application/tasks.ts')
const { settle } = await load('frontend/modules/platform/application/dispatch.ts')
const staffProfile = {
  model: 'writer',
  system: '先判断材料是否足够，避免编造。',
  tools: ['cite_lines', 'draft_markdown', 'plan_team'],
}
const settings = config({
  CONSORS_MODEL: 'base',
  CONSORS_MODELS: 'reader,writer',
  CONSORS_MODEL_PRICES: '{"writer":[5,10]}',
  CONSORS_API_KEY: 'test-private-token',
})
const ticket = (more = {}) => ({
  id: 'do1',
  target: 'task1',
  kind: 'agent',
  name: 'writer',
  engine: 'model',
  role: '编辑',
  prompt: '谁负责初稿？',
  source: { id: 'source1', name: '来自这一次的原始资料.md', text: sampleText },
  scope: { owner: 'owner1', company: 'acme', task: 'task1', source: 'source1' },
  profile: structuredClone(staffProfile),
  ...more,
})
const usage = { prompt_tokens: 80, completion_tokens: 15 }
const response = (name, args) => ({
  type: 'function',
  function: { name, arguments: JSON.stringify(args) },
})
function connect(t, calls, settingsOverride = settings) {
  const requests = []
  const service = openDuty({
    path: ':memory:',
    settings: settingsOverride,
    prices: [1, 2],
    transport: async (url, init) => {
      requests.push(JSON.parse(init.body))
      return Response.json({
        choices: [{ finish_reason: 'tool_calls', message: { tool_calls: calls } }],
        usage,
      })
    },
  })
  t.after(() => service.close())
  const req = (action, more = {}) =>
    service.request({ client: 'a'.repeat(48), company: 'acme', action, pending: ['do1'], ...more })
  const done = async () => {
    for (let i = 0; i < 100; i++) {
      const job = req('sync').jobs[0]
      if (['done', 'needsInput', 'failed'].includes(job?.status)) return job
      await delay(5)
    }
    assert.fail('no receipt')
  }
  return {
    req,
    done,
    requests,
    limit: (calls, usd = null) => req('limit', { calls, usd, target: '' }),
    run: (j = ticket()) => req('submit', { ticket: j }),
  }
}
test('M8 model list and independent prices stay on a fixed provider, invalid model settings are rejected', () => {
  const page = gatewayPage('<head></head>', settings, true)
  assert.match(page, /writer/)
  assert.doesNotMatch(page, /test-private-token|先判断材料/)
  for (const v of ['[]', '{"a":[5,1]}', '{"writer":[1]}', '{"writer":[1,-1]}', '{"base":[1,1]}']) {
    assert.throws(() =>
      config({ CONSORS_MODEL: 'base', CONSORS_MODELS: 'writer', CONSORS_MODEL_PRICES: v }),
    )
  }
  assert.throws(() => config({ CONSORS_MODELS: 'other' }, true))
})
test('M8 local Pi selects evidence, brief, material request and proposed team tasks without calling a provider', async () => {
  for (const [prompt, tool] of [
    ['谁负责初稿和封面？', 'cite_lines'],
    ['整理重点', 'build_brief'],
    ['谁负责采购合同？', 'request_material'],
    ['建议团队分工，整理风险和标题', 'plan_team'],
  ]) {
    const { output } = await execute(
      ticket({ engine: 'extract', name: '本地自主处理', profile: defaults(), prompt }),
      new AbortController().signal,
      { generate: () => assert.fail('provider called') },
    )
    assert.equal(output.decision.tool, tool)
    assert.equal(output.need, tool === 'request_material')
    if (tool === 'cite_lines') assert.deepEqual(output.citations.map((c) => c.line).sort(), [4, 5])
    if (tool === 'plan_team') assert.deepEqual(output.decision.parts, ['actions', 'risks', 'titles'])
    assert.equal(output.usage.input, 0)
  }
})
test('M8 scoped model choice lists only allowed tools, binds the staff prompt and bills this model exactly once', async (t) => {
  const b = connect(t, [response('cite_lines', { lines: ['1:4'] })])
  assert.equal(b.run().jobs[0].status, 'budget')
  assert.equal(b.requests.length, 0)
  b.limit(1)
  b.req('resume', { id: 'do1' })
  const j = await b.done()
  assert.equal(j.status, 'done', j.message)
  assert.equal(j.name, 'writer')
  assert.equal(j.estimate, 550)
  assert.equal(j.result.output.citations[0].line, 4)
  assert.equal(j.result.output.decision.tool, 'cite_lines')
  b.run()
  assert.equal(b.requests.length, 1)
  const sent = b.requests[0]
  assert.equal(sent.model, 'writer')
  assert.ok(sent.messages[0].content.includes(staffProfile.system))
  assert.deepEqual(sent.tools.map((k) => k.function.name).sort(), [
    'cite_lines',
    'draft_markdown',
    'plan_team',
    'request_material',
  ])
  assert.equal(sent.tool_choice, 'required')
  assert.equal(JSON.parse(sent.messages[1].content).source[3][0], '1:4')
  assert.doesNotMatch(JSON.stringify(sent), /owner1|来自这一次|test-private-token|task1/)
  assert.doesNotMatch(JSON.stringify(b.req('sync', { ack: ['do1'] })), /先判断材料|林夏/)
})
test('M8 a local-only or removed model and disabled capabilities are stopped before a reservation', async (t) => {
  const b = connect(t, [])
  b.limit(8)
  for (const changes of [
    { profile: undefined },
    { name: 'other', profile: { ...staffProfile, model: 'other' } },
    { name: 'base' },
    { profile: { ...staffProfile, model: null } },
    { profile: { ...staffProfile, tools: ['shell'] } },
    { profile: { ...staffProfile, system: 'x'.repeat(1201) } },
    { kind: 'audit', profile: { ...staffProfile, tools: ['draft_markdown'] } },
    { kind: 'private', profile: { ...staffProfile, tools: ['cite_lines'] } },
  ])
    assert.throws(() => b.run(ticket(changes)))
  for (const k of ['private', 'reply', 'article', 'revision', 'audit', 'agent'])
    assert.throws(() => validateAccess({ ...staffProfile, tools: [] }, k, 'model'))
  assert.equal(b.req('sync').jobs.length, 0)
  assert.equal(b.requests.length, 0)
})
test('M8 no guessed fallback pricing for an alternate model under a money limit', async (t) => {
  const b = connect(t, [])
  b.limit(10, 1e6)
  const j = b.run(ticket({ name: 'reader', profile: { ...staffProfile, model: 'reader' } })).jobs[0]
  assert.equal(j.status, 'budget')
  assert.equal(j.reserveUSD, null)
  assert.equal(b.requests.length, 0)
})
test('M8 revoked tool, out-of-range citation, unknown steps and double actions fail closed and retain reported usage', async (t) => {
  for (const calls of [
    [response('build_brief', {})],
    [response('cite_lines', { lines: ['1:400'] })],
    [response('draft_markdown', { body: '稿件', path: 'other' })],
    [response('plan_team', { parts: ['actions', 'actions'] })],
    [response('plan_team', { parts: ['invented'] })],
    [response('read_source', { source: 's' })],
    [response('request_material', { reason: 'missing' }), response('draft_markdown', { body: '稿件' })],
  ]) {
    const b = connect(t, calls)
    b.limit(3)
    b.run()
    const j = await b.done()
    assert.equal(j.status, 'failed', JSON.stringify(calls))
    assert.ok(!j.result)
    assert.equal(j.estimate, 550)
    assert.equal(b.requests.length, 1)
  }
})
test('M8 model may submit a draft, propose a plan or ask for more data, never spawns jobs on its own', async (t) => {
  for (const [key, args] of [
    ['plan_team', { parts: ['risks', 'titles'] }],
    ['draft_markdown', { body: '# 一份草案\n\n见附件。' }],
    ['request_material', { reason: 'conflict' }],
  ]) {
    const b = connect(t, [response(key, args)])
    b.limit(3)
    b.run()
    const j = await b.done()
    assert.equal(j.status, key === 'request_material' ? 'needsInput' : 'done', j.message)
    assert.equal(j.result.output.decision.tool, key)
    assert.equal(b.req('sync').jobs.length, 1)
    if (key === 'draft_markdown') assert.match(j.result.output.body, /一份草案/)
    if (key === 'plan_team') assert.deepEqual(j.result.output.decision.parts, args.parts)
  }
})
test('M8 consent, history and employee settings survive save/restore without granting new permissions', async (ctx) => {
  // Autonomous processing needs a model (f44295b). Provide the page's model
  // binding for this case only; the employee may cite lines and nothing else.
  const page = new JSDOM(
    '<meta name="consors-gateway" data-token="fixture" data-model="writer" data-destination="https://model.invalid">',
  ).window
  const previous = globalThis.document
  globalThis.document = page.document
  ctx.after(() => {
    globalThis.document = previous
  })
  const c = makeCompany('星云公司', true)
  const owner = c.staff[2].id
  c.staff[2].agent = { model: 'writer', tools: ['cite_lines'], system: '只引用原文', autonomous: true }
  let data = { active: c.id, companies: [c] },
    job
  const store = {
    read: () => data,
    submit: (s, j) => {
      data = s
      job = j
    },
    save: (s) => {
      data = s
    },
    notify() {},
  }
  const q = new WorkQueue()
  const input = {
    owner,
    authorized: true,
    auto: true,
    prompt: '谁负责初稿？',
    source: ticket().source,
    engine: 'model',
  }
  assert.throws(() => q.start(store, { ...input, auto: false }), /未开启/)
  const id = q.start(store, { ...input, authorized: false })
  assert.ok(!job)
  q.start(store, input, id)
  assert.equal(job.profile.system, '只引用原文')
  const choose = async () => ({
    body: JSON.stringify({ name: 'cite_lines', arguments: { lines: ['1:4'] } }),
    usage: { input: 80, output: 15 },
  })
  const team = data.companies[0]
  const t = team.tasks[0]
  settle(team, job, Date.now(), await execute(job, new AbortController().signal, { generate: choose }))
  assert.equal(t.state, 'review')
  transition(team, t, 'accept', Date.now())
  team.staff[2].agent.tools = []
  const copy = restore(backup(team), [])
  assert.equal(copy.tasks[0].work.auto.decision.tool, 'cite_lines')
  assert.deepEqual(copy.staff[2].agent.tools, [])
  assert.equal(copy.staff[1].agent, undefined)
  for (const poison of [
    (x) => (x.staff[2].agent.tools = ['unknown']),
    (x) => (x.tasks[0].work.auto.tools = ['plan_team', 'request_material']),
    (x) => (x.staff[2].agent.endpoint = 'external'),
    (x) => (x.tasks[0].work.auto.decision.tool = 'plan_team'),
  ]) {
    const y = structuredClone(team)
    poison(y)
    assert.throws(() => restore(backup(y), []))
  }
})
