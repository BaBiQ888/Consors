import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { setImmediate as tick } from 'node:timers/promises'
import { createKernel } from '../backend/dist/modules/runtime/kernel.js'
import { handleTools } from '../backend/dist/modules/tools/registry.js'
import { grantedToolName } from '../backend/dist/modules/employees/application/tools.js'
import { openHarness } from '../backend/dist/modules/employees/runtime.js'
import { chatCompletions } from '../backend/dist/modules/employees/adapters/decision-model.js'
import { createSessions, spaceOf } from '../backend/dist/modules/employees/application/sessions.js'
import { openEmployeeRepository } from '../backend/dist/modules/employees/application/recovery.js'

const scope = { client: 'c'.repeat(48), company: 'office' }
const key = JSON.stringify([scope.client, scope.company])
const model = 'test'
const settings = { model, models: [model], endpoint: 'https://model.invalid/mock' }
const submit = (id, source = '直接交付') => ({
  op: 'submit',
  id,
  goal: '核对材料',
  source,
  owner: 'lin',
  approved: true,
  engine: 'model',
  limit: 8,
  grants: [],
  employees: ['lin', 'he'].map((id) => ({
    id,
    name: id,
    role: '编辑',
    profile: { system: '', model: '', tools: ['draft_markdown'] },
  })),
  routes: ['lin', 'he'].map((owner) => ({
    owner,
    alias: model,
    model,
    destination: 'https://model.invalid',
  })),
})
function reply(name, args = {}) {
  const call = { type: 'function', function: { name, arguments: JSON.stringify(args) } }
  return Response.json({
    choices: [{ finish_reason: 'tool_calls', message: { role: 'assistant', tool_calls: [call] } }],
    usage: { prompt_tokens: 5, completion_tokens: 3 },
  })
}
const finish = (text) => reply('finish', { text })

function fixture(t, { decide, encode, deny, env = {}, rpc, path = ':memory:' }) {
  const store = openEmployeeRepository(path)
  const sessions = createSessions(store.sessionStore)
  const runtime = createKernel(sessions)
  const turns = [], actions = [], receipts = [], debits = [], settlements = []
  const kernel = {
    turn(turn, work) {
      turns.push(turn)
      return runtime.turn(turn, work)
    },
    begin(action, observe, register) {
      actions.push(action)
      const ticket = runtime.begin(action, () => {
        const facts = observe()
        if (deny?.(action)) facts.authorized = false
        return facts
      }, register)
      return {
        value: ticket.value,
        accept(current) {
          const accepted = ticket.accept(current)
          receipts.push({ call: current.call, accepted })
          return accepted
        },
      }
    },
  }
  const service = openHarness({
    settings,
    sessions,
    store,
    env,
    kernel,
    duty: {
      beginTurn(input) {
        debits.push(input)
        return (usage, ok) => settlements.push({ call: input.call, usage, ok })
      },
    },
    modelAdapter: {
      ...chatCompletions,
      encode(input) {
        encode?.(store)
        return chatCompletions.encode(input)
      },
    },
    transport(_url, { body, signal }) {
      const request = JSON.parse(body)
      if (request.jsonrpc) return rpc(request)
      return decide(JSON.parse(request.messages[1].content), signal, request.tools)
    },
  })
  function close() {
    service.close()
    sessions.close()
    store.close()
  }
  t.after(close)
  const request = (command) => service.request({ ...scope, ...command })
  async function wait(id, phase) {
    for (let i = 0; i < 150; i++) {
      const task = store.read(key)?.tasks.find((entry) => entry.id === id)
      if (task?.phase === phase) return task
      await tick()
    }
    assert.fail('工作单未到达 ' + phase)
  }
  return { store, request, wait, close, turns, actions, receipts, debits, settlements }
}

test('M80 自主单按观察选择协作或交付，等待同事时同一员工在原会话处理另一单', async (t) => {
  const peer = Promise.withResolvers()
  const app = fixture(t, {
    decide({ employee, history }) {
      if (employee === 'he') return peer.promise
      if (!history.length) return reply('read_source')
      if (history.at(-1).type === 'reply') return finish('汇总同事的核对结果')
      if (history.at(-1).text.includes('需要复核'))
        return reply('request_review', { to: 'he', text: '请独立核对材料' })
      return finish('根据原文直接交付')
    },
  })
  await app.request(submit('with_peer', '需要复核'))
  const parent = await app.wait('with_peer', 'waiting')
  const child = app.store.read(key).tasks.find((task) => task.parent === parent.id)
  await app.wait(child.id, 'thinking')
  await app.request(submit('independent'))
  const next = await app.wait('independent', 'done')
  assert.equal(next.session, parent.session)
  assert.equal(next.result, '根据原文直接交付')
  assert.equal(app.store.read(key).tasks.find((task) => task.id === parent.id).phase, 'waiting')
  peer.resolve(finish('已复核'))
  const result = await app.wait(parent.id, 'done')
  assert.equal(result.result, '汇总同事的核对结果')
  const { sessions } = app.store.read(key)
  assert.equal(sessions.length, 2)
  assert.equal(sessions.find((s) => s.owner === 'lin').turns, 5)
  assert.equal(app.turns.length, 6)
  assert.equal(app.actions.filter((a) => a.kind === 'tool').length, 3)
  const models = app.actions.filter((a) => a.kind === 'model')
  assert.deepEqual(models.map((a) => a.call), app.debits.map((d) => d.call))
  assert.equal(app.settlements.length, 6)
  assert.equal(app.receipts.length, app.actions.length)
  assert.ok(app.receipts.every((r) => r.accepted))
  for (const action of app.actions) {
    assert.deepEqual(Object.keys(action).sort(), ['call', 'id', 'kind', 'owner', 'revision', 'source', 'space'])
    assert.equal(action.source, 'harness')
    assert.equal(action.space, spaceOf(key))
    assert.match(action.revision, /^[a-f0-9]{64}$/)
  }
})

test('M80 准备请求时同号待执行参数被篡改，在预算登记和发送前拒绝', async (t) => {
  let sends = 0
  const app = fixture(t, {
    encode(store) {
      const state = store.read(key)
      state.tasks[0].pending.args = { replaced: true }
      store.write(key, state)
    },
    decide() {
      sends++
      return finish('不应出现')
    },
  })
  await app.request(submit('edited'))
  const result = await app.wait('edited', 'help')
  assert.equal(sends, 0)
  assert.equal(app.debits.length, 0)
  assert.deepEqual(result.usage, { input: 0, output: 0, unknown: 0 })
  assert.equal(app.receipts[0].accepted, false)
})

test('M80 已发送的模型回执失效时仅核账，不发布正文或工具请求', async (t) => {
  const late = Promise.withResolvers()
  const app = fixture(t, { decide: () => late.promise })
  await app.request(submit('expired'))
  const { pending } = await app.wait('expired', 'thinking')
  const state = app.store.read(key)
  state.tasks[0].pending.name = 'changed'
  app.store.write(key, state)
  late.resolve(reply('request_review', { to: 'he', text: '过时的协作正文' }))
  const result = await app.wait('expired', 'help')
  assert.deepEqual(result.receipts, [pending.id])
  assert.deepEqual(result.usage, { input: 5, output: 3, unknown: 0 })
  assert.deepEqual(app.receipts, [{ call: pending.id, accepted: false }])
  assert.equal(app.debits.length, 1)
  assert.equal(app.settlements.length, 1)
  assert.equal(app.actions.length, 1)
  assert.equal(app.store.read(key).tasks.length, 1)
  assert.doesNotMatch(JSON.stringify(result), /过时的协作正文/)
})

test('M80 工具被内核拒绝时不读取正文，失败限于当前工作单', async (t) => {
  const app = fixture(t, {
    decide: () => reply('read_source'),
    deny: (action) => action.kind === 'tool',
  })
  await app.request(submit('denied', '未授权的原文'))
  const blocked = await app.wait('denied', 'help')
  assert.deepEqual(app.actions.map((a) => a.kind), ['model', 'tool'])
  assert.equal(blocked.pending, undefined)
  assert.doesNotMatch(JSON.stringify(blocked.history), /未授权的原文/)
  assert.equal(app.debits.length, 1)
  assert.equal(app.settlements.length, 1)
  assert.equal((await app.request({ op: 'read' })).tasks[0].phase, 'help')
})

test('M80 重启保留模型和丢失外部标记的 MCP 待核账回执，不自动重发', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'consors-harness-'))
  const path = join(dir, 'store.sqlite')
  const late = Promise.withResolvers()
  const app = fixture(t, { path, decide: () => late.promise })
  await app.request(submit('paid'))
  const original = await app.wait('paid', 'thinking')
  const state = app.store.read(key)
  const remote = structuredClone(original)
  remote.id = remote.root = 'external'
  remote.phase = 'running'
  remote.pending = { id: 'confirmed', name: 'mcp_review', args: {} }
  remote.history.push({ type: 'approval', name: 'mcp_review', call: 'confirmed', at: remote.updated })
  state.tasks.push(remote)
  app.store.write(key, state)
  app.close()
  late.resolve(finish('旧稿'))
  const resumed = fixture(t, { path, decide: () => finish('不应重发') })
  try {
    await tick()
    const { tasks } = resumed.store.read(key)
    assert.deepEqual(tasks.map((task) => task.phase), ['uncertain', 'uncertain'])
    assert.deepEqual(tasks.map((task) => task.pending.id), [original.pending.id, 'confirmed'])
    assert.deepEqual(tasks.map((task) => task.usage.unknown), [1, 0])
    assert.equal(resumed.actions.length, 0)
  } finally {
    resumed.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('M80 撤权先封存模型挂账并取消传输，迟到回复不能重唤醒或再派单', async (t) => {
  const late = Promise.withResolvers()
  let active
  const app = fixture(t, {
    decide(_input, signal) {
      active = signal
      return late.promise
    },
  })
  const order = submit('withdraw')
  const item = { type: 'skill', id: 'skill-review', name: '复核', about: '核实依据', body: '先查来源。' }
  const grant = { id: 'skill:' + item.id, kind: 'skill', owners: [order.owner], item }
  await app.request({ ...order, grants: [grant] })
  const { pending } = await app.wait(order.id, 'thinking')
  await app.request({ op: 'revoke', id: order.id, grant: grant.id })
  const stopped = await app.wait(order.id, 'uncertain')
  assert.ok(active.aborted)
  assert.deepEqual(stopped.grants, [])
  assert.deepEqual(stopped.receipts, [pending.id])
  assert.equal(stopped.usage.unknown, 1)
  late.resolve(reply('request_review', { to: 'he', text: '已撤回的任务' }))
  await tick()
  assert.deepEqual(app.store.read(key).tasks, [stopped])
  assert.equal(app.debits.length, 1)
  assert.equal(app.settlements.length, 1)
  assert.equal(app.receipts.length, 0)
})

test('M80 MCP 发现期间释放决策位置，原尝试版本改变后不发送 tools/call', async (t) => {
  const connector = {
    id: 'review',
    label: '审核',
    type: 'mcp',
    url: 'https://review.invalid/mcp',
    tools: ['review'],
  }
  const env = { CONSORS_CONNECTORS: JSON.stringify([connector]) }
  const { connectors } = await handleTools({ action: 'catalog' }, undefined, undefined, env)
  const ref = connectors.find((row) => row.id === connector.id)
  const inputSchema = { type: 'object', properties: {}, additionalProperties: false }
  const item = {
    type: 'mcp',
    id: ref.id + '/review/' + ref.key,
    connector: ref.id,
    key: ref.key,
    tool: 'review',
    name: '审核',
    about: '外部核对',
    schema: JSON.stringify(inputSchema, null, 2),
  }
  const grant = { kind: 'mcp', id: 'mcp:' + item.id, item, owners: ['lin'] }
  const name = grantedToolName(grant)
  const directory = Promise.withResolvers()
  const methods = []
  const app = fixture(t, {
    env,
    decide(_input, _signal, tools) {
      return tools.some((tool) => tool.function.name === name) ? reply(name) : finish('另一单完成')
    },
    async rpc({ id, method }) {
      methods.push(method)
      if (method === 'notifications/initialized') return new Response(null, { status: 202 })
      if (method === 'tools/list') await directory.promise
      const result = method === 'initialize'
        ? { protocolVersion: '2025-06-18', capabilities: { tools: {} } }
        : { tools: [{ name: 'review', inputSchema }] }
      return Response.json({ jsonrpc: '2.0', id, result })
    },
  })
  const order = submit('remote')
  await app.request({ ...order, grants: [grant] })
  const original = await app.wait(order.id, 'approval')
  assert.deepEqual(methods, [])
  const confirm = { op: 'confirm', id: order.id, call: original.pending.id, allow: true }
  await app.request(confirm)
  await assert.rejects(app.request(confirm), /过期/)
  await app.request(submit('other'))
  const next = await app.wait('other', 'done')
  assert.equal(next.session, original.session)
  const state = app.store.read(key)
  assert.equal(state.tasks[0].phase, 'running')
  state.tasks[0].attempts++
  app.store.write(key, state)
  directory.resolve()
  const held = await app.wait(order.id, 'uncertain')
  assert.equal(held.pending.id, original.pending.id)
  assert.deepEqual(methods, ['initialize', 'notifications/initialized', 'tools/list'])
  assert.deepEqual(app.receipts.at(-1), { call: original.pending.id, accepted: false })
  assert.equal(app.debits.length, 2)
})
