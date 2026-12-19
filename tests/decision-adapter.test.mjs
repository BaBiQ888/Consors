import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fixture, settings, people, call } from './work-order-fixture.mjs'
import { toolDirectory } from '../backend/dist/modules/employees/application/tool-directory.js'

const order = {
  op: 'submit',
  id: 'example',
  engine: 'model',
  owner: 'lin',
  goal: '核对活动名单',
  source: '内部材料',
  limit: 6,
  employees: people.slice(0, 1),
  grants: [],
  approved: true,
  routes: [
    {
      owner: 'lin',
      alias: settings.model,
      model: settings.model,
      destination: new URL(settings.endpoint).origin,
    },
  ],
}
const alternative = {
  version: 1,
  encode: ({ model, system, input, tools }) => ({
    model,
    policy: system,
    question: JSON.parse(input),
    names: tools.map((t) => t.name),
  }),
  decode: ({ result, meter }) => ({ ...result, usage: { input: meter[0], output: meter[1] } }),
}
function setup(t, adapter, send) {
  const requests = []
  const f = fixture(
    t,
    async (url, opts) => {
      const body = JSON.parse(opts.body)
      requests.push({ url, body, signal: opts.signal })
      return send(body)
    },
    { modelAdapter: adapter },
  )
  f.ledger({ action: 'limit', target: '', calls: 8, usd: null })
  return { ...f, requests }
}
async function run(f, phase) {
  await f.request(order)
  const board = await f.read((tasks) => tasks[0]?.phase === phase)
  return board.tasks[0]
}

test('M71 替换 JSON 协议可逐轮读资料并交付，路由、工具和结算仍由平台控制', async (t) => {
  const inputs = []
  const f = setup(
    t,
    {
      ...alternative,
      encode(input) {
        inputs.push(input)
        return alternative.encode(input)
      },
    },
    (body) =>
      Response.json({
        result: body.question.history.length
          ? { kind: 'text', content: '核对完成' }
          : { kind: 'call', name: 'read_source', arguments: '{}' },
        meter: [7, 4],
      }),
  )
  const task = await run(f, 'done')
  assert.equal(task.result, '核对完成')
  assert.equal(f.ledger().totals.used, 2)
  assert.deepEqual(task.usage, { input: 14, output: 8, unknown: 0 })
  assert.equal(inputs.length, 2)
  assert.deepEqual(Object.keys(inputs[0]).sort(), ['input', 'model', 'system', 'tools'])
  assert.ok(!JSON.stringify(inputs[0]).includes(order.source))
  assert.ok(inputs[1].input.includes(order.source))
  assert.ok(!JSON.stringify(inputs).includes(task.session))
  assert.ok(f.requests.every((r) => r.url === settings.endpoint && r.signal instanceof AbortSignal))
})

test('M71 未知协议、改写模型或编码异常均在发送和登记预算前阻断', async (t) => {
  for (const adapter of [
    { ...alternative, version: 2 },
    { ...alternative, encode: () => ({ model: 'other' }) },
    {
      ...alternative,
      encode() {
        throw Error('private')
      },
    },
  ]) {
    const f = setup(t, adapter, () => assert.fail())
    const task = await run(f, 'help')
    assert.equal(f.requests.length, 0)
    assert.equal(f.ledger().totals.used, 0)
    assert.doesNotMatch(task.result, /private/)
  }
})
test('M71 适配器不能用目录副本扩权，也不能用解码异常伪造未发送或已结算', async (t) => {
  const f = setup(
    t,
    {
      ...alternative,
      encode(x) {
        x.tools.push({ name: 'not_granted' })
        return alternative.encode(x)
      },
    },
    () =>
      Response.json({
        result: { kind: 'call', name: 'not_granted', arguments: '{}' },
        meter: [4, 2],
      }),
  )
  const task = await run(f, 'help')
  assert.equal(f.requests.length, 1)
  assert.equal(task.usage.input, 4)
  const lost = setup(
    t,
    {
      ...alternative,
      decode() {
        throw Object.assign(Error('internal'), { unsent: true, usage: { input: 20, output: 20 } })
      },
    },
    () => Response.json({}),
  )
  const unknown = await run(lost, 'uncertain')
  assert.equal(lost.requests.length, 1)
  assert.deepEqual(unknown.usage, { input: 0, output: 0, unknown: 1 })
  assert.doesNotMatch(unknown.result, /internal/)
})
test('M69 重名目录拒绝执行，已撤销能力不能通过旧目录分派', () => {
  let allowed = true
  const provider = {
    list: () => (allowed ? [{ name: 'draft', kind: 'builtin' }] : []),
    execute: () => assert.fail(),
  }
  assert.throws(() => toolDirectory([provider, provider]).list(), /冲突/)
  const directory = toolDirectory([provider])
  const [call] = directory.list()
  allowed = false
  assert.throws(() => directory.execute({}, {}, call, {}), /不可用/)
})
test('M68 连续相同失败三次主动求助，有新观察时重置，不耗尽剩余预算', async (t) => {
  const bad = () => call('request_review', { to: 'no_peer', text: '复核' })
  const f = setup(t, undefined, bad)
  const task = await run(f, 'help')
  assert.equal(f.requests.length, 3)
  assert.match(task.result, /连续/)
  let count = 0
  const changed = setup(t, undefined, () => {
    count++
    if (count === 3) return call('list_employees')
    if (count === 6) return call('finish', { text: '已换方案' })
    return bad()
  })
  assert.equal((await run(changed, 'done')).result, '已换方案')
  assert.equal(changed.requests.length, 6)
})
