import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate as tick } from 'node:timers/promises'
import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { openHarness } from '../backend/dist/modules/employees/runtime.js'
import { executeTool, grantedTools } from '../backend/dist/modules/employees/application/tools.js'
import { openEmployeeRepository } from '../backend/dist/modules/employees/application/recovery.js'
import { startAdapters } from '../backend/dist/modules/tools/local-adapters.js'
import { handleTools } from '../backend/dist/modules/tools/registry.js'
import { load } from './load.mjs'

const scope = { client: '3'.repeat(48), company: 'store' }
const key = JSON.stringify([scope.client, scope.company])
const model = 'test'
const settings = { model, models: [model], endpoint: 'https://model.invalid/mock' }
const person = (id) => ({
  id,
  name: id,
  role: '编辑',
  profile: { system: '', model: '', tools: ['draft_markdown', 'build_brief'] },
})
const hash = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex')
const skill = {
  type: 'skill',
  id: 'skill-abc',
  name: '摘录',
  about: '提取交付物',
  body: '请保留出处。',
}
const grant = { kind: 'skill', id: 'skill:' + skill.id, item: skill, owners: ['a'] }
function submit(id, owner = 'a', grants = [grant]) {
  return {
    id,
    owner,
    goal: id,
    op: 'submit',
    approved: true,
    source: '仅 ' + id + ' 的原文',
    engine: 'model',
    limit: 5,
    grants,
    employees: [person(owner)],
    routes: [{ owner, alias: model, model, destination: 'https://model.invalid' }],
  }
}
const response = (text) =>
  Response.json({
    choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: text } }],
    usage: { prompt_tokens: 1, completion_tokens: 3 },
  })
function app(
  t,
  { transport = () => assert.fail('无外发'), beginTurn = () => () => {}, record = false } = {},
) {
  const writes = []
  const openStore = (path) => {
    const store = openEmployeeRepository(path)
    return {
      ...store,
      write(k, s) {
        store.write(k, s)
        writes.push(structuredClone(s))
      },
    }
  }
  const service = openHarness({
    path: ':memory:',
    settings,
    transport,
    duty: { beginTurn },
    env: {},
    ...(record ? { openStore } : {}),
  })
  t.after(() => service.close())
  const request = (command) => service.request({ ...scope, ...command })
  const read = () => request({ op: 'read' })
  async function until(condition) {
    for (let i = 0; i < 150; i++) {
      const board = await read()
      if (condition(board)) return board
      await tick()
    }
    assert.fail('等待状态超时')
  }
  return { request, read, until, writes }
}

test('员工分层 · 撤权与停止只提交一次，不会保存已撤权但还能启动的任务', async (t) => {
  const { writes, request } = app(t, { record: true })
  await request(submit('a1'))
  writes.length = 0
  const board = await request({ op: 'revoke', id: 'a1', grant: grant.id })
  assert.equal(board.tasks[0].phase, 'stopped')
  assert.deepEqual(
    writes.map((s) => [s.tasks[0].phase, s.tasks[0].grants.length]),
    [['stopped', 0]],
  )
})

test('员工分层 · 一次权限同步停止所有受影响的根单，字符串子串不能保留员工权限', async (t) => {
  const { writes, request } = app(t, { record: true })
  await request(submit('a1'))
  await request(submit('a2'))
  await request(submit('b1', 'b', []))
  writes.length = 0
  const board = await request({
    op: 'restrict',
    people: ['a', 'b'].map((id) => ({ id, hash: hash(person(id)) })),
    permits: [{ id: grant.id, owners: 'another', hash: hash(skill) }],
  })
  assert.deepEqual(
    board.tasks.map((j) => j.phase),
    ['stopped', 'stopped', 'queued'],
  )
  assert.equal(writes.length, 1)
})

test('员工分层 · 成功决策后结算写入异常不二次结算，核对回执与结束任务只写一次', async (t) => {
  let sent = 0,
    settlements = 0
  const { writes, request, until } = app(t, {
    record: true,
    transport: () => {
      sent++
      return response('结果')
    },
    beginTurn: () => () => {
      settlements++
      throw Error('内部账本失败')
    },
  })
  await request(submit('writer'))
  const {
    tasks: [task],
  } = await until((s) => s.tasks[0]?.phase === 'uncertain')
  assert.equal(settlements, 1)
  assert.equal(task.usage.unknown, 1)
  writes.length = 0
  await request({ op: 'resolve', id: task.id, call: task.pending.id, approved: true })
  assert.equal(writes.length, 1)
  assert.equal(writes[0].tasks[0].phase, 'stopped')
  await tick()
  assert.equal(sent, 1)
})

test('员工分层 · 上游异常不能伪装成本地未发送状态或把错误详情写入单据', async (t) => {
  let debits = 0
  const { request, until } = app(t, {
    beginTurn: () => () => {
      debits++
    },
    transport: async () => {
      throw Object.assign(Error('private-provider-detail'), { unsent: true })
    },
  })
  await request(submit('a1'))
  const board = await until((s) => !['queued', 'thinking'].includes(s.tasks[0].phase))
  assert.equal(board.tasks[0].phase, 'uncertain')
  assert.equal(debits, 1)
  assert.doesNotMatch(JSON.stringify(board), /private-provider-detail/)
})

test('员工分层 · 拒绝连接只保存固定提示，原单暂停且不会再次发送或结算', async (t) => {
  let debits = 0, sent = 0
  const { request, read, until } = app(t, {
    beginTurn: () => () => { debits++ },
    transport: async () => {
      sent++
      const cause = Object.assign(Error('private-proxy'), { code: 'ECONNREFUSED' })
      throw Object.assign(new TypeError('private-provider', { cause }), {
        unsent: true, usage: { input: 1, output: 1 }, connection: 'private-provider',
      })
    },
  })
  await request(submit('a1'))
  const { tasks: [task] } = await until((s) => s.tasks[0].phase === 'uncertain')
  assert.match(task.result, /代理.*拒绝连接.*核对/)
  assert.equal(task.history.at(-1).text, task.result)
  assert.equal(task.usage.unknown, 1)
  assert.doesNotMatch(JSON.stringify(await read()), /private-proxy|private-provider|ECONNREFUSED/)
  await tick()
  assert.equal(sent, 1)
  assert.equal(debits, 1)
})

test('员工分层 · 员工 A 的两个任务串行，员工 B 可先交付，逆序结果与技能作用域独立', async (t) => {
  const inflight = new Map(),
    receipts = []
  const { request, until } = app(t, {
    beginTurn: (req) => {
      receipts.push(req)
      return () => {}
    },
    transport: async (_, opts) => {
      const input = JSON.parse(opts.body)
      const view = JSON.parse(input.messages[1].content)
      const pending = Promise.withResolvers()
      inflight.set(view.goal, { pending, input })
      return pending.promise
    },
  })
  await request(submit('alpha'))
  await request(submit('beta', 'a', []))
  await request(submit('other', 'b', []))
  await until(() => inflight.size === 2)
  assert.deepEqual([...inflight.keys()], ['alpha', 'other'])
  inflight.get('other').pending.resolve(response('B 完成'))
  const partial = await until((s) => s.tasks[2].phase === 'done')
  assert.deepEqual(
    partial.tasks.map((t) => t.phase),
    ['thinking', 'queued', 'done'],
  )
  inflight.get('alpha').pending.resolve(response('A 完成 1'))
  await until(() => inflight.has('beta'))
  inflight.get('beta').pending.resolve(response('A 完成 2'))
  const board = await until((s) => s.tasks.every((j) => j.phase === 'done'))
  assert.deepEqual(
    board.tasks.map((t) => t.result),
    ['A 完成 1', 'A 完成 2', 'B 完成'],
  )
  assert.equal(board.sessions.length, 2)
  assert.equal(board.tasks[0].session, board.tasks[1].session)
  assert.equal(new Set(receipts.map((r) => r.call)).size, 3)
  for (const [id, { input }] of inflight) {
    assert.equal(
      input.tools.some((t) => t.function.name.startsWith('skill_')),
      id === 'alpha',
    )
    assert.doesNotMatch(JSON.stringify(input), /仅 .* 的原文|请保留出处|A 完成|B 完成/)
  }
})

test('员工分层 · 确认后读取 MCP 目录期间，原文、阶段或成员发生变化便停止后续调用', async (t) => {
  const { connectorItem } = await load('shared/domain/tools/skills.ts')
  const env = {}
  const server = await startAdapters({ env, port: 0 })
  t.after(() => server.close())
  const { connectors } = await handleTools({ action: 'catalog' }, undefined, fetch, env)
  const ref = connectors.find((c) => c.adapter === 'checklist')
  const { tools } = await handleTools(
    { action: 'list', id: ref.id, key: ref.key, confirm: true },
    undefined,
    fetch,
    env,
  )
  const item = connectorItem(ref, tools[0])
  await expectRevocationBeforeCall(env, item, fetch)
})

test('员工分层 · 进程内读取 MCP 目录后重新检查原文、阶段、员工和外部授权', async () => {
  const { connectorItem } = await load('shared/domain/tools/skills.ts')
  const env = {
    CONSORS_CONNECTORS: JSON.stringify([{
      type: 'mcp', id: 'review', label: '离线核对', url: 'https://example.invalid/review', tools: ['check'],
    }]),
  }
  const { connectors } = await handleTools({ action: 'catalog' }, undefined, undefined, env)
  const spec = {
    name: 'check', description: '核对本次材料',
    inputSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] },
  }
  const send = async (_, options) => {
    const { method, id } = JSON.parse(options.body)
    if (method === 'notifications/initialized') return new Response(null, { status: 202 })
    const result = method === 'initialize'
      ? { protocolVersion: '2025-06-18', capabilities: { tools: {} } }
      : { tools: [spec] }
    return Response.json({ jsonrpc: '2.0', id, result })
  }
  await expectRevocationBeforeCall(env, connectorItem(connectors[0], spec), send)
})

async function expectRevocationBeforeCall(env, item, send) {
  const grants = [{ kind: 'mcp', id: 'mcp:' + item.id, owners: ['a'], item }]
  const task = {
    id: 'job',
    root: 'job',
    owner: 'a',
    team: ['a'],
    engine: 'model',
    goal: '核实进度',
    source: '甲',
    phase: 'running',
  }
  const state = { company: 'store', employees: [person('a')], tasks: [task], grants }
  const call = {
    id: 'next',
    name: grantedTools(state, task).find((x) => x.kind === 'mcp').name,
    args: { text: '- [ ] 林夏周五交付' },
  }
  task.pending = { ...call, external: true }
  for (const change of [
    (s) => (s.tasks[0].source = '乙'),
    (s) => (s.tasks[0].phase = 'stopped'),
    (s) => (s.employees[0].role = '主管'),
    (s) => delete s.tasks[0].pending.external,
  ]) {
    const live = structuredClone(state),
      methods = []
    const transport = async (url, opts) => {
      const { method } = JSON.parse(opts.body)
      methods.push(method)
      const result = await send(url, opts)
      if (method === 'tools/list') change(live)
      return result
    }
    await assert.rejects(
      executeTool(state, task, call, { env, transport, current: () => live, approved: true }),
    )
    assert.deepEqual(methods, ['initialize', 'notifications/initialized', 'tools/list'])
  }
}

test('员工分层 · 外部调用中断且回执号缺失时保留可核对编号，恢复与人工确认都不会重复调用', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'consors-employee-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const path = join(dir, 'work.sqlite')
  const db = openEmployeeRepository(path)
  const order = {
    id: 'remote',
    root: 'remote',
    owner: 'a',
    team: ['a'],
    phase: 'running',
    engine: 'model',
    attempts: 1,
    updated: 0,
    pending: { external: true, name: 'mcp_tool', args: { text: '核实' } },
    usage: { input: 2, output: 3, unknown: 0 },
    history: [],
    grants: [],
  }
  try {
    db.write(key, {
      company: scope.company,
      sessions: [],
      tasks: [order],
      employees: [person('a')],
    })
  } finally {
    db.close()
  }
  const run = () =>
    openHarness({ path, settings, duty: {}, env: {}, transport: () => assert.fail('不得自动重试') })
  let app = run()
  t.after(() => app.close())
  const read = async () => (await app.request({ ...scope, op: 'read' })).tasks[0]
  const task = await read()
  assert.equal(task.phase, 'uncertain')
  assert.ok(task.pending.id)
  assert.equal(task.pending.name, 'mcp_tool')
  app.close()
  app = run()
  assert.deepEqual(await read(), task)
  const cmd = { ...scope, op: 'resolve', id: 'remote', approved: true }
  await assert.rejects(app.request(cmd))
  await app.request({ ...cmd, call: task.pending.id })
  assert.equal((await read()).phase, 'stopped')
})

test('员工分层 · 一名员工的工具被撤销时仅中断关联任务，迟到模型回执不能代替人工核账', async (t) => {
  const pending = new Map()
  const { request, until, writes } = app(t, {
    record: true,
    transport: (_, options) => {
      const goal = JSON.parse(JSON.parse(options.body).messages[1].content).goal
      const result = Promise.withResolvers()
      pending.set(goal, { signal: options.signal, result })
      return result.promise
    },
  })
  await request(submit('hold'))
  await request(submit('keep', 'b', []))
  await until(() => pending.size === 2)
  writes.length = 0
  const board = await request({ op: 'revoke', id: 'hold', grant: grant.id })
  assert.deepEqual(
    board.tasks.map((j) => j.phase),
    ['uncertain', 'thinking'],
  )
  assert.equal(writes.length, 1)
  assert.ok(pending.get('hold').signal.aborted)
  assert.ok(!pending.get('keep').signal.aborted)
  pending.get('hold').result.resolve(response('禁止写入的已撤权结果'))
  pending.get('keep').result.resolve(response('同事处理完毕'))
  const settled = await until((s) => s.tasks[1].phase === 'done')
  assert.equal(settled.tasks[0].phase, 'uncertain')
  assert.equal(settled.tasks[0].usage.unknown, 1)
  assert.doesNotMatch(JSON.stringify(settled), /禁止写入的已撤权结果/)
  assert.equal(settled.tasks[1].result, '同事处理完毕')
})

test('员工分层 · 撤权写入失败时暂停运行时并取消在途调用，重启后保留待核对状态', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'consors-employee-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const path = join(dir, 'isolated.sqlite')
  const pending = Promise.withResolvers()
  const logs = []
  t.mock.method(console, 'error', (message) => logs.push(message))
  let abort,
    failed = false
  const service = openHarness({
    path,
    settings,
    duty: { beginTurn: () => () => {} },
    env: {},
    transport: (_, opts) => {
      abort = opts.signal
      return pending.promise
    },
    openStore: (path) => {
      const store = openEmployeeRepository(path)
      return {
        ...store,
        write(k, state) {
          if (failed) throw Error('private-disk-error')
          store.write(k, state)
        },
      }
    },
  })
  t.after(() => service.close())
  await service.request({ ...scope, ...submit('interrupted') })
  for (let i = 0; i < 100 && !abort; i++) await tick()
  assert.ok(abort)
  failed = true
  await assert.rejects(
    service.request({ ...scope, op: 'revoke', id: 'interrupted', grant: grant.id }),
    /撤权|写入|保存/,
  )
  assert.equal(abort.aborted, true)
  assert.equal(logs.length, 1)
  assert.doesNotMatch(logs[0], /private-disk-error/)
  await assert.rejects(service.request({ ...scope, op: 'read' }), /暂不可用/)
  pending.resolve(response('绝不能当成交稿'))
  await tick()
  service.close()
  const restored = openEmployeeRepository(path)
  try {
    const state = restored.read(key)
    assert.equal(state.tasks[0].phase, 'uncertain')
    assert.equal(state.tasks[0].usage.unknown, 1)
    assert.doesNotMatch(JSON.stringify(state), /绝不能当成交稿/)
  } finally {
    restored.close()
  }
})
