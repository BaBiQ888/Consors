import { editOrder } from './desk-order-fixture.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { html, run, wait } from './browser-fixture.mjs'
import { load } from './load.mjs'
import { config, gatewayPage } from '../backend/dist/http/gateway.js'
import { openDuty } from '../backend/dist/modules/workforce/application/duty.js'

const { workTimeline } = await load('frontend/modules/employees/hooks/harnessClient.ts')
const { toolActivity } = await load('frontend/modules/employees/hooks/toolActivity.ts')
const { pluginStoreKey, examplePlugin } = await load('frontend/modules/tools/application/plugins.ts')
const people = [
  { id: 'a', name: '杨编辑', role: '编辑' },
  { id: 'b', name: '吴助理', role: '助理' },
]
const job = (history, phase = 'done') => ({
  id: 'main',
  root: 'main',
  team: ['a', 'b'],
  owner: 'a',
  engine: 'model',
  goal: '核实报名日期',
  attempts: 3,
  limit: 12,
  created: 1,
  updated: 1,
  phase,
  history,
  result: '',
  usage: { input: 8, output: 4, unknown: 0 },
})
const external = { family: 'mcp', version: 'v23', risk: 'external', approval: 'each' }
const record = (type, call, extra = {}) => ({
  at: 1, type, call, name: 'mcp_verify', text: '原始工具结果', ...extra,
})
const approval = (call) => record('approval', call, {
  audit: { ...external, code: 'APPROVAL_REQUIRED', bytes: 0, truncated: false },
})
const success = (call, info = {}) => record('tool', call, {
  args: { text: '原始工具参数' },
  audit: { ...external, code: 'OK', bytes: 12, truncated: false, ...info },
})
const activity = (group) => toolActivity(group, workTimeline(group))

test('M83 工具用量只计可见请求，按任务和调用号去重，旧记录不补造数据', () => {
  const old = record('tool', 'old')
  assert.equal(activity([job([old])]).items.length, 0)
  const root = job([old, approval('call'), success('call'), success('call')])
  const child = {
    ...job([record('received', 'batch', { peer: 'a' }), success('call')]),
    id: 'child', owner: 'b', parent: 'main',
  }
  const group = [child, root]
  const before = structuredClone(group)
  const result = activity(group)
  assert.equal(result.incomplete, true)
  assert.equal(result.items.length, 2)
  assert.equal(result.returned, 2)
  assert.equal(result.bytes, 24)
  assert.doesNotMatch(JSON.stringify(result), /原始工具/)
  assert.deepEqual(group, before)
  root.history.push(record('reply', 'batch', { outcome: 'withheld', peer: 'b' }))
  const nested = { ...job([success('private')]), id: 'nested', parent: child.id }
  const visible = activity([...group, nested])
  assert.deepEqual(visible.items.map((r) => r.owner), ['a'])
  assert.equal(visible.bytes, 12)
})

test('M83 工具审批、拒绝、停止、运行、重启核账和失败均不冒充成功回执', () => {
  const task = job([approval('one')], 'approval')
  task.pending = { id: 'one', name: 'mcp_verify', args: {} }
  const state = () => activity([task]).items[0].state
  assert.equal(state(), 'approval')
  delete task.pending
  task.phase = 'running'
  assert.equal(state(), 'running')
  task.phase = 'uncertain'
  task.history.push(record('recovery', 'one', { name: undefined }))
  assert.equal(state(), 'uncertain')
  task.history.push(success('one'))
  assert.equal(state(), 'uncertain')
  task.history.push(record('resolved', 'other', { name: undefined }))
  assert.equal(state(), 'uncertain')
  task.history.push(record('resolved', 'one', { name: undefined }))
  assert.equal(state(), 'resolved')
  const examples = [
    [record('help', 'one', { audit: { ...approval('one').audit, code: 'TOOL_REJECTED' } }), 'rejected'],
    [record('stopped', 'one'), 'stopped'],
    [record('uncertain', 'one'), 'uncertain'],
    [record('error', 'one', { audit: { ...approval('one').audit, code: 'TOOL_FAILED' } }), 'failed'],
  ]
  for (const [terminal, expected] of examples) {
    const value = activity([job([approval('one'), terminal])])
    assert.deepEqual(value.items.map((r) => r.state), [expected])
    assert.equal(value.bytes, 0)
    assert.equal(value.returned, 0)
  }
})

async function desk(t, tasks) {
  const settings = config({ CONSORS_MODEL: 'controlled' }, true)
  const duty = openDuty({ settings, path: ':memory:', transport: assert.fail })
  t.after(() => duty.close())
  const calls = []
  let ready = false
  const ui = await run(t, undefined, {
    client: 'e'.repeat(48),
    html: gatewayPage(html, settings, true),
    async fetch(url, options) {
      const data = JSON.parse(options.body)
      if (url === '/api/duty') {
        if (!ready) {
          const { company, client } = data
          duty.request({ company, client, action: 'limit', target: '', calls: 12, usd: null })
          ready = true
        }
        return Response.json(duty.request(data))
      }
      assert.equal(url, '/api/harness')
      calls.push(data)
      return Response.json({ tasks, sessions: [], employees: people })
    },
  })
  await ui.click('经营工作台', 'nav button')
  const until = async (check) => {
    for (let i = 0; i < 120; i++) {
      if (check()) return
      await wait()
    }
    assert.fail(ui.d.querySelector('.hr-panel')?.textContent.slice(-500) || '工作台未就绪')
  }
  return { ...ui, calls, until }
}

test('M83 员工后台和协作页共用可折叠用量明细，展示风险、版本、截断和逐次审批', async (t) => {
  const root = job([
    approval('first'),
    success('first', { truncated: true }),
    record('error', 'failure', {
      name: 'recall_memory',
      audit: {
        family: 'memory', version: '1', approval: 'none', risk: 'read',
        code: 'TOOL_UNAVAILABLE', bytes: 0, truncated: false,
      },
    }),
    approval('second'),
  ], 'approval')
  root.pending = {
    id: 'second', name: 'mcp_verify', args: { query: '本次核对参数' },
    destination: { tool: '核对', label: '日历', origin: 'https://example.invalid' },
  }
  root.tools = [{ id: 'service', kind: 'mcp', name: '核对日历', tool: 'mcp_verify', owners: ['a'] }]
  const ui = await desk(t, [root])
  await ui.click('员工后台', '.ws-menu button')
  const activity = () => ui.d.querySelector('.hr-tool-activity')
  await ui.until(activity)
  const details = activity()
  const summary = details.querySelector('summary')
  assert.match(summary.textContent, /工具请求 · 3 次 · 已返回 1 次 · 共 12 字节/)
  summary.focus()
  assert.equal(ui.d.activeElement, summary)
  summary.click()
  assert.ok(details.open)
  const [first, failure, second] = ui.all('.hr-tool-activity li')
  assert.match(first.textContent, /杨编辑 · 核对日历.*已返回.*MCP.*版本 v23.*外部操作.*逐次审批.*结果已截断.*first/)
  assert.match(failure.textContent, /请求失败.*长期记忆.*只读.*TOOL_UNAVAILABLE/)
  assert.match(second.textContent, /等待确认.*second/)
  assert.doesNotMatch(details.textContent, /本次核对参数|原始工具/)
  assert.ok(ui.btn('确认执行一次').disabled)
  assert.match(ui.d.querySelector('.hr-warn').textContent, /本次核对参数/)
  const permission = () => ui.d.querySelector('.hr-warn input')
  permission().click()
  await wait()
  assert.equal(ui.btn('确认执行一次').disabled, false)
  const destination = root.pending.destination
  delete root.pending.destination
  root.pending.error = '工具已撤权或连接已变更。请拒绝本次请求。'
  await ui.click('刷新进度')
  await ui.until(() => permission().disabled)
  assert.equal(permission().checked, false)
  assert.match(activity().textContent, /请拒绝本次请求/)
  assert.equal(ui.btn('拒绝本次调用').disabled, false)
  delete root.pending.error
  root.pending.destination = destination
  await ui.click('刷新进度')
  await ui.until(() => !permission().disabled)
  assert.equal(ui.btn('确认执行一次').disabled, true)
  await ui.click('查看同事协作', '.hr-panel button')
  assert.equal(ui.all('.hr-tool-activity li').length, 3)
  assert.ok(ui.calls.every((q) => q.op === 'read'))
})

test('M83 自主派工在发单前重读插件名单，即使跨页更新通知尚未送达也阻止旧版授权', async (t) => {
  const ui = await desk(t, [])
  const company = ui.company()
  const [owner, peer] = company.staff
  const plugin = JSON.parse(examplePlugin)
  const key = pluginStoreKey(company.id)
  function install(version) {
    const entry = { plugin: { ...plugin, version }, status: 'enabled', owners: [owner.id] }
    ui.w.localStorage.setItem(key, JSON.stringify({ revision: '2.a', items: [entry] }))
  }
  const field = (label) => ui.d.querySelector('.hr-panel [aria-label="' + label + '"]')
  const choose = () => field(plugin.name + '授权给' + owner.name)
  install('1.0.0')
  await ui.click('自主派工', '.ws-menu button')
  await editOrder(ui, '工作目标', '使用插件核对资料')
  await ui.click('进入工具授权')
  await ui.until(choose)
  assert.equal(field(plugin.name + '授权给' + peer.name), null)
  choose().click()
  await wait()
  assert.ok(choose().checked)
  await ui.click('回到自主派工')
  await ui.until(() => !field('授权本工作单')?.disabled && field('授权本工作单'))
  field('授权本工作单').click()
  await wait()
  assert.equal(ui.btn('授权并派工').disabled, false)
  install('1.1.0')
  await ui.click('授权并派工')
  assert.ok(!ui.calls.some((c) => c.op === 'submit'))
  assert.match(ui.d.querySelector('.hr-panel').textContent, /工具版本或授权范围已变化/)
  assert.equal(field('授权本工作单').checked, false)
  await ui.click('进入工具授权')
  assert.equal(choose().checked, false)
  choose().click()
  await wait()
  assert.equal(choose().checked, true)
  ui.w.dispatchEvent(new ui.w.StorageEvent('storage', { key }))
  await wait()
  assert.equal(choose().checked, false)
})
