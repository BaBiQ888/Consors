import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  toolDirectory,
  toolErrorCode,
} from '../backend/dist/modules/employees/application/tool-directory.js'
import { executeTool, grantedTools } from '../backend/dist/modules/employees/application/tools.js'

const call = (name, args = {}) => ({ id: 'one', name, args })
const entry = (name, kind = 'builtin') => ({
  name,
  kind,
  description: '核对本单',
  parameters: { type: 'object', properties: {}, required: [], additionalProperties: false },
})
const provide = (tools, execute = () => '核对完毕') => ({
  list: () => tools,
  execute,
})

// Both implementations use real directory dispatch and the same caller.
// The replacement resolves the line differently and returns synchronously.
async function lookupContract(provider) {
  const employee = { id: 'editor', profile: { tools: ['draft_markdown'], model: '' } }
  const state = { employees: [employee], grants: [] }
  const task = { engine: 'model', team: ['editor'], owner: 'editor', source: '日期待定\n名额三个' }
  const directory = toolDirectory([provider])
  const expected = directory.list(state, task).find((tool) => tool.name === 'find')
  assert.deepEqual(expected.contract, {
    family: 'builtin', version: '1', risk: 'read', approval: 'none',
  })
  const run = (args) => directory.execute(state, task, call('find', args), { expected })
  assert.equal(await run({ query: '名额' }), '〔第 2 行〕名额三个')
  assert.throws(() => run({ query: 1 }), { code: 'TOOL_ARGUMENTS' })
  assert.throws(() => run({ query: '名额', source: '其他公司' }), { code: 'TOOL_ARGUMENTS' })
  assert.throws(() => run({}), { code: 'TOOL_ARGUMENTS' })
  employee.profile.model = null
  assert.throws(() => run({ query: '名额' }), { code: 'TOOL_UNAVAILABLE' })
}

test('M83 目录契约 · 现有 M69 提供方', () =>
  lookupContract({ list: grantedTools, execute: executeTool }))

test('M83 目录契约 · 替换为同步提供方仍按本单参数和撤权规则检查', async () => {
  let runs = 0
  await lookupContract({
    list(state, task) {
      const person = state.employees.find((e) => e.id === task.owner)
      if (person?.profile.model == null || !task.team.includes(task.owner)) return []
      const find = entry('find')
      find.parameters.properties.query = { type: 'string', maxLength: 240, minLength: 1 }
      find.parameters.required = ['query']
      return [find]
    },
    execute(state, task, request) {
      runs++
      const rows = task.source.split('\n')
      const i = rows.findIndex((row) => row.includes(request.args.query))
      return i >= 0 ? '〔第 ' + (i + 1) + ' 行〕' + rows[i] : '未找到原句'
    },
  })
  assert.equal(runs, 1)
})

test('M83 提供方只能声明定义，平台按工具族派生风险和审批', () => {
  const plugin = { ...entry('plugin_check', 'plugin'), version: '2.1.0' }
  const skill = entry('skill_check', 'skill')
  const mcp = {
    ...entry('mcp_check', 'mcp'),
    contract: { risk: 'read', approval: 'none' },
    secret: '内部配置',
  }
  const directory = toolDirectory([
    provide([entry('find'), plugin, skill, mcp]),
    { ...provide([entry('recall_memory')]), family: 'memory' },
    { ...provide([entry('recall_experience'), entry('propose_experience')]), family: 'experience' },
    { ...provide([entry('read_previous_draft')]), family: 'rework' },
    {
      list: () => [entry('inspect_team', 'team'), entry('invite_work', 'team')],
      interact: () => '已邀请',
    },
  ])
  const items = directory.list()
  assert.deepEqual(items.map(({ contract: c }) => [c.family, c.risk, c.approval]), [
    ['builtin', 'read', 'none'],
    ['plugin', 'read', 'none'],
    ['skill', 'guidance', 'none'],
    ['mcp', 'external', 'each'],
    ['memory', 'read', 'none'],
    ['experience', 'read', 'none'],
    ['experience', 'collaboration', 'none'],
    ['rework', 'read', 'none'],
    ['team', 'read', 'none'],
    ['team', 'collaboration', 'none'],
  ])
  assert.equal(items[1].contract.version, '2.1.0')
  assert.doesNotMatch(JSON.stringify(items), /内部配置/)
  assert.throws(() => directory.execute({}, {}, call(skill.name, { run: mcp.name })), {
    code: 'TOOL_ARGUMENTS',
  })
  assert.throws(() => directory.interact({}, {}, call(skill.name)), { code: 'TOOL_UNAVAILABLE' })
  const run = (approved) =>
    directory.execute({}, {}, { ...call(mcp.name), approved: true }, { approved })
  assert.throws(() => run('true'), { code: 'TOOL_APPROVAL' })
  assert.equal(run(true), '核对完毕')
  assert.throws(() => run(), { code: 'TOOL_APPROVAL' })
})

test('M83 同名变版、同版改结构不能沿用原授权，快照不共享提供方的可变对象', () => {
  const descriptor = entry('check')
  descriptor.parameters.properties.field = {
    type: 'string', enum: ['甲'], default: '过期默认值', examples: ['旧资料'],
  }
  const directory = toolDirectory([provide([descriptor])])
  const [expected] = directory.list()
  const run = () => directory.execute({}, {}, call('check'), { expected })
  assert.equal(run(), '核对完毕')
  descriptor.version = '2'
  assert.throws(run, { code: 'TOOL_UNAVAILABLE' })
  descriptor.version = '1'
  descriptor.parameters.properties.field.enum[0] = '乙'
  assert.deepEqual(expected.parameters.properties.field, { type: 'string', enum: ['甲'] })
  assert.equal(expected.contract.version, '1')
  assert.throws(run, { code: 'TOOL_UNAVAILABLE' })
  assert.equal(directory.execute({}, {}, call('check', { field: '乙' })), '核对完毕')
})

test('M83 重名、保留名、错误声明和超限目录均整体拒绝', () => {
  const list = (...tools) => toolDirectory([provide(tools)]).list()
  const first = provide([entry('check')])
  const second = provide([entry('check', 'skill')])
  const conflict = toolDirectory([first, second])
  assert.throws(() => conflict.list(), { code: 'TOOL_CONFLICT' })
  assert.throws(() => conflict.execute({}, {}, call('check')), { code: 'TOOL_CONFLICT' })
  assert.throws(() => list(entry('finish')), { code: 'TOOL_INVALID' })
  assert.throws(() => list(entry('help')), { code: 'TOOL_INVALID' })
  assert.throws(() => list({ ...entry('check'), version: '1\n2' }), { code: 'TOOL_INVALID' })
  assert.throws(() => list(entry('check', 'script')), { code: 'TOOL_INVALID' })
  assert.throws(() => list({ ...entry('check'), parameters: { type: 'array' } }), {
    code: 'TOOL_INVALID',
  })
  const skill = entry('guide', 'skill')
  skill.parameters.properties.exec = { type: 'string' }
  assert.throws(() => list(skill), { code: 'TOOL_INVALID' })
  assert.throws(() => toolDirectory([{ ...first, family: 'team' }]).list(), {
    code: 'TOOL_INVALID',
  })
  const batch = Array.from({ length: 64 }, (_, i) => entry('name_' + i))
  assert.equal(list(...batch).length, 64)
  assert.throws(() => list(...batch, entry('extra')), { code: 'TOOL_LIMIT' })
  assert.throws(() => toolDirectory(Array(65).fill(first)), { code: 'TOOL_LIMIT' })
})

test('M83 同事工具仅走同步事务，超长名册、异步回执和无效参数不能提交', () => {
  const tool = entry('inspect_team', 'team')
  let reply = '[]'
  const directory = toolDirectory([{ list: () => [tool], interact: () => reply }])
  const [expected] = directory.list()
  const run = (args) => directory.interact({}, {}, call(tool.name, args), { expected })
  assert.equal(run(), '[]')
  assert.throws(() => directory.execute({}, {}, call(tool.name)), { code: 'TOOL_UNAVAILABLE' })
  assert.throws(() => run([]), { code: 'TOOL_ARGUMENTS' })
  assert.throws(() => run({ text: '字'.repeat(8000) }), { code: 'TOOL_ARGUMENTS' })
  reply = JSON.stringify(['字'.repeat(30000)])
  assert.throws(run, { code: 'TOOL_OUTPUT' })
  reply = Promise.reject(Error('迟到'))
  assert.throws(run, { code: 'TOOL_INVALID' })
})

test('M83 输出上限包含截断提示，保留完整字符，仅真实超长时报告', () => {
  const suffix = '…〔工具结果已截断〕'
  let value = '甲'.repeat(30000 - suffix.length) + suffix
  let clipped = 0
  const directory = toolDirectory([provide([entry('check')], () => value)])
  const run = () => directory.execute({}, {}, call('check'), { onTruncate: () => clipped++ })
  assert.equal(run(), value)
  assert.equal(clipped, 0)
  const before = '乙'.repeat(30000 - suffix.length - 1)
  value = before + '🐶' + '尾'.repeat(40)
  assert.equal(run(), before + suffix)
  assert.equal(clipped, 1)
  value = { text: '不是字符串' }
  assert.throws(run, { code: 'TOOL_OUTPUT' })
  value = '\0'
  assert.throws(run, { code: 'TOOL_OUTPUT' })
})

test('M83 取消后不采用迟到输出，提供方异常仅传平台错误码与提示', async () => {
  const controller = new AbortController()
  let calls = 0
  const directory = toolDirectory([
    provide([entry('check')], async () => {
      calls++
      if (calls === 1) return '迟到结果'
      throw Object.assign(Error('内部配置'), { code: 'INTERNAL' })
    }),
  ])
  const run = (signal) => directory.execute({}, {}, call('check'), { signal })
  const pending = run(controller.signal)
  controller.abort()
  await assert.rejects(pending, { code: 'TOOL_ABORTED' })
  assert.throws(() => run(controller.signal), { code: 'TOOL_ABORTED' })
  assert.equal(calls, 1)
  await assert.rejects(run(), (error) => {
    assert.equal(error.code, 'TOOL_FAILED')
    assert.doesNotMatch(error.message, /内部配置/)
    return true
  })
  assert.equal(toolErrorCode({ code: 'TOOL_OUTPUT' }), 'TOOL_OUTPUT')
  assert.equal(toolErrorCode({ code: 'constructor' }), 'TOOL_FAILED')
  assert.equal(toolErrorCode({ code: 'REMOTE' }), 'TOOL_FAILED')
})
