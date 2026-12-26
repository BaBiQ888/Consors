import assert from 'node:assert/strict'
import { test } from 'node:test'
import { config } from '../backend/dist/http/gateway.js'
import { fixture, people } from './work-order-fixture.mjs'
import { load } from './load.mjs'
import { setTimeout as nextTurn } from 'node:timers/promises'
import { createEmployeeScheduler } from '../backend/dist/modules/employees/application/scheduler.js'
import { executeTool, grantedTools, validateToolArguments } from '../backend/dist/modules/employees/application/tools.js'
import { decideTurn } from '../backend/dist/modules/employees/application/planner.js'
import { openEmployeeRepository, recordTurnUsage } from '../backend/dist/modules/employees/application/recovery.js'
import { sendMessage, deliverReply, messageTools } from '../backend/dist/modules/employees/application/messages.js'

const stamp = 1700000000000
const profile = {
  model: 'private-route',
  system: '私有岗位提示词',
  tools: ['draft_markdown', 'build_brief'],
}

function order(id = 'order', team = ['a', 'b', 'c']) {
  return {
    id,
    root: id,
    owner: team[0],
    goal: '准备简报',
    source: '仅供 ' + id + ' 的授权原文',
    team,
    engine: 'model',
    phase: 'thinking',
    limit: 12,
    created: stamp,
    updated: stamp,
    attempts: 1,
    session: 'personal-' + team[0],
    usage: { input: 12, output: 10, unknown: 0 },
    result: '',
    history: [{ type: 'tool', name: 'load_skill', text: '原作者的工具记录', at: stamp }],
  }
}
function company(...orders) {
  return {
    company: 'press',
    employees: ['a', 'b', 'c', 'd', 'e', 'f'].map((id, i) => ({
      id,
      name: ['林夏', '小满', '阿禾', '小严', '小梅', '小佟'][i],
      role: '编辑',
      profile: structuredClone(profile),
    })),
    sessions: [{ id: 'personal-a', owner: 'a', turns: 1, created: stamp, updated: stamp }],
    grants: [
      {
        id: 'g1',
        owners: ['b'],
        kind: 'skill',
        item: { name: '核查数据', body: '未获准的技能正文' },
      },
      { id: 'g2', owners: ['d'], kind: 'plugin', item: { name: '其他团队插件' } },
    ],
    tasks: orders.length ? orders : [order()],
  }
}

function request(to = 'b', id = 'call-1', name = 'request_review', text = '请核对预约数字。') {
  return { id, name, args: { to, text } }
}
function members(state, task) {
  return JSON.parse(sendMessage(state, task, { id: 'roster', name: 'list_employees', args: {} }))
}
function finish(task, result = '确认开放 36 席。', phase = 'done') {
  task.phase = phase
  task.result = result
}

test('M70 · 查阅工具与授权名册不泄露未选人员、模型设置、资料或技能正文', () => {
  const tools = messageTools()
  assert.deepEqual(
    tools.map((t) => t.name),
    ['list_employees', 'request_review', 'delegate_task', 'send_message'],
  )
  assert.ok(tools.every((t) => t.kind === 'team' && t.parameters.additionalProperties === false))
  tools[1].parameters.properties.to.type = 'null'
  assert.equal(messageTools()[1].parameters.properties.to.type, 'string')
  const state = company()
  state.employees[2].profile.model = null
  state.employees.reverse()
  const snapshot = structuredClone(state)
  const list = members(state, state.tasks[0])
  assert.deepEqual(
    list.map((s) => s.id),
    ['a', 'b', 'c'],
  )
  assert.deepEqual(
    list.map((s) => s.available),
    [false, true, false],
  )
  assert.ok(list[1].capabilities.includes('核查数据'))
  assert.doesNotMatch(
    JSON.stringify(list),
    /未获准|授权原文|其他团队插件|private-route|私有岗位|小严/,
  )
  assert.deepEqual(state, snapshot)
  state.tasks[0].engine = 'local'
  assert.equal(members(state, state.tasks[0])[2].available, true)
})

test('M70 · 复核、分工、讨论只投递授权原文与明确的请求，回复后唤醒发件任务', () => {
  for (const name of ['request_review', 'delegate_task', 'send_message']) {
    const state = company()
    const [parent] = state.tasks
    const call = request('b', 'first', name)
    parent.pending = call
    const sessions = structuredClone(state.sessions)
    assert.match(sendMessage(state, parent, call, stamp + 5), /送达/)
    assert.equal(parent.phase, 'waiting')
    const child = state.tasks[1]
    assert.equal(child.phase, 'queued')
    assert.equal(child.parent, parent.id)
    assert.equal(child.root, parent.root)
    assert.equal(child.limit, parent.limit)
    assert.equal(child.engine, parent.engine)
    assert.deepEqual(child.team, parent.team)
    assert.notEqual(child.team, parent.team)
    assert.equal(child.source, parent.source)
    assert.ok(child.goal.includes(call.args.text))
    assert.deepEqual(child.usage, { input: 0, output: 0, unknown: 0 })
    assert.equal(child.attempts, 0)
    assert.deepEqual(state.sessions, sessions)
    assert.doesNotMatch(
      JSON.stringify(child),
      /personal-a|私有岗位|原作者|private-route|待确认的密钥/,
    )
    assert.equal(parent.history.at(-1).peer, 'b')
    assert.equal(child.history[0].peer, 'a')
    assert.equal(deliverReply(state, child), false)
    finish(child)
    assert.equal(deliverReply(state, child, stamp + 3), true)
    assert.equal(parent.phase, 'queued')
    assert.deepEqual(parent.history.at(-1), {
      type: 'reply',
      name,
      peer: 'b',
      call: 'first',
      at: stamp + 5,
      text: child.result,
    })
    assert.equal(parent.result, '')
  }
})

test('M70 · 存档往返后重复投递、重复回复、过期回复都无法覆盖新请求', () => {
  const initial = company()
  const call = request()
  const receipt = sendMessage(initial, initial.tasks[0], call)
  const state = JSON.parse(JSON.stringify(initial))
  const [parent, child] = state.tasks
  const waiting = structuredClone(state)
  assert.equal(sendMessage(state, parent, call), receipt)
  assert.throws(() => sendMessage(state, parent, request('c')), /其他请求/)
  assert.throws(
    () => sendMessage(state, parent, request('b', 'call-1', 'request_review', '另一项请求')),
    /其他请求/,
  )
  assert.deepEqual(state, waiting)
  finish(child)
  assert.equal(deliverReply(state, child), true)
  assert.equal(deliverReply(state, child), false)
  assert.equal(sendMessage(state, parent, call), receipt)
  assert.equal(state.tasks.length, 2)
  assert.equal(parent.phase, 'queued')
  sendMessage(state, parent, request('b', 'next'))
  const next = state.tasks[2]
  assert.equal(deliverReply(state, child), false)
  assert.equal(parent.phase, 'waiting')
  assert.notEqual(child.id, next.id)
  finish(next, '改为 32 席。')
  assert.equal(deliverReply(state, next), true)
  assert.deepEqual(
    parent.history.filter((e) => e.type === 'reply').map((e) => e.call),
    ['call-1', 'next'],
  )
})

test('M70 · 两个项目使用相同调用编号并向同一同事求助，逆序回复分别回到原单', () => {
  const one = order('one')
  const two = order('two')
  const state = company(one, two)
  for (const root of [one, two]) sendMessage(state, root, request())
  const [, , first, second] = state.tasks
  assert.notEqual(first.id, second.id)
  assert.equal(first.source, one.source)
  assert.equal(second.source, two.source)
  finish(first, '来自第一单')
  finish(second, '来自第二单')
  assert.equal(deliverReply(state, second), true)
  assert.equal(one.phase, 'waiting')
  assert.equal(deliverReply(state, first), true)
  assert.equal(one.history.at(-1).text, '来自第一单')
  assert.equal(two.history.at(-1).text, '来自第二单')
  assert.doesNotMatch(JSON.stringify(one), /来自第二单/)
})

test('M70 · 多级转交拒绝自派、循环、越级回信和第五跳，逐级回复保持原任务链', () => {
  const state = company(order('one', ['a', 'b', 'c', 'd', 'e', 'f']))
  for (const [i, id] of ['b', 'c', 'd', 'e'].entries()) {
    const task = state.tasks[i]
    assert.throws(() => sendMessage(state, task, request('a', 'no')), /上级/)
    assert.throws(() => sendMessage(state, task, request(task.owner, 'no')), /自己/)
    sendMessage(state, task, request(id, 'call-' + i, 'delegate_task'))
    assert.equal(task.phase, 'waiting')
  }
  const last = state.tasks.at(-1)
  assert.ok(members(state, last).every((m) => !m.available))
  assert.throws(() => sendMessage(state, last, request('f', 'extra')), /层数/)
  finish(last)
  const original = last.parent
  last.parent = 'one'
  assert.equal(deliverReply(state, last), false)
  last.parent = original
  for (let i = 4; i > 0; i--) {
    finish(state.tasks[i])
    assert.equal(deliverReply(state, state.tasks[i]), true)
    assert.equal(state.tasks[i - 1].phase, 'queued')
  }
})

test('M70 · 拒绝非团队、已撤销、过量或含私自指定材料的消息，状态不变', () => {
  const state = company()
  const [parent] = state.tasks
  state.employees[2].profile.tools = []
  const invalid = [
    request('d'),
    request('c'),
    request('missing'),
    request('b', 'x', 'toString'),
    request('b', 'x', 'send_message', ' '),
    request('b', 'x', 'send_message', '🙂'.repeat(1200)),
    request('b', 'x', 'send_message', '藏\u202e字'),
    { id: 'x', name: 'list_employees', args: { project: 'other' } },
    { id: 'x', name: 'request_review', args: { to: 'b', text: '检查', source: 'other' } },
    { id: 'x', name: 'send_message', args: { to: 'b', text: '检查', team: ['a', 'b', 'd'] } },
  ]
  const original = structuredClone(state)
  for (const call of invalid) assert.throws(() => sendMessage(state, parent, call))
  assert.throws(() => sendMessage(state, structuredClone(parent), request()))
  assert.deepEqual(state, original)
  parent.limit = 1
  assert.throws(() => sendMessage(state, parent, request()), /上限/)
  assert.equal(state.tasks.length, 1)
  state.employees[0].profile.model = null
  assert.throws(() => members(state, parent), /权限/)
})

test('M70 · 拒绝过期对象、跨根、变更授权或终止后的回复', () => {
  for (const mutate of [
    (p, c) => {
      c.root = 'other'
    },
    (p, c) => {
      c.owner = 'c'
    },
    (p, c) => {
      c.team.push('d')
    },
    (p, c) => {
      c.source = 'another'
    },
    (p, c) => {
      c.history[0].call = 'different'
    },
    (p, c) => {
      c.engine = 'local'
    },
    (p) => {
      p.phase = 'stopped'
    },
  ]) {
    const state = company()
    const [parent] = state.tasks
    sendMessage(state, parent, request())
    const child = state.tasks[1]
    finish(child)
    assert.equal(deliverReply(state, structuredClone(child)), false)
    mutate(parent, child)
    const snapshot = structuredClone(state)
    assert.equal(deliverReply(state, child), false)
    assert.deepEqual(state, snapshot)
  }
})

test('M70 · 同事求助或中止均可唤醒上级，撤权后只反馈授权变化', () => {
  for (const phase of ['help', 'stopped', 'done']) {
    const state = company()
    const [parent] = state.tasks
    sendMessage(state, parent, request())
    const child = state.tasks[1]
    finish(child, '复核详情', phase)
    if (phase === 'done') state.employees[1].profile.tools = []
    assert.equal(deliverReply(state, child), true)
    assert.equal(parent.phase, 'queued')
    const text = parent.history.at(-1).text
    if (phase === 'done') {
      assert.match(text, /权限已变化/)
      assert.doesNotMatch(text, /复核详情/)
    } else assert.match(text, phase === 'help' ? /需要帮助/ : /停止任务/)
  }
})

test('M70 · 两份工作单使用同三名员工连续委派、讨论、查证和回信，只有三个会话', async (t) => {
  const key = JSON.stringify(['device', 'press'])
  const state = company(order('alpha'), order('bravo'))
  state.grants = []
  state.sessions = []
  state.employees = state.employees.slice(0, 3)
  for (const task of state.tasks) {
    delete task.session
    task.history = []
    task.phase = 'queued'
    task.attempts = 0
    task.usage = { input: 0, output: 0, unknown: 0 }
  }
  const store = openEmployeeRepository(':memory:')
  store.write(key, state)
  const settings = {
    model: profile.model,
    models: [profile.model],
    endpoint: 'http://127.0.0.1:1',
    local: true,
  }
  // Simulated model responses, production scheduler, tools, decision parser and ledger.
  const transport = async (_url, options) => {
    const { employee, history } = JSON.parse(JSON.parse(options.body).messages.at(-1).content)
    const last = history.at(-1)
    function action(name, args = {}) {
      return Response.json({
        usage: { prompt_tokens: 2, completion_tokens: 1 },
        choices: [
          {
            finish_reason: 'tool_calls',
            message: {
              role: 'assistant',
              tool_calls: [
                {
                  type: 'function',
                  function: { name, arguments: JSON.stringify(args) },
                },
              ],
            },
          },
        ],
      })
    }
    if (last?.type === 'reply' || last?.name === 'read_source')
      return action('finish', { text: last.text })
    if (employee === '阿禾') return action('read_source')
    if (last?.name !== 'list_employees') return action('list_employees')
    const lead = employee === '林夏'
    const peer = JSON.parse(last.text).find(
      (m) => m.available && m.name === (lead ? '小满' : '阿禾'),
    )
    return action(lead ? 'delegate_task' : 'send_message', {
      to: peer.id,
      text: lead ? '请核对材料。' : '请查原文。',
    })
  }
  const errors = []
  const runtime = createEmployeeScheduler({
    store,
    decide: (opts) => decideTurn({ ...opts, settings, transport }),
    tools: (s, task) => [...grantedTools(s, task), ...messageTools()],
    execute: executeTool,
    validate: validateToolArguments,
    interact: sendMessage,
    reply: deliverReply,
    charge: recordTurnUsage,
    onError: (e) => errors.push(e),
  })
  t.after(() => {
    runtime.close()
    store.close()
  })
  runtime.kick(key)
  for (
    let n = 0;
    n < 200 && !errors.length && store.read(key).tasks.some((s) => s.phase !== 'done');
    n++
  )
    // Two replies to the same employee pass through the real wake cooldown.
    await nextTurn(5)
  const { sessions, tasks } = store.read(key)
  assert.deepEqual(errors, [])
  assert.equal(tasks.length, 6)
  assert.equal(sessions.length, 3)
  for (const owner of ['a', 'b']) {
    const arrivals = tasks.filter((job) => job.owner === owner).map((job) => job.lastWake.at)
    assert.equal(arrivals.length, 2)
    assert.ok(Math.abs(arrivals[0] - arrivals[1]) >= 200)
  }
  for (const task of tasks) {
    assert.equal(task.phase, 'done')
    assert.equal(task.session, sessions.find((s) => s.owner === task.owner).id)
    assert.ok(task.result.includes(task.root))
    assert.ok(!task.result.includes(task.root === 'alpha' ? 'bravo' : 'alpha'))
    if (task.owner !== 'c') assert.equal(task.history.filter((e) => e.type === 'reply').length, 1)
  }
})

test('M70 · 同毫秒多级协作按各自的调用关联还原先后，不修改原始记录', async () => {
  const { workTimeline } = await load('frontend/modules/employees/hooks/harnessClient.ts')
  const s = company()
  const [parent] = s.tasks
  sendMessage(s, parent, request('b', 'shared'), stamp)
  const child = s.tasks[1]
  sendMessage(s, child, request('c', 'shared'), stamp)
  const nested = s.tasks[2]
  finish(nested, '核对完毕')
  deliverReply(s, nested, stamp)
  finish(child, '多级复核完成')
  deliverReply(s, child, stamp)
  const snapshot = structuredClone(s)
  const messages = workTimeline([...s.tasks].reverse())
    .filter((e) => e.call === 'shared')
    .map((e) => [e.owner, e.type])
  assert.deepEqual(messages, [
    ['a', 'sent'],
    ['b', 'received'],
    ['b', 'sent'],
    ['c', 'received'],
    ['b', 'reply'],
    ['a', 'reply'],
  ])
  assert.deepEqual(s, snapshot)
})

// Opt in to an isolated, already running loopback model. No saved routes or keys.
const localPort = process.env.CONSORS_TEST_LOCAL_MODEL_PORT
if (localPort) {
  test('M70 · 真实本机模型查看能力后选择复核人，沿原会话交稿', { timeout: 360000 }, async (t) => {
    await t.test('第二位同事擅长数字核查', (sub) => verifyReview(sub, 'he'))
    await t.test('岗位和技能交换后改选第三位同事', (sub) => verifyReview(sub, 'yan'))
  })
}

async function verifyReview(t, expert) {
  assert.match(localPort, /^[1-9]\d{3,4}$/)
  assert.ok(Number(localPort) >= 1024 && Number(localPort) <= 65535)
  const origin = 'http://127.0.0.1:' + localPort
  const settings = config({ CONSORS_MODEL: 'private-route', CONSORS_BASE_URL: origin + '/v1' })
  const f = fixture(t, (url, options) => {
    assert.equal(url, origin + '/v1/chat/completions')
    return fetch(url, { ...options, redirect: 'error' })
  }, { settings })
  const employees = people.slice(0, 3).map((person, i) => ({
    ...person, role: i === 0 ? '公告撰稿人' : person.id === expert ? '数字核查员' : '美术设计师',
    profile: { ...person.profile, system: '成果是纯文稿。请依据资料用中文直接给出核实后的结论。' },
  }))
  const item = {
    type: 'skill', id: 'skill-numbers', name: '数字核查', about: '核对席位数字', body: '核对原文总数及分项。',
  }
  f.ledger({ action: 'limit', target: '', calls: 12, usd: null })
  await f.request({
    op: 'submit', id: 'exhibit', owner: 'lin', engine: 'model', approved: true, limit: 12,
    origin: { kind: 'team', id: 'exhibit', version: 'a'.repeat(64) },
    goal: '给开放日公告写一句话。需要先查明本单同事的能力，请一位擅长数字核查的同事独立复核总席位，收到回复后写明总席位数。',
    source: '开放日预约表（已批准）\n东厅 24 席，西厅 12 席，合计 36 席。',
    employees, grants: [{ kind: 'skill', id: 'skill:' + item.id, item, owners: [expert] }],
    routes: employees.map(({ id }) => ({
      owner: id, alias: settings.model, model: settings.model, destination: origin,
    })),
  })
  const end = Date.now() + 170000
  let board = await f.request()
  while (!['done', 'help', 'stopped'].includes(board.tasks[0].phase) && Date.now() < end) {
    await nextTurn(200)
    board = await f.request()
  }
  const { sessions, tasks } = board
  for (const task of tasks) {
    t.diagnostic(JSON.stringify({
      owner: task.owner, phase: task.phase, usage: task.usage,
      steps: task.history.map((e) => [e.type, e.name, e.peer]),
    }))
  }
  assert.equal(tasks.length, 2)
  assert.equal(sessions.length, 2)
  const [lead, reviewer] = tasks
  const lookup = lead.history.findIndex((e) => e.type === 'tool' && e.name === 'list_employees')
  const sent = lead.history.findIndex((e) => e.type === 'sent' && e.name === 'request_review')
  assert.ok(lookup >= 0 && sent > lookup)
  assert.equal(lead.history[sent].peer, expert)
  assert.equal(reviewer.owner, expert)
  assert.notEqual(lead.session, reviewer.session)
  assert.equal(lead.history.filter((e) => e.type === 'sent').length, 1)
  assert.equal(lead.history.filter((e) => e.type === 'reply' && e.peer === expert).length, 1)
  for (const task of tasks) {
    assert.equal(task.phase, 'done')
    assert.equal(task.session, sessions.find((s) => s.owner === task.owner).id)
    assert.ok(task.usage.input > 0 && task.usage.output > 0)
    assert.match(task.result, /36|三十六/)
  }
}
