import { historicalOrder } from './desk-order-fixture.mjs'
import { api } from '../shared/dist/contracts/api.js'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { config, httpListener, createHandler } from '../backend/dist/http/gateway.js'
import { openDuty } from '../backend/dist/modules/workforce/application/duty.js'
import { openHarness } from '../backend/dist/modules/employees/runtime.js'
import { call } from './work-order-fixture.mjs'
import { html, run, wait } from './browser-fixture.mjs'

function runtimeCommand(url, opts, source = 'harness') {
  if (url !== api.agentRuntime) return
  const envelope = JSON.parse(opts.body)
  assert.equal(envelope.version, 1)
  if (envelope.source === source) return envelope.command
}

async function bridgeFor(t, model, allowed = 2) {
  const client = 'e'.repeat(48)
  const server = createServer()
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const settings = config(
    { CONSORS_MODEL: model ? 'controlled-71' : '', CONSORS_PORT: String(server.address().port) },
    true,
  )
  const forbid = () => assert.fail('不应访问其他服务')
  const duty = openDuty({ path: ':memory:', settings, transport: forbid })
  const harness = openHarness({
    path: ':memory:',
    settings,
    duty,
    transport: model || forbid,
    env: {},
  })
  t.after(() => {
    server.close()
    server.closeAllConnections()
    harness.close()
    duty.close()
  })
  const handle = createHandler(settings, html, forbid, duty, undefined, harness)
  server.on('request', httpListener(handle, settings))
  const page = await (await fetch(settings.origin)).text()
  const calls = []
  let initialized = false
  const local = async (path, opts, origin = settings.origin) => {
    const ticket = runtimeCommand(path, opts, 'duty')
    if (!initialized && model && ticket) {
      const { company, client } = ticket
      duty.request({ company, client, action: 'limit', target: '', calls: allowed, usd: null })
      initialized = true
    }
    const command = runtimeCommand(path, opts)
    if (command) calls.push(command)
    return fetch(settings.origin + path, { ...opts, headers: { ...opts.headers, origin } })
  }
  return {
    bridge: { client, html: page, fetch: local },
    calls,
    harness,
    duty,
    settings,
  }
}
async function enter(t, bridge) {
  const ui = await run(t, undefined, bridge)
  await ui.click('经营工作台', 'nav button')
  const panel = () => ui.d.querySelector('.hr-panel')
  const field = (label) => ui.d.querySelector('[aria-label="' + label + '"]')
  const edit = async (el, value) => {
    Object.getOwnPropertyDescriptor(ui.w.HTMLTextAreaElement.prototype, 'value').set.call(el, value)
    el.dispatchEvent(new ui.w.Event('input', { bubbles: true }))
    await wait()
  }
  async function until(fn) {
    for (let n = 0; n < 250; n++) {
      if (fn()) return
      await wait()
    }
    assert.fail(panel()?.textContent.slice(-360) ?? '员工面板未挂载')
  }
  await ui.click('自主派工', '.ws-menu button')
  const press = (name) => ui.click(name, '.hr-panel button')
  return { ui, panel, field, edit, until, press }
}
test('员工工作台 · 两人复核后可下载、查看记录和更新同一会话的偏好', async (t) => {
  const { bridge, calls, harness } = await bridgeFor(t)
  // A short rehearsal can finish within a single clock tick.
  const local = bridge.fetch
  bridge.fetch = async (url, opts) => {
    const response = await local(url, opts)
    if (!runtimeCommand(url, opts) || !response.ok) return response
    const envelope = await response.json()
    for (const task of envelope.receipt.tasks ?? []) for (const event of task.history) event.at = 1
    return Response.json(envelope)
  }
  const { ui, panel, field, edit, until, press } = await enter(t, bridge)
  const consent = () => field('授权本工作单')
  await until(() => panel()?.textContent.includes('配置模型'))
  assert.ok(consent().disabled)
  assert.equal(field('工作目标').value, '')
  assert.equal(field('授权资料').value, '')
  assert.equal(field('整单决策上限'), null)
  assert.doesNotMatch(panel().textContent, /本地演练|载入示例|载入三人示例|载入协商示例/)
  await historicalOrder(harness, bridge.client, ui.company())
  await press('进入员工后台')
  await press('刷新进度')
  await until(() => panel()?.textContent.includes('下载 Markdown'))
  await press('下载 Markdown')
  assert.match(await ui.downloads.at(-1).blob.text(), /39 个名额[\s\S]*同事回复[\s\S]*39 个名额/)
  await press('查看同事协作')
  assert.match(panel().textContent, /复核摘录/)
  const messages = ui.all('.hr-events li b').map((e) => e.textContent.split(' · ').at(-1))
  assert.deepEqual(messages, ['发给同事', '收到协作', '同事回复'])
  await press('进入员工会话')
  const key = { client: bridge.client, company: ui.company().id, op: 'read' }
  const original = await harness.request(key)
  assert.equal(original.sessions.length, 2)
  assert.equal(original.tasks.length, 2)
  assert.equal(calls.filter((x) => x.op === 'submit').length, 0)
  assert.doesNotMatch(panel().textContent, /退回返工|整单决策上限|总决策轮数/)
  const input = () => panel().querySelector('textarea')
  await edit(input(), '先给结论，再列证据。')
  await press('进入员工后台')
  await press('进入员工会话')
  assert.equal(input().value, '先给结论，再列证据。')
  await press('保存到本会话')
  await until(() => ui.btn('保存到本会话').disabled)
  const saved = await harness.request(key)
  assert.equal(
    saved.sessions.find((s) => s.id === original.tasks[0].session).preference,
    '先给结论，再列证据。',
  )
  assert.deepEqual((await harness.request({ ...key, client: '6'.repeat(48) })).tasks, [])
  assert.doesNotMatch(JSON.stringify(saved), /"pins"|"fingerprint"|"profile"/)
  await press('进入自主派工')
  assert.ok(consent().disabled)
  assert.match(panel().textContent, /配置模型/)
})
test('M76 工作台通过分项定位旧根单，已清除时不跳到更新的工作单', async (t) => {
  const { bridge, harness } = await bridgeFor(t)
  const local = bridge.fetch
  const statusCalls = []
  let mounted = () => false
  bridge.fetch = (url, opts) => {
    const command = runtimeCommand(url, opts)
    if (command && mounted()) statusCalls.push(command.op)
    return local(url, opts)
  }
  const { ui, panel, field, until, press } = await enter(t, bridge)
  // The old detail panel may still finish a conditional refresh before
  // navigation commits. Attribute reads to the view that made them.
  mounted = () => !!ui.d.querySelector('.hr-status')
  const order = await historicalOrder(harness, bridge.client, ui.company(), 'negotiation')
  await press('进入员工后台')
  await press('刷新进度')
  await until(() => panel()?.textContent.includes('下载 Markdown'))
  const scope = { company: order.company, client: order.client }
  await harness.request({ ...order, id: 'newer', goal: '更新的工作单' })
  await harness.request({ ...scope, op: 'stop', id: 'newer' })
  const child = () =>
    ui
      .all('.hr-status-list li')
      .find((row) => row.textContent.includes('根单') && row.textContent.includes(order.id))
  async function overview() {
    const start = statusCalls.length
    await ui.click('工作状态', '.ws-menu button')
    await until(child)
    const rows = ui.all('.hr-status-list li').filter((row) => row.textContent.includes(order.id))
    assert.equal(rows.length, 4)
    assert.equal(rows.filter((row) => row.textContent.includes('历史分项')).length, 1)
    assert.equal(rows.filter((row) => row.textContent.includes('已改派')).length, 1)
    assert.ok(rows.every((row) => !row.textContent.includes('需帮助')))
    assert.deepEqual(statusCalls.slice(start), ['workStatus'])
  }
  await overview()
  child().querySelector('button').click()
  await until(() => field('选择后台工作单'))
  assert.equal(field('选择后台工作单').value, order.id)
  await overview()
  await harness.request({ ...scope, op: 'remove', approved: true, id: order.id })
  child().querySelector('button').click()
  await until(() => panel()?.textContent.includes('所选工作单已清除'))
  assert.equal(field('选择后台工作单'), null)
  await press('返回工作单列表')
  assert.equal(field('选择后台工作单').value, 'newer')
})
test('员工工作台 · 单文件入口不冒充已连接，也不发出任务', async (t) => {
  const { field, panel } = await enter(t)
  assert.ok(field('授权本工作单').disabled)
  assert.match(panel().textContent, /本机服务/)
})
test('员工网关 · 来源、令牌以及纯云端实例都受检查', async (t) => {
  const { bridge, settings } = await bridgeFor(t)
  const body = JSON.stringify({ op: 'read', company: 'book', client: bridge.client })
  const url = '/api/harness'
  const headers = { 'content-type': 'application/json', 'x-consors': settings.token }
  const post = { method: 'POST', headers, body }
  assert.equal((await bridge.fetch(url, post, 'https://elsewhere.invalid')).status, 403)
  assert.equal(
    (await bridge.fetch(url, { ...post, headers: { ...headers, 'x-consors': 'stale' } })).status,
    403,
  )
  assert.equal((await bridge.fetch(url, post)).status, 200)
  const cloud = createHandler({ ...settings, cloudOnly: true }, html)
  assert.equal(
    (
      await cloud(
        new Request(settings.origin + url, {
          ...post,
          headers: { ...headers, origin: settings.origin, host: new URL(settings.origin).host },
        }),
      )
    ).status,
    404,
  )
})
test('员工验收命令 · 临时数据库、离线决策、预算与恢复', () => {
  const result = execFileSync(process.execPath, ['scripts/check-harness.mjs'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  assert.equal(result.match(/通过 ·/g)?.length, 3)
})
test('员工工作台 · 模型模式经 HTTP 传入已确认的路由，只在获准后读取材料并计入公司预算', async (t) => {
  const seen = []
  const { bridge, calls, duty, settings } = await bridgeFor(t, async (url, options) => {
    assert.equal(url, settings.endpoint)
    const data = JSON.parse(options.body)
    seen.push(data)
    const [name, args] =
      seen.length === 1 ? ['read_source', {}] : ['finish', { text: '周六开放 36 个名额。' }]
    return Response.json({
      choices: [
        {
          finish_reason: 'tool_calls',
          message: {
            tool_calls: [{ type: 'function', function: { name, arguments: JSON.stringify(args) } }],
          },
        },
      ],
      usage: { prompt_tokens: 15, completion_tokens: 10 },
    })
  })
  const { ui, panel, press, field, edit, until } = await enter(t, bridge)
  assert.equal(field('工作目标').value, '')
  assert.equal(field('授权资料').value, '')
  assert.equal(field('整单决策上限'), null)
  assert.equal(ui.all('.hr-people input:checked').length, 1)
  await edit(field('工作目标'), '核对书店安排')
  const box = () => field('授权本工作单')
  await until(() => box() && !box().disabled)
  assert.match(panel().textContent, /controlled-71/)
  box().click()
  await wait()
  assert.ok(!ui.btn('授权并派工').disabled)
  await edit(field('授权资料'), '书店周六开放 36 个名额，每人可带一本旧书。')
  assert.ok(!box().checked && ui.btn('授权并派工').disabled)
  await press('进入工具授权')
  await press('回到自主派工')
  assert.match(field('授权资料').value, /每人可带一本旧书/)
  assert.equal(calls.some((v) => v.op === 'submit'), false)
  assert.equal(seen.length, 0)
  box().click()
  await wait()
  await press('授权并派工')
  await until(() => panel()?.textContent.includes('下载 Markdown'))
  assert.equal(calls.filter((v) => v.op === 'submit').length, 1)
  const order = calls.find((v) => v.op === 'submit')
  assert.equal(order.engine, 'model')
  assert.equal(order.limit, 24)
  assert.ok(!('parallelReviews' in order) && !('negotiation' in order))
  assert.equal(seen.length, 2)
  assert.doesNotMatch(JSON.stringify(seen[0]), /每人可带一本旧书/)
  assert.match(JSON.stringify(seen[1]), /每人可带一本旧书/)
  assert.match(panel().textContent, /周六开放 36 个名额/)
  assert.equal(
    duty.request({ client: bridge.client, company: ui.company().id, action: 'sync' }).totals.used,
    2,
  )
})

test('M77 模型续办在 HTTP 接单回执丢失后仍可找回且不自动重发', async (t) => {
  const seen = []
  const { bridge, calls, duty } = await bridgeFor(t, async (_, options) => {
    const input = JSON.parse(JSON.parse(options.body).messages.at(-1).content)
    seen.push(input)
    if (!input.workState.revisedSource) return call('help', { text: '需要最终人数' })
    if (!input.history.length) return call('read_source')
    if (input.history.some((e) => e.text.includes('26 人')))
      return call('finish', { text: '最终核对为 26 人' })
    return call('help', { text: '仍缺确认稿' })
  }, 6)
  const local = bridge.fetch
  let receipt
  bridge.fetch = async (url, opts) => {
    const res = await local(url, opts)
    if (runtimeCommand(url, opts)?.op !== 'continue') return res
    receipt = (await res.json()).receipt
    throw new Error('模拟回执丢失')
  }
  const { ui, panel, press, field, edit, until } = await enter(t, bridge)
  await edit(field('工作目标'), '核对人数')
  await edit(field('授权资料'), '每人可带一本旧书。')
  const authorize = async (name) => {
    await until(() => field('授权本工作单') && !field('授权本工作单').disabled)
    field('授权本工作单').click()
    await wait()
    await press(name)
  }
  await authorize('授权并派工')
  await until(() => panel().textContent.includes('补充资料并续办'))
  await press('补充资料并续办')
  await edit(field('授权资料'), '最终确认 26 人。')
  await authorize('授权并续办')
  await until(() => panel().textContent.includes('原工作单已续办'))
  assert.ok(!field('授权本工作单').checked)
  assert.doesNotMatch(panel().textContent, /取消续办/)
  await press('查看续办单')
  await until(() => panel().textContent.includes('最终核对为 26 人'))
  const requests = calls.filter((c) => c.op === 'continue')
  assert.equal(requests.length, 1)
  const [request] = requests
  assert.deepEqual(receipt, { accepted: true, id: request.id, continuedFrom: request.continuedFrom })
  assert.equal(field('选择后台工作单').value, request.id)
  assert.equal(seen.length, 3)
  assert.doesNotMatch(JSON.stringify(seen.slice(1)), /需要最终人数|每人可带一本旧书/)
  assert.equal(
    duty.request({ client: bridge.client, company: ui.company().id, action: 'sync' }).totals.used,
    3,
  )
})

test('员工后台 · 同一 MCP 调用从审批转为待核对时，执行授权不能代替核账确认', async (t) => {
  const { bridge } = await bridgeFor(t)
  const local = bridge.fetch
  const job = {
    id: 'order',
    root: 'order',
    owner: 'editor',
    team: ['editor'],
    engine: 'model',
    goal: '核对摘录',
    phase: 'approval',
    attempts: 1,
    limit: 6,
    history: [],
    created: 1,
    usage: { input: 1, output: 1, unknown: 0 },
    pending: {
      id: 'call',
      name: 'mcp_check',
      args: {},
      destination: { origin: 'http://127.0.0.1', label: '本机工具', tool: 'check' },
    },
  }
  const decisions = []
  bridge.fetch = async (url, opts) => {
    const cmd = runtimeCommand(url, opts)
    if (!cmd) return local(url, opts)
    // Read-only queries are not decisions. The desk also polls work status.
    if (cmd.op !== 'read' && cmd.op !== 'workStatus') decisions.push(cmd.op)
    if (cmd.op === 'confirm' && cmd.allow) {
      job.phase = 'uncertain'
      delete job.pending.destination
    }
    return Response.json({
      version: 1,
      source: 'harness',
      action: cmd.op,
      receipt: { employees: [], sessions: [], tasks: [job] },
    })
  }
  const { ui, press, panel, until } = await enter(t, bridge)
  await press('进入员工后台')
  await until(() => panel().textContent.includes('请核对本次 MCP 操作'))
  const box = () => panel().querySelector('.hr-warn input[type=checkbox]')
  box().click()
  await wait()
  await press('确认执行一次')
  await until(() => panel().textContent.includes('核对并结束'))
  assert.equal(box().checked, false)
  assert.equal(ui.btn('核对并结束').disabled, true)
  assert.deepEqual(decisions, ['confirm'])
  box().click()
  await wait()
  assert.equal(ui.btn('核对并结束').disabled, false)
})

test('员工后台 · 空决策且无计量的模型回复在任务和预算账本同时待核对', async (t) => {
  let calls = 0
  const { bridge, harness, duty, settings } = await bridgeFor(t, async () => {
    calls++
    return Response.json({ choices: [] })
  })
  const scope = { client: bridge.client, company: 'bookshop' }
  duty.request({ ...scope, action: 'limit', target: '', calls: 2, usd: null })
  const order = {
    ...scope,
    op: 'submit',
    approved: true,
    id: 'empty',
    owner: 'editor',
    engine: 'model',
    limit: 2,
    goal: '复核人数',
    source: '36 人',
    grants: [],
    employees: [
      {
        id: 'editor',
        name: '小唐',
        role: '编辑',
        profile: { model: '', system: '', tools: ['draft_markdown'] },
      },
    ],
    routes: [
      {
        owner: 'editor',
        model: settings.model,
        alias: settings.model,
        destination: new URL(settings.endpoint).origin,
      },
    ],
  }
  await harness.request(order)
  for (let n = 0; n < 100; n++) {
    const { tasks: [task] } = await harness.request({ ...scope, op: 'read' })
    if (!['queued', 'thinking'].includes(task.phase)) break
    await wait()
  }
  const { tasks: [job] } = await harness.request(order)
  assert.equal(job.phase, 'uncertain')
  assert.equal(job.usage.unknown, 1)
  assert.equal(job.pending.name, 'model')
  const ledger = duty.request({ ...scope, action: 'sync' })
  assert.deepEqual(ledger.jobs.map((j) => j.status), ['uncertain'])
  assert.equal(ledger.totals.used, 1)
  assert.equal(calls, 1)
})

test('M78 HTTP 返工查稿后求助，补料续办不携带旧稿，验收不增加费用', async (t) => {
  const seen = []
  const { bridge, calls, duty, harness } = await bridgeFor(t, async (_, { body }) => {
    const input = JSON.parse(JSON.parse(body).messages.at(-1).content)
    seen.push(input)
    if (input.feedback) {
      if (!input.history.length) return call('read_previous_draft')
      if (input.history.some((e) => e.text === '旧稿暂定周三'))
        return call('help', { text: '缺少盖章日期，请补料。' })
    }
    if (input.workState.revisedSource) {
      if (!input.history.length) return call('read_source')
      if (input.history.some((e) => e.text.includes('周五')))
        return call('finish', { text: '已依据确认函更正为周五' })
    }
    return call('finish', { text: '旧稿暂定周三' })
  }, 8)
  const { ui, panel, press, field, edit, until } = await enter(t, bridge)
  async function authorize(action) {
    await until(() => field('授权本工作单') && !field('授权本工作单').disabled)
    field('授权本工作单').click()
    await wait()
    await press(action)
  }
  await edit(field('工作目标'), '核实日期')
  await authorize('授权并派工')
  await until(() => panel().textContent.includes('退回返工'))
  await press('退回返工')
  await edit(field('返工反馈'), '核实最终日期再交付')
  field('允许负责人按需查阅旧稿').click()
  await wait()
  await authorize('授权并返工')
  await until(() => panel().textContent.includes('补充资料并续办'))
  await press('补充资料并续办')
  await edit(field('授权资料'), '确认函已盖章，日期为周五。')
  await authorize('授权并续办')
  await until(() => panel().textContent.includes('已依据确认函更正为周五'))
  await press('验收交稿')
  await press('确认验收')
  await until(() => ui.d.querySelector('.hr-tag')?.textContent === '已验收')
  const scope = { client: bridge.client, company: ui.company().id }
  const { tasks, sessions } = await harness.request({ ...scope, op: 'read' })
  const [first, revision, final] = tasks
  assert.equal(first.review.successor, revision.id)
  assert.equal(revision.continuedBy, final.id)
  assert.equal(final.review.decision, 'accepted')
  assert.equal(sessions.length, 1)
  assert.ok(tasks.every((q) => q.session === sessions[0].id))
  assert.equal(calls.filter((c) => c.op === 'acceptDelivery').length, 1)
  assert.doesNotMatch(JSON.stringify(seen.slice(3)), /旧稿暂定|核实最终日期|盖章日期|read_previous_draft/)
  assert.equal(seen.length, 5)
  assert.equal(duty.request({ ...scope, action: 'sync' }).totals.used, 5)
})

test('M79 HTTP 员工提炼后由用户独立确认，下一单同一会话自主查阅，关闭后不传', async (t) => {
  const title = '文案格式'
  const text = '用日期开头，简要说明开放安排。'
  const seen = []
  const { bridge, calls, harness, duty } = await bridgeFor(t, async (_, { body }) => {
    const input = JSON.parse(JSON.parse(body).messages.at(-1).content)
    seen.push(input)
    if (input.goal === '制定宣传习惯') {
      if (!input.history.length) return call('propose_experience', { text })
      return call('finish', { text: '初次文案交付' })
    }
    if (!input.memoryIndex?.includes(title)) return call('finish', { text: '不引用历史的独立交稿' })
    if (!input.history.length) return call('recall_memory', { slot: 1 })
    if (input.history.some((e) => e.name === 'recall_memory' && e.text === text))
      return call('finish', { text: '周六，书店延时开放。' })
    return call('help', { text: '需确认格式' })
  }, 8)
  const { ui, panel, field, press, edit, until } = await enter(t, bridge)
  const set = async (label, value) => {
    const el = field(label)
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, value)
    el.dispatchEvent(new ui.w.Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }))
    await wait()
  }
  const submit = async (goal) => {
    await edit(field('工作目标'), goal)
    await until(() => !field('授权本工作单').disabled)
    field('授权本工作单').click()
    await wait()
    await press('授权并派工')
  }
  await submit('制定宣传习惯')
  await until(() => panel().textContent.includes('初次文案交付'))
  await press('进入员工会话')
  await press('查看长期记忆')
  await until(() => panel().textContent.includes('暂无已确认的长期记忆'))
  await press('新增记忆')
  await set('记忆来源', calls.find((d) => d.op === 'submit').id)
  await press('填入员工提议')
  assert.equal(field('记忆摘要').value, text)
  await set('记忆标题', title)
  await press('核对记忆')
  assert.equal(calls.some((d) => d.op === 'saveMemory'), false)
  await press('确认保存记忆')
  await until(() => panel().textContent.includes('已保存长期记忆'))
  await press('进入自主派工')
  await until(() => field('本单长期记忆')?.textContent.includes(title))
  await submit('发布周六书店延时开放通知')
  await until(() => panel().textContent.includes('周六，书店延时开放。'))
  await press('进入自主派工')
  await until(() => field('本单长期记忆')?.textContent.includes(title))
  const enabled = field('本单长期记忆').querySelector('input[type="checkbox"]')
  assert.ok(enabled.checked)
  enabled.click()
  await wait()
  await submit('换一个场景写独立文案')
  await until(() => panel().textContent.includes('不引用历史的独立交稿'))
  const [first, second, third] = calls.filter((d) => d.op === 'submit')
  assert.equal(first.memories, undefined)
  assert.equal(second.memories.length, 1)
  assert.equal(third.memories, undefined)
  assert.ok(!JSON.stringify(second).includes(text))
  assert.deepEqual(seen[2].memoryIndex, [title])
  assert.ok(!JSON.stringify(seen[2]).includes(text))
  assert.equal(seen[4].memoryIndex, undefined)
  const scope = { client: bridge.client, company: ui.company().id }
  const board = await harness.request({ ...scope, op: 'read' })
  assert.equal(board.sessions.length, 1)
  assert.ok(board.tasks.every((job) => job.session === board.sessions[0].id))
  assert.deepEqual(board.tasks[1].memoryOwners, [first.owner])
  assert.ok(!JSON.stringify(board.tasks[1]).includes(text))
  assert.equal(duty.request({ ...scope, action: 'sync' }).totals.used, 5)
})
