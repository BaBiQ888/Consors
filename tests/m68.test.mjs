import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate as tick } from 'node:timers/promises'
import { createEmployeeScheduler } from '../backend/dist/modules/employees/application/scheduler.js'
import { grantedTools, executeTool, validateToolArguments } from '../backend/dist/modules/employees/application/tools.js'
import { sendMessage, deliverReply, messageTools } from '../backend/dist/modules/employees/application/messages.js'
import { decideTurn } from '../backend/dist/modules/employees/application/planner.js'
import { recordTurnUsage, openEmployeeRepository } from '../backend/dist/modules/employees/application/recovery.js'

const key = JSON.stringify(['device', 'studio'])
const other = JSON.stringify(['other-device', 'studio'])
const read = { action: 'tool', name: 'read_source', args: {} }
const finish = (text) => ({ action: 'finish', text })
const owner = (id) => ({
  id,
  name: '员工' + id,
  role: '核对员',
  profile: { model: '', system: '', tools: ['draft_markdown', 'build_brief'] },
})
const task = (id, extras = {}) => ({
  id,
  root: id,
  owner: 'editor',
  team: ['editor', 'lead'],
  goal: '摘录并请同事核对',
  source: '资料属于 ' + id,
  phase: 'queued',
  created: 1,
  updated: 1,
  history: [],
  engine: 'local',
  limit: 12,
  result: '',
  attempts: 0,
  usage: { input: 0, output: 0, unknown: 0 },
  ...extras,
})
const state = (...tasks) => ({
  company: 'studio',
  employees: [owner('editor'), owner('lead')],
  grants: [],
  tasks,
  sessions: [],
})
const get = (s, id) => s.tasks.find((t) => t.id === id)
const done = (s) => s.tasks.every((t) => t.phase === 'done')
const used = { input: 7, output: 11 }
function setup(t, initial, options = {}) {
  const store = openEmployeeRepository(':memory:')
  store.write(key, initial)
  const errors = []
  const scheduler = createEmployeeScheduler({
    store,
    decide: decideTurn,
    tools: (s, j) => [...grantedTools(s, j), ...messageTools()],
    execute: executeTool,
    interact: sendMessage,
    reply: deliverReply,
    charge: recordTurnUsage,
    validate: validateToolArguments,
    onError: (e) => errors.push(e),
    ...options,
  })
  t.after(() => {
    scheduler.close()
    store.close()
    if (errors.length) throw errors[0]
  })
  async function until(check, k = key) {
    const end = Date.now() + 5000
    do {
      if (errors.length) throw errors[0]
      const s = store.read(k)
      if (check(s)) return s
      await tick()
    } while (Date.now() < end)
    assert.fail(
      '未到达预期任务状态 ' +
        JSON.stringify(store.read(k)?.tasks.map((t) => [t.id, t.phase, t.attempts, t.result])),
    )
  }
  return { store, until, ...scheduler }
}

test('M68 · 同人单一会话串行决策，双工具可重叠，另一同事能并行做决定，逆序回执不串单', async (t) => {
  const turn = Promise.withResolvers()
  const tools = new Map()
  const external = []
  const capture = []
  const running = new Set()
  let overlap = false
  const { store, kick, until } = setup(
    t,
    state(task('private1'), task('private2'), task('private3', { owner: 'lead' })),
    {
      decide: async (input) => {
        const { employee, task: j } = input
        capture.push([j.id, JSON.stringify(input)])
        if (running.has(employee.id)) overlap = true
        running.add(employee.id)
        await turn.promise
        running.delete(employee.id)
        return j.history.length ? finish(j.history.at(-1).text) : read
      },
      execute: async (s, j, call) => {
        const signal = Promise.withResolvers()
        tools.set(j.id, signal)
        external.push([call.id, get(store.read(key), j.id).pending.id])
        await signal.promise
        return executeTool(s, j, call)
      },
    },
  )
  for (let i = 0; i < 30; i++) kick(key)
  assert.equal(store.read(key).sessions.length, 0)
  await until(() => running.size === 2)
  assert.equal(capture.length, 2)
  turn.resolve()
  const waiting = await until(() => tools.size === 3)
  assert.equal(waiting.sessions.length, 2)
  assert.deepEqual(
    new Set(waiting.tasks.slice(0, 2).map((t) => t.session)),
    new Set([waiting.sessions.find((s) => s.owner === 'editor').id]),
  )
  assert.equal(new Set(external.flat()).size, 3)
  for (const [sent, saved] of external) assert.equal(sent, saved)
  tools.get('private2').resolve()
  const partial = await until((s) => get(s, 'private2').phase === 'done')
  assert.equal(get(partial, 'private1').phase, 'running')
  tools.get('private3').resolve()
  tools.get('private1').resolve()
  const s = await until(done)
  assert.equal(overlap, false)
  assert.equal(s.sessions.find((s) => s.owner === 'editor').turns, 4)
  for (const j of s.tasks) {
    assert.equal(j.result, '〔第 1 行〕' + j.source)
    for (const [id, data] of capture) if (id !== j.id) assert.ok(!data.includes(j.source))
  }
  const extra = task('private4')
  s.tasks.push(extra)
  store.write(key, s)
  kick(key)
  await until(() => tools.has(extra.id))
  tools.get(extra.id).resolve()
  const again = await until(done)
  assert.equal(get(again, extra.id).session, s.tasks[0].session)
  assert.equal(again.sessions.length, 2)
})

test('M68 · 公司、员工和任务同号时不同本机身份各自运行，迟到回执不覆盖重建的任务', async (t) => {
  const pending = Promise.withResolvers()
  const { store, kick, until } = setup(t, state(task('same')), {
    decide: async ({ task: j, key: k }) =>
      k === key && j.source === '资料属于 same' ? pending.promise : finish(j.source),
  })
  store.write(other, state(task('same', { source: '隔离资料' })))
  kick(key)
  kick(other)
  const a = await until((s) => s.tasks[0].phase === 'thinking')
  const b = await until(done, other)
  assert.notEqual(a.sessions[0].id, b.sessions[0].id)
  assert.equal(b.tasks[0].result, '隔离资料')
  store.remove(key)
  store.write(key, state(task('same', { source: '新建任务' })))
  kick(key)
  pending.resolve(finish('旧结果'))
  const c = await until(done)
  assert.equal(c.tasks[0].result, '新建任务')
  assert.equal(c.tasks[0].attempts, 1)
  assert.doesNotMatch(JSON.stringify(c), /旧结果|隔离资料/)
})

test('M68 · 协作复核经过真实目录、收件和唤醒，共用根任务决策上限', async (t) => {
  const { store, kick, until } = setup(t, state(task('root')))
  kick(key)
  const s = await until(done)
  assert.equal(s.tasks.length, 2)
  assert.equal(s.sessions.length, 2)
  assert.deepEqual(
    s.tasks.map((t) => t.attempts),
    [4, 2],
  )
  assert.equal(s.tasks[0].history.filter((e) => e.type === 'reply').length, 1)
  assert.match(s.tasks[0].result, /同事回复/)
  const quota = task('capped', { limit: 4 })
  s.tasks.push(quota)
  store.write(key, s)
  kick(key)
  const limit = await until((s) => get(s, quota.id).phase === 'help')
  assert.equal(
    limit.tasks.filter((t) => t.root === quota.id).reduce((n, t) => n + t.attempts, 0),
    4,
  )
  assert.equal(limit.sessions.length, 2)
})

test('M68 · 模型选择不可用工具后重新决策，本地调用错误只交回安全观察，按每轮回执计量', async (t) => {
  const seen = []
  const { kick, until } = setup(t, state(task('model', { engine: 'model' })), {
    decide: async ({ task: j }) => {
      seen.push(j.pending.id)
      const result = [{ ...read, name: 'nonexistent' }, read, read, finish('重试成功')][
        j.attempts - 1
      ]
      return { ...result, usage: used }
    },
    execute: async (s, j, c) => {
      if (j.attempts === 2) throw Error('敏感服务端路径及凭据')
      return executeTool(s, j, c)
    },
  })
  kick(key)
  const [j] = (await until(done)).tasks
  assert.deepEqual(
    j.history.map((e) => e.type),
    ['error', 'error', 'tool', 'finish'],
  )
  assert.doesNotMatch(JSON.stringify(j), /敏感服务端路径及凭据/)
  assert.deepEqual(j.usage, { input: 28, output: 44, unknown: 0 })
  assert.deepEqual(j.receipts, seen)
  assert.equal(recordTurnUsage(j, seen[0], used), false)
})

test('M68 · 未发送、已收到无效回复与计费不明分别处理，停服前保留待核账记录', async (t) => {
  const { store, kick, until } = setup(
    t,
    state(...['blocked', 'malformed', 'uncertain'].map((id) => task(id, { engine: 'model' }))),
    {
      decide: async ({ task: j }) => {
        if (j.id === 'blocked') throw Object.assign(Error('额度不足'), { unsent: true })
        if (j.id === 'malformed') throw Object.assign(Error('机密信息'), { usage: used })
        throw Error('上游异常详情')
      },
    },
  )
  kick(key)
  const s = await until((s) => get(s, 'uncertain').phase === 'uncertain')
  assert.equal(get(s, 'blocked').phase, 'help')
  assert.equal(get(s, 'blocked').result, '额度不足')
  assert.deepEqual(get(s, 'blocked').usage, { input: 0, output: 0, unknown: 0 })
  assert.equal(get(s, 'malformed').phase, 'help')
  assert.deepEqual(get(s, 'malformed').usage, { ...used, unknown: 0 })
  const j = get(s, 'uncertain')
  assert.deepEqual(j.receipts, [j.pending.id])
  assert.equal(j.usage.unknown, 1)
  assert.doesNotMatch(JSON.stringify(s), /机密信息|上游异常详情/)
  kick(key)
  await tick()
  assert.deepEqual(store.read(key), s)
})

test('M68 · 停止付费请求会打断当前回合且不自动重发，迟到的结果不会入库', async (t) => {
  const gate = Promise.withResolvers()
  let signal
  const { store, kick, until, stop } = setup(t, state(task('paid', { engine: 'model' })), {
    decide: async (input) => {
      signal = input.signal
      return gate.promise
    },
  })
  kick(key)
  await until((s) => s.tasks[0].phase === 'thinking')
  stop(key, 'paid')
  assert.ok(signal.aborted)
  stop(key, 'paid')
  gate.resolve({ ...finish('迟到'), usage: used })
  await tick()
  const [j] = store.read(key).tasks
  assert.equal(j.phase, 'uncertain')
  assert.equal(j.usage.unknown, 1)
  assert.equal(j.receipts.length, 1)
  assert.doesNotMatch(JSON.stringify(j), /迟到/)
})

test('M68 · 关停调度器中断本机工具并保留恢复点，无迟到写入', async (t) => {
  const pending = Promise.withResolvers()
  let signal
  const { store, kick, until, close } = setup(t, state(task('paused')), {
    decide: async () => read,
    execute: async (_s, _j, _c, o) => {
      signal = o.signal
      return pending.promise
    },
  })
  kick(key)
  const before = await until((s) => s.tasks[0].phase === 'running')
  close()
  assert.ok(signal.aborted)
  pending.resolve('不应写入')
  kick(key)
  await tick()
  assert.deepEqual(store.read(key), before)
})

test('M68 · 员工撤权后拒绝写入当前工具返回的受限正文，也不再继续决策', async (t) => {
  const gate = Promise.withResolvers()
  const { store, kick, until } = setup(t, state(task('revoke')), {
    decide: async () => read,
    execute: async () => gate.promise,
  })
  kick(key)
  const active = await until((s) => s.tasks[0].phase === 'running')
  active.employees[0].profile.tools = []
  store.write(key, active)
  gate.resolve('撤权后到达的机密')
  const s = await until((s) => s.tasks[0].phase === 'help')
  assert.doesNotMatch(JSON.stringify(s), /撤权后到达的机密/)
  assert.equal(s.sessions[0].turns, 1)
})

const sampleMcp = {
  name: 'checklist',
  description: '受控测试',
  kind: 'mcp',
  parameters: {
    type: 'object',
    properties: { value: { type: 'string' } },
    required: ['value'],
    additionalProperties: false,
  },
}
function mcp(t, execute) {
  return setup(t, state(task('mcp')), {
    tools: () => [sampleMcp],
    decide: async ({ task: j }) =>
      j.attempts === 1
        ? { action: 'tool', name: sampleMcp.name, args: { value: '限定参数' } }
        : finish('已处理'),
    execute,
  })
}
test('M68 · MCP 审批绑定执行参数和调用编号，拒绝篡改与重复确认', async (t) => {
  const calls = []
  const { store, kick, until, confirm } = mcp(t, async (_s, j, call, options) => {
    calls.push({ call, approved: options.approved, stored: store.read(key).tasks[0].pending })
    return '清单核验完成'
  })
  kick(key)
  const pending = await until((s) => s.tasks[0].phase === 'approval')
  const id = pending.tasks[0].pending.id
  assert.equal(calls.length, 0)
  assert.throws(() => confirm(key, 'mcp', 'stale', true))
  const altered = structuredClone(pending)
  altered.tasks[0].pending.args.value = '偷换参数'
  store.write(key, altered)
  assert.throws(() => confirm(key, 'mcp', id, true))
  store.write(key, pending)
  assert.equal(calls.length, 0)
  confirm(key, 'mcp', id, true)
  assert.throws(() => confirm(key, 'mcp', id, true))
  const s = await until(done)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].approved, true)
  assert.deepEqual(calls[0].stored, { ...calls[0].call, external: true })
  assert.ok(s.tasks[0].history.some((h) => h.type === 'tool' && h.text === '清单核验完成'))
})

test('M68 · MCP 明确拒绝不会联网，批准后失联不会二次发出', async (t) => {
  let count = 0
  const denied = mcp(t, async () => {
    count++
  })
  denied.kick(key)
  const a = await denied.until((s) => s.tasks[0].phase === 'approval')
  denied.confirm(key, 'mcp', a.tasks[0].pending.id, false)
  assert.equal(denied.store.read(key).tasks[0].phase, 'help')
  assert.equal(count, 0)
  const unknown = mcp(t, async () => {
    count++
    throw Error('中断')
  })
  unknown.kick(key)
  const b = await unknown.until((s) => s.tasks[0].phase === 'approval')
  unknown.confirm(key, 'mcp', b.tasks[0].pending.id, true)
  await unknown.until((s) => s.tasks[0].phase === 'uncertain')
  unknown.kick(key)
  await tick()
  assert.equal(count, 1)
})

test('M68 · 模型决策保留工作单和当前收据，剔除后台字段，发送内容只含获准观察结果', async (t) => {
  const order = task('specific_order_68', {
    engine: 'model',
    grants: [{ id: 'grant-secret' }],
    pins: ['routing-secrets'],
    fingerprint: 'fingerprint-secret',
    receipts: ['receipt-old'],
  })
  const requests = [],
    decisions = []
  const { kick, until } = setup(t, state(order), {
    decide: (input) => {
      decisions.push(input)
      return decideTurn({
        ...input,
        settings: {
          model: 'tester',
          models: ['tester'],
          extraRates: {},
          endpoint: 'http://127.0.0.1:11434/v1/chat/completions',
        },
        transport: async (_url, { body }) => {
          requests.push(body)
          const call = { type: 'function', function: { name: 'read_source', arguments: '{}' } }
          const choice =
            requests.length === 1
              ? { finish_reason: 'tool_calls', message: { role: 'assistant', tool_calls: [call] } }
              : { finish_reason: 'stop', message: { role: 'assistant', content: '处理完毕' } }
          return Response.json({
            choices: [choice],
            usage: { prompt_tokens: 7, completion_tokens: 11 },
          })
        },
      })
    },
  })
  kick(key)
  const [j] = (await until(done)).tasks
  assert.equal(j.result, '处理完毕')
  assert.equal(requests.length, 2)
  assert.equal(decisions.length, 2)
  for (const [i, decision] of decisions.entries()) {
    assert.equal(decision.key, key)
    assert.equal(decision.task.root, order.id)
    assert.equal(decision.task.pending.id, j.receipts[i + 1])
    assert.equal(decision.task.session, j.session)
    for (const field of ['grants', 'pins', 'fingerprint', 'receipts'])
      assert.ok(!Object.hasOwn(decision.task, field))
    assert.ok(!requests[i].includes(decision.task.pending.id))
    assert.ok(!requests[i].includes(j.session))
    assert.doesNotMatch(requests[i], /grant-secret|routing-secrets|fingerprint-secret|receipt-old/)
  }
  assert.ok(!requests[0].includes(order.source))
  assert.ok(requests[1].includes(order.source))
  assert.deepEqual(j.usage, { input: 14, output: 22, unknown: 0 })
})
