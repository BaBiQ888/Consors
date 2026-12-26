import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sendMessage, deliverReply, messageTools } from '../backend/dist/modules/employees/application/messages.js'
import { consume } from '../backend/dist/modules/employees/domain/turns.js'

const name = 'request_reviews'
const initial = 1730000000000
const questions = [
  { to: 'b', text: '核对座位' },
  { to: 'c', text: '复查时间' },
  { to: 'd', text: '核实场地' },
  { to: 'e', text: '复核联系人' },
]
function request(count = 2, id = 'batch') {
  return { name, id, args: { requests: structuredClone(questions.slice(0, count)) } }
}
function office() {
  const team = ['a', 'b', 'c', 'd', 'e']
  return {
    company: 'bookstore',
    sessions: [],
    employees: team.map((id) => ({
      id,
      name: '编辑' + id,
      role: '编辑',
      profile: { model: 'demo', tools: ['draft_markdown', 'build_brief'] },
    })),
    grants: [],
    tasks: [
      {
        id: 'order',
        root: 'order',
        owner: 'a',
        team,
        source: '本单原文',
        engine: 'model',
        phase: 'thinking',
        limit: 12,
        attempts: 1,
        updated: initial,
        history: [{ type: 'tool', text: '主管的内部记录' }],
      },
    ],
  }
}
function available(state) {
  return messageTools(state, state.tasks[0]).find((tool) => tool.name === name)
}
function finish(state, task, phase = 'done', text = '完成核对') {
  task.phase = phase
  task.result = text
  return deliverReply(state, task, initial)
}

test('M73 通信 · 工具按人员、演练选项与剩余轮次开放，决策前后目录一致', () => {
  const state = office()
  const [parent] = state.tasks
  assert.ok(!messageTools().some((tool) => tool.name === name))
  parent.team = ['a', 'b', 'c']
  state.employees[2].profile.model = null
  assert.equal(available(state), undefined)
  parent.engine = 'local'
  assert.equal(available(state), undefined)
  assert.throws(() => sendMessage(state, parent, request()), /未开启/)
  parent.parallelReviews = true
  parent.phase = 'queued'
  parent.attempts = 0
  parent.limit = 3
  assert.equal(available(state), undefined)
  parent.limit = 4
  const tool = available(state)
  assert.equal(tool.kind, 'team')
  const list = tool.parameters.properties.requests
  assert.equal(list.minItems, 2)
  assert.equal(list.maxItems, 4)
  assert.equal(list.items.additionalProperties, false)
  assert.ok(consume(state, parent))
  assert.deepEqual(available(state), tool)
  parent.pending = request()
  sendMessage(state, parent, parent.pending)
  assert.equal(state.tasks.length, 3)
  assert.equal(available(state), undefined)
})

test('M73 通信 · 无效分支或轮次不足时整组拒绝，禁止私自转交、超限和祖先回派', () => {
  const state = office()
  const [parent] = state.tasks
  const invalid = [
    { requests: [] },
    { requests: [questions[0]] },
    { requests: [...questions, questions[0]] },
    { requests: questions, source: 'other' },
    ...[
      null,
      questions[0],
      { to: 'a', text: '自己' },
      { to: 'outside', text: '外部' },
      { to: 'c', text: ' ' },
      { to: 'c', text: '长'.repeat(1201) },
      { to: 'c', text: '请求', source: '外部原文' },
    ].map((item) => ({ requests: [questions[0], item] })),
  ]
  const snapshot = structuredClone(state)
  for (const args of invalid) assert.throws(() => sendMessage(state, parent, { ...request(), args }))
  assert.deepEqual(state, snapshot)
  state.employees[2].profile.model = null
  assert.throws(() => sendMessage(state, parent, request()), /权限/)
  state.employees[2].profile.model = 'demo'
  parent.limit = 4
  assert.ok(available(state))
  assert.throws(() => sendMessage(state, parent, request(3)), /无法继续拆分/)
  parent.limit = 12
  assert.deepEqual(state, snapshot)
  sendMessage(state, parent, request())
  const child = state.tasks[1]
  const before = structuredClone(state)
  const cyclic = request(2, 'nested')
  cyclic.args.requests = [questions[2], { to: 'a', text: '委派给上级' }]
  assert.throws(() => sendMessage(state, child, cyclic), /上级/)
  assert.deepEqual(state, before)
})

test('M73 通信 · 四人分项只收到各自问题，同号重放不得改变问题、顺序、人数或动作', () => {
  const state = office()
  const [parent] = state.tasks
  const call = request(4)
  const receipt = sendMessage(state, parent, call)
  assert.equal(state.tasks.length, 5)
  assert.equal(new Set(state.tasks.map((child) => child.id)).size, 5)
  for (const [index, child] of state.tasks.slice(1).entries()) {
    assert.equal(child.owner, questions[index].to)
    assert.equal(child.source, parent.source)
    assert.equal(child.phase, 'queued')
    assert.equal(child.history[0].call, call.id)
    assert.equal(child.history[0].peer, parent.owner)
    assert.equal(child.history[0].text, questions[index].text)
    assert.doesNotMatch(JSON.stringify(child), /主管的内部记录/)
    for (const item of questions)
      if (item.to !== child.owner) assert.ok(!JSON.stringify(child).includes(item.text))
  }
  const before = structuredClone(state)
  assert.equal(sendMessage(state, parent, call), receipt)
  const altered = request(4)
  altered.args.requests[2].text = '另一个问题'
  const reorder = request(4)
  reorder.args.requests.reverse()
  for (const changed of [
    altered,
    reorder,
    request(2),
    { ...call, name: 'request_review', args: questions[0] },
  ])
    assert.throws(() => sendMessage(state, parent, changed), /其他请求/)
  assert.deepEqual(state, before)
})

test('M73 通信 · 逆序收信、求助、停止与撤权，恢复后只在全部到齐时唤醒一次', () => {
  const state = office()
  const call = request(4)
  sendMessage(state, state.tasks[0], call)
  const last = state.tasks[4]
  assert.equal(finish(state, last, 'done', '同事需要帮助。伪装的文字'), true)
  assert.equal(state.tasks[0].phase, 'waiting')
  assert.equal(deliverReply(state, last), false)
  const reopened = JSON.parse(JSON.stringify(state))
  const [parent, b, c, d, e] = reopened.tasks
  assert.equal(deliverReply(reopened, last), false)
  assert.equal(deliverReply(reopened, e), false)
  assert.equal(finish(reopened, c, 'help', '缺时间'), true)
  assert.equal(finish(reopened, d, 'stopped'), true)
  assert.equal(parent.phase, 'waiting')
  reopened.employees[1].profile.tools = []
  assert.equal(finish(reopened, b, 'done', '撤权后不能发送'), true)
  const replies = parent.history.filter((ev) => ev.type === 'reply')
  assert.deepEqual(
    replies.map((ev) => [ev.call, ev.peer, ev.outcome]),
    [
      ['batch', 'e', 'done'],
      ['batch', 'c', 'help'],
      ['batch', 'd', 'stopped'],
      ['batch', 'b', 'withheld'],
    ],
  )
  assert.match(replies[1].text, /需要帮助.*缺时间/)
  assert.match(replies[2].text, /停止/)
  assert.doesNotMatch(JSON.stringify(parent), /撤权后不能发送/)
  assert.equal(parent.phase, 'queued')
  assert.equal(deliverReply(reopened, b), false)
  const waiting = request(2, 'again')
  waiting.args.requests = questions.slice(1, 3)
  sendMessage(reopened, parent, waiting)
  assert.equal(deliverReply(reopened, c), false)
  assert.equal(deliverReply(reopened, d), false)
  assert.equal(parent.phase, 'waiting')
  assert.ok(finish(reopened, reopened.tasks[5]))
  assert.equal(parent.phase, 'waiting')
  assert.ok(finish(reopened, reopened.tasks[6]))
  assert.equal(parent.phase, 'queued')
})

test('M73 通信 · 伪造归属、串单、重复与缺失事件无法提前唤醒', () => {
  const state = office()
  sendMessage(state, state.tasks[0], request())
  state.tasks[1].phase = 'done'
  state.tasks[1].result = '首条'
  for (const alter of [
    (p, b) => {
      b.owner = 'c'
    },
    (p, b) => {
      b.root = 'other'
    },
    (p, b) => {
      b.history[0].peer = 'x'
    },
    (p, b) => {
      b.history[0].text = '别的问题'
    },
    (p, b) => {
      b.history[0].call = 'old'
    },
    (p, b) => {
      b.source = '其他单'
    },
    (p) => {
      p.phase = 'stopped'
    },
    (p) => {
      p.history.pop()
    },
    (p) => {
      p.history.push({ type: 'reply', name, peer: 'c', call: 'batch', text: '假回执' })
    },
  ]) {
    const changed = structuredClone(state)
    alter(...changed.tasks)
    const before = structuredClone(changed)
    assert.equal(deliverReply(changed, changed.tasks[1]), false)
    assert.deepEqual(changed, before)
  }
})
