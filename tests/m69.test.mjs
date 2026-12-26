import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { setTimeout as delay } from 'node:timers/promises'
import { load } from './load.mjs'
import { openHarness } from '../backend/dist/modules/employees/runtime.js'
import { startAdapters } from '../backend/dist/modules/tools/local-adapters.js'
import { handleTools } from '../backend/dist/modules/tools/registry.js'
import {
  executeTool,
  previewTool,
  validateToolArguments,
  validateGrants,
  grantedToolName,
  grantedTools,
} from '../backend/dist/modules/employees/application/tools.js'

const { parseSkill, connectorItem, localCatalog } = await load('shared/domain/tools/skills.ts')
const plugin = JSON.parse(
  await readFile(new URL('../shared/plugins/m55-aftercare.json', import.meta.url), 'utf8'),
)
const skill = parseSkill(
  '---\nname: 条款核查\ndescription: 核对售后天数\n---\n只对比原文中的期限，不允许外发。',
)
const grant = (item, kind = item.type) => ({ kind, id: kind + ':' + item.id, item, owners: ['a'] })
const make = () => {
  const employees = ['a', 'b'].map((id) => ({
    id,
    profile: { model: '', tools: ['build_brief', 'draft_markdown'] },
  }))
  const task = {
    id: 'order',
    owner: 'a',
    team: ['a', 'b'],
    engine: 'model',
    source: '产品为耳机。\n\n退款应在 3 天内原路退回。',
  }
  const state = {
    company: 'store',
    employees,
    tasks: [task, { ...task, id: 'other', source: '另一项目的专属资料' }],
    grants: [],
  }
  return { state, task }
}
const call = (name, args = {}) => ({ id: 'call1', name, args })
async function open(t) {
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
  const { state, task } = make()
  const mcp = grant(connectorItem(ref, tools[0]))
  state.grants.push(mcp)
  validateGrants(state.grants, state.employees)
  const offer = grantedTools(state, task).find((v) => v.kind === 'mcp')
  const request = call(offer.name, { text: '- [x] 核对标题\n- [ ] 林夏负责周五提交终稿' })
  return { state, task, mcp, request, env, origin: server.origin }
}

test('M69 · 内置工具只读本任务材料、保留空行编号，拒绝替换数据源和越权员工', async () => {
  const { state, task } = make()
  assert.deepEqual(
    grantedTools(state, task).map((x) => x.name),
    ['read_source', 'find', 'sum_lines'],
  )
  const run = (name, args) => executeTool(state, task, call(name, args))
  assert.equal(
    await run('read_source'),
    '〔第 1 行〕产品为耳机。\n〔第 2 行〕\n〔第 3 行〕退款应在 3 天内原路退回。',
  )
  assert.equal(await run('find', { query: '退款' }), '〔第 3 行〕退款应在 3 天内原路退回。')
  assert.match(await run('find', { query: '专属资料' }), /没有匹配/)
  const counted = { ...task, source: '上午主展厅余位 24 席\n下午创意工坊余位 8 席\n合计 40 席\n价格 3.5 元' }
  const sum = (lines) => executeTool(state, counted, call('sum_lines', { lines }))
  assert.equal(await sum([1, 2]), '第 1、2 行合计 32 席。')
  await assert.rejects(sum([1, 3]), /不能重复累计合计行/)
  await assert.rejects(sum([1, 4]), /同单位/)
  await assert.rejects(sum([1, 1]), /不重复/)
  await assert.rejects(sum([1, 9]), /存在的行号/)
  await assert.rejects(run('read_source', { id: 'other' }), /未知字段/)
  await assert.rejects(run('find', { query: '  ' }), /文字/)
  await assert.rejects(run('find', { query: 42 }), /类型/)
  await assert.rejects(run('send_message', {}), /授权/)
  task.team = ['b']
  await assert.rejects(run('read_source'), /名单/)
  task.team = ['a']
  state.employees[0].profile.model = null
  await assert.rejects(run('read_source'), /权限/)
  task.engine = 'local'
  await assert.rejects(
    executeTool(state, task, call('read_source'), { signal: AbortSignal.abort() }),
    { name: 'AbortError' },
  )
})

test('M69 · 内置文字技能只处理本单目标或资料，拒绝跨单、伪造和撤权后的调用', async () => {
  const { state, task } = make()
  const local = (id) => grant(localCatalog.find((item) => item.id === id))
  const actions = local('actions')
  const mask = local('mask')
  const table = local('table')
  state.grants = [actions, mask, table]
  const check = (grants) => validateGrants(grants, state.employees)
  check(state.grants)
  assert.throws(() => check([local('html')]), /内置工具/)
  assert.throws(() => check([grant({ ...actions.item, about: '其他说明' })]), /内置工具/)
  assert.throws(() => check([grant({ ...actions.item, body: '改写' })]), /内置工具/)
  const name = grantedToolName(actions)
  const tool = grantedTools(state, task).find((item) => item.name === name)
  assert.equal(tool.kind, 'builtin')
  assert.match(tool.description, /会议行动清单/)
  assert.equal(grantedTools(state, { ...task, owner: 'b' }).length, 3)
  const text = '周四由阿言提交签到清单，周五林夏确认场地。'
  task.goal = '整理待办：' + text
  const invoke = (args, opts) => executeTool(state, task, call(name, args), opts)
  const result = await invoke({ text })
  assert.equal(result.match(/- \[ \]/g)?.length, 2)
  assert.match(result, /阿言.*第 1 行.*\n.*林夏.*第 1 行/)
  await assert.rejects(invoke({ text: '另一项目的专属资料' }), /本单/)
  await assert.rejects(invoke({ text, url: 'other' }), /未知字段/)
  await assert.rejects(invoke({ text: 'x'.repeat(6001) }), /长度/)
  task.source = ''
  await assert.rejects(invoke({}), /必填/)
  assert.equal(await invoke({ text }), result)
  task.source = '姓名\t电话\n夏\t13800000000'
  assert.match(await executeTool(state, task, call(grantedToolName(mask))), /〔手机号〕/)
  assert.match(await executeTool(state, task, call(grantedToolName(table))), /\| 姓名 \| 电话 \|/)
  await assert.rejects(invoke({ text }, { current: () => ({ ...state, grants: [] }) }), /授权/)
  state.employees[0].profile.tools = ['draft_markdown']
  assert.throws(() => check([actions]), /权限/)
  assert.equal(grantedTools(state, task).some((item) => item.name === name), false)
  await assert.rejects(invoke({ text }), /授权/)
})

test('M69 · 运行时新增 M55 和 M14，技能按需加载、工具名稳定，换版撤权使旧调用失效', async () => {
  const { state, task } = make()
  const added = grant(structuredClone(plugin), 'plugin')
  const instruction = grant(structuredClone(skill))
  state.grants = [added, instruction]
  validateGrants(state.grants, state.employees)
  const offered = grantedTools(state, task)
  assert.equal(offered.length, 5)
  assert.deepEqual(offered, grantedTools(structuredClone(state), structuredClone(task)))
  assert.ok(offered.every((x) => /^[A-Za-z0-9_-]{1,64}$/.test(x.name)))
  assert.doesNotMatch(JSON.stringify(offered), /不允许外发|试听区|另一项目/)
  const load = call(grantedToolName(instruction))
  const filter = call(grantedToolName(added))
  assert.equal(await executeTool(state, task, load), skill.body)
  assert.equal(await executeTool(state, task, filter), '退款应在 3 天内原路退回。')
  const second = { ...task, owner: 'b' }
  assert.equal(grantedTools(state, second).length, 3)
  await assert.rejects(executeTool(state, second, filter), /未获授权/)
  added.item.version = '2.0.0'
  await assert.rejects(executeTool(state, task, filter), /已变更/)
  assert.equal(await executeTool(state, task, call(grantedToolName(added))), '退款应在 3 天内原路退回。')
  instruction.owners = []
  await assert.rejects(executeTool(state, task, load), /未获授权/)
  assert.equal(grantedTools(state, task).length, 4)
})

test('M69 · 拒绝冒充工具、未知员工、插件越权、自检失败、伪造 MCP 服务地址', () => {
  const { state } = make()
  const valid = (...grants) => validateGrants(grants, state.employees)
  const a = grant(skill)
  const plug = (p) => grant({ ...plugin, ...p }, 'plugin')
  for (const g of [
    null,
    {},
    { ...a, kind: 'mcp' },
    { ...a, id: 'read_source' },
    { ...a, owners: ['missing'] },
    { ...a, owners: ['a', 'a'] },
    { ...a, item: { ...skill, url: 'https://example.invalid' } },
    plug({ permissions: ['selection.read'] }),
    plug({ steps: [{ op: 'other' }] }),
    plug({ tests: [{ input: 'abc', expected: 'wrong' }] }),
  ])
    assert.throws(() => valid(g))
  assert.throws(() => valid(a, { ...a, id: a.item.id }))
  const ref = { id: 'notes', key: 'a'.repeat(64), type: 'mcp' }
  const spec = (inputSchema) =>
    grant(connectorItem(ref, { name: 'notes.read', description: '笔记', inputSchema }))
  assert.throws(() => valid(spec({ type: 'object', $ref: 'https://example.invalid/schema' })))
  const mc = spec({ type: 'object', properties: {} })
  valid(mc)
  assert.throws(() => valid({ ...mc, item: { ...mc.item, url: 'https://example.invalid' } }))
})

test('M69 · MCP 嵌套参数校验拒绝非法键、未知字段、超长及非有限数值', () => {
  const tool = {
    parameters: {
      type: 'object',
      required: ['rows'],
      additionalProperties: false,
      properties: {
        rows: {
          type: 'array',
          minItems: 1,
          maxItems: 2,
          items: {
            type: 'object',
            required: ['id', 'op'],
            properties: {
              id: { type: 'integer', minimum: 1 },
              op: { type: 'string', enum: ['read'] },
              note: { type: 'string', maxLength: 1 },
            },
          },
        },
      },
    },
  }
  const good = { id: 1, op: 'read' }
  validateToolArguments(tool, { rows: [{ ...good, note: '🍀' }] })
  for (const rows of [
    [],
    [{}],
    [{ ...good, id: 1.2 }],
    [{ ...good, id: Infinity }],
    [{ ...good, op: 'write' }],
    [{ ...good, note: '太长' }],
    [{ ...good, extra: JSON.parse('{"__proto__":{}}') }],
    [{ ...good, extra: '值'.repeat(8100) }],
  ])
    assert.throws(() => validateToolArguments(tool, { rows }))
  assert.throws(() => validateToolArguments(tool, { rows: [good], url: 'other' }))
})

test('M69 · M32 回环 MCP 仅在确认后执行，工具目录、参数与目的地可独立复核', async (t) => {
  const { state, task, request, env, origin, mcp } = await open(t)
  const methods = []
  const transport = (url, opts) => {
    assert.equal(new URL(url).origin, origin)
    methods.push(JSON.parse(opts.body).method)
    return fetch(url, opts)
  }
  const run = (body, approved) => executeTool(state, task, body, { env, transport, approved })
  assert.deepEqual(await previewTool(state, task, request, { env }), {
    origin,
    label: '核对行动项',
    tool: 'review_checklist',
  })
  assert.ok(!JSON.stringify(grantedTools(state, task)).includes(mcp.item.key))
  await assert.rejects(run(request, false), /确认/)
  await assert.rejects(run({ ...request, args: {} }, true), /必填/)
  await assert.rejects(run({ ...request, args: { text: 123 } }, true), /类型/)
  await assert.rejects(run({ ...request, args: { text: 'xx', url: 'other' } }, true), /未知字段/)
  task.pending = structuredClone(request)
  await assert.rejects(run({ ...request, args: { text: '改过的资料' } }, true), /变更/)
  await assert.rejects(previewTool(state, task, request, { env: {} }), /连接配置已变更/)
  assert.deepEqual(methods, [])
  const result = await run(request, true)
  assert.match(result, /未完成 1 项，已完成 1 项，需核对 0 项/)
  assert.deepEqual(methods, ['initialize', 'notifications/initialized', 'tools/list', 'tools/call'])
  state.grants = []
  await assert.rejects(run(request, true), /授权/)
  assert.equal(methods.length, 4)
})

test('M69 · 下载工具目录时撤权，阻止后续 MCP tools/call', async (t) => {
  const { state, task, request, env } = await open(t)
  const methods = []
  const transport = async (url, opts) => {
    const { method } = JSON.parse(opts.body)
    methods.push(method)
    const result = await fetch(url, opts)
    if (method === 'tools/list') state.grants.length = 0
    return result
  }
  await assert.rejects(executeTool(state, task, request, { env, transport, approved: true }))
  assert.deepEqual(methods, ['initialize', 'notifications/initialized', 'tools/list'])
})

test('M69 · 新快照有权限才继续，切换工单或替换审批回执时不发送调用', async (t) => {
  const { state, task, request, env } = await open(t)
  task.pending = { ...structuredClone(request), external: true }
  task.root = task.id
  const methods = []
  let live = structuredClone(state)
  const current = () => structuredClone(live)
  const transport = async (url, opts) => {
    const { method } = JSON.parse(opts.body)
    methods.push(method)
    const result = await fetch(url, opts)
    if (method === 'tools/list') live.tasks[0].pending.id = 'replacement'
    return result
  }
  const run = () => executeTool(state, task, request, { env, current, transport, approved: true })
  live.tasks[0].root = 'another'
  await assert.rejects(run(), /任务或员工/)
  assert.deepEqual(methods, [])
  live = structuredClone(state)
  await assert.rejects(run())
  assert.deepEqual(methods, ['initialize', 'notifications/initialized', 'tools/list'])
  assert.equal(state.tasks[0].pending.id, 'call1')
  live = structuredClone(state)
  assert.match(
    await executeTool(state, task, request, { env, current, approved: true }),
    /未完成 1 项/,
  )
})

test('M69 · MCP 同名工具按接入点区分，元数据默认值及示例不进入模型目录', () => {
  const { state, task } = make()
  const spec = {
    name: 'notes.' + 'q'.repeat(86),
    description: '查笔记',
    inputSchema: {
      type: 'object',
      properties: { query: { type: 'string', default: '内部记录', examples: ['不可传递'] } },
    },
  }
  state.grants = ['a', 'b'].map((s) =>
    grant(connectorItem({ id: 'instance' + s, key: s.repeat(64), type: 'mcp' }, spec)),
  )
  validateGrants(state.grants, state.employees)
  const entries = grantedTools(state, task).filter((x) => x.kind === 'mcp')
  assert.equal(entries.length, 2)
  assert.notEqual(entries[0].name, entries[1].name)
  assert.ok(entries.every((x) => /^[A-Za-z0-9_-]{1,64}$/.test(x.name)))
  assert.doesNotMatch(JSON.stringify(entries), /不可传递|内部记录/)
  assert.equal(entries[0].parameters.properties.query.type, 'string')
  assert.match(state.grants[0].item.schema, /内部记录/)
})

test('A88 · 员工模型按单调用技能、插件和真实 M32，撤权作废旧审批，批准后只执行一次', async (t) => {
  const { mcp, env, origin, request } = await open(t)
  const settings = { models: ['test'], model: 'test', endpoint: 'https://model.invalid/mock' }
  const methods = []
  const transport = async (url, opts) => {
    const body = JSON.parse(opts.body)
    if (url !== settings.endpoint) {
      assert.equal(new URL(url).origin, origin)
      methods.push(body.method)
      return fetch(url, opts)
    }
    // Only simulate the model. The harness, permission store and MCP server run unchanged.
    const { history } = JSON.parse(body.messages[1].content)
    const prefix = ['skill_', 'plugin_', 'mcp_', 'finish'][history.length]
    const { name } = body.tools.find((v) => v.function.name.startsWith(prefix)).function
    const args = prefix === 'mcp_' ? request.args : prefix === 'finish' ? { text: '核查完成' } : {}
    const tool = { type: 'function', function: { name, arguments: JSON.stringify(args) } }
    const message = { role: 'assistant', tool_calls: [tool] }
    return Response.json({
      choices: [{ finish_reason: 'tool_calls', message }],
      usage: { prompt_tokens: 10, completion_tokens: 20 },
    })
  }
  const duty = { beginTurn: () => () => {} }
  const h = openHarness({ env, path: ':memory:', settings, duty, transport })
  t.after(() => h.close())
  const run = (op, data = {}) => h.request({ client: 'a'.repeat(48), company: 'shop', op, ...data })
  async function waitFor(id, phase) {
    for (let i = 0; i < 200; i++) {
      const task = (await run('read')).tasks.find((t) => t.id === id)
      if (task.phase === phase) return task
      if (['stopped', 'help', 'uncertain', 'done'].includes(task.phase))
        assert.fail(JSON.stringify(task))
      await delay(10)
    }
    assert.fail('等待工作单状态超时 ' + phase)
  }
  for (const id of ['revoked', 'approved']) {
    await run('submit', {
      id,
      approved: true,
      owner: 'a',
      engine: 'model',
      limit: 7,
      goal: '核对售后条款',
      source: '产品为耳机。\n退款应在 3 天内原路退回。',
      grants: [grant(skill), grant(plugin, 'plugin'), mcp],
      employees: [
        {
          id: 'a',
          name: '林夏',
          role: '主管',
          profile: { model: '', tools: ['draft_markdown'], system: '' },
        },
      ],
      routes: [{ owner: 'a', model: 'test', alias: 'test', destination: 'https://model.invalid' }],
    })
    const { pending, history } = await waitFor(id, 'approval')
    assert.ok(history.some((r) => r.text === skill.body))
    assert.ok(history.some((r) => r.text === '退款应在 3 天内原路退回。'))
    assert.equal(pending.destination.origin, origin)
    assert.deepEqual(pending.args, request.args)
    assert.deepEqual(methods, [])
    const confirm = () => run('confirm', { id, allow: true, call: pending.id })
    if (id === 'revoked') {
      await run('revoke', { id, grant: mcp.id })
      await waitFor(id, 'stopped')
      await assert.rejects(confirm(), /过期/)
      assert.deepEqual(methods, [])
    } else {
      await confirm()
      const task = await waitFor(id, 'done')
      assert.equal(task.attempts, 4)
      assert.equal(task.result, '核查完成')
      assert.ok(task.history.some((r) => r.text.includes('未完成 1 项，已完成 1 项')))
      await assert.rejects(confirm(), /过期/)
      assert.deepEqual(methods, [
        'initialize',
        'notifications/initialized',
        'tools/list',
        'tools/call',
      ])
    }
  }
})
