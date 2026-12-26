import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  sendMessage,
  planChildId,
  deliverReply,
  messageTools,
} from '../backend/dist/modules/employees/application/messages.js'
import { planState } from '../backend/dist/modules/employees/application/plan-work.js'
import { consume } from '../backend/dist/modules/employees/domain/turns.js'

const name = 'plan_work'
const seats = { part: '名额', to: 'b', text: '核实预约名额' }
const time = { part: '时间', to: 'c', text: '确认开放时间' }
const draft = (base = 0, requests = [seats, time], id = 'call-' + base) => ({
  name,
  id,
  args: { base, requests, reason: base ? '根据反馈调整分工' : '分头核实两项安排' },
})
function office() {
  const team = ['lead', 'b', 'c', 'd', 'e']
  return {
    company: 'shop',
    sessions: [],
    employees: team.map((id) => ({
      id,
      name: '员工' + id,
      role: '编辑',
      profile: { model: '', tools: ['draft_markdown', 'build_brief'] },
    })),
    tasks: [
      {
        id: 'day',
        root: 'day',
        owner: 'lead',
        engine: 'model',
        team,
        source: '预约名额为 36 个，下午两点开放。',
        phase: 'queued',
        updated: 1,
        attempts: 0,
        limit: 24,
        history: [],
      },
    ],
  }
}
const send = (state, call = draft()) => sendMessage(state, state.tasks[0], call, 2)
const tool = (state, task = state.tasks[0]) => messageTools(state, task).find((t) => t.name === name)
function finish(state, index, result, phase = 'done') {
  const child = state.tasks[index]
  Object.assign(child, { phase, result, attempts: 1 })
  assert.equal(deliverReply(state, child, 2), true)
}

test('M74 通信 · 仅根单可拆解，工具目录与发送分别核对模式、权限和剩余轮次', () => {
  const state = office()
  const [root] = state.tasks
  assert.equal(planState(root).version, 0)
  root.engine = 'local'
  root.parallelReviews = true
  assert.equal(tool(state), undefined)
  assert.throws(() => send(state))
  root.parallelReviews = false
  root.negotiation = true
  root.limit = 3
  assert.equal(tool(state), undefined)
  assert.throws(() => send(state), /无法继续拆分/)
  root.limit = 4
  const descriptor = tool(state)
  assert.deepEqual(descriptor.parameters.properties.base.enum, [0])
  assert.equal(descriptor.parameters.properties.requests.minItems, 2)
  assert.equal(descriptor.parameters.properties.requests.items.additionalProperties, false)
  assert.ok(consume(state, root))
  assert.deepEqual(tool(state), descriptor)
  root.pending = draft()
  assert.throws(
    () => send(state, draft(0, [seats, time, { part: '甲', to: 'd', text: '甲' }])),
    /无法继续拆分/,
  )
  state.employees[2].profile.tools = []
  assert.throws(() => send(state), /权限/)
  assert.equal(state.tasks.length, 1)
  state.employees[2].profile.tools = ['build_brief']
  send(state)
  assert.equal(tool(state), undefined)
  const child = state.tasks[1]
  child.negotiation = true
  assert.equal(tool(state, child), undefined)
  assert.throws(() => sendMessage(state, child, draft(0, [time, { ...seats, to: 'd' }])))
  assert.equal(state.tasks.length, 3)
})

test('M74 通信 · 字段、版本、同事和分项任一无效都不留下部分计划', () => {
  const state = office()
  const before = structuredClone(state)
  const { args } = draft()
  for (const invalid of [
    { ...args, owner: 'b' },
    { ...args, base: '0' },
    { ...args, base: 1 },
    { ...args, base: -1 },
    { ...args, reason: ' ' },
    { ...args, reason: 'x'.repeat(401) },
    { ...args, requests: [seats] },
    { ...args, requests: Array(5).fill(seats) },
    ...[
      null,
      { ...time, approved: true },
      { ...time, part: seats.part },
      { ...time, part: ' 时间' },
      { ...time, part: '周六\n下午' },
      { ...time, part: 'x'.repeat(49) },
      { ...time, to: seats.to },
      { ...time, to: 'lead' },
      { ...time, to: 'outside' },
      { ...time, text: ' ' },
      { ...time, text: 'x'.repeat(1201) },
    ].map((item) => ({ ...args, requests: [seats, item] })),
  ]) {
    assert.throws(() => send(state, { ...draft(), args: invalid }))
  }
  assert.deepEqual(state, before)
})

test('M74 通信 · 根单单独留存依据，子单仅接收本项，同号重放不能修改计划', () => {
  const state = office()
  const call = draft(0, [
    { ...seats, part: '__proto__' },
    { ...time, part: 'constructor' },
  ])
  const receipt = send(state, call)
  const [root, first, second] = state.tasks
  assert.deepEqual(
    root.history.map((e) => e.type),
    ['plan', 'sent', 'sent'],
  )
  assert.equal(root.history[0].text, call.args.reason)
  assert.equal(root.history[1].batchSize, 2)
  assert.equal(first.id, planChildId(state, root, call.id, 'b'))
  assert.match(first.goal, /__proto__.*\n核实预约名额/)
  assert.match(second.goal, /constructor.*\n确认开放时间/)
  assert.doesNotMatch(JSON.stringify(first), /分头核实|确认开放时间|constructor/)
  assert.doesNotMatch(JSON.stringify(second), /分头核实|预约名额的要求|核实预约名额|__proto__/)
  const snapshot = structuredClone(state)
  assert.equal(send(state, call), receipt)
  const [a, b] = call.args.requests
  for (const changes of [
    { reason: '另一项依据' },
    { base: 1 },
    { requests: [b, a] },
    { requests: [a, { ...b, part: '地点' }] },
    { requests: [a, { ...b, text: '另一项要求' }] },
  ])
    assert.throws(() => send(state, { ...call, args: { ...call.args, ...changes } }), /其他请求/)
  assert.deepEqual(state, snapshot)
  finish(state, 1, '已核对')
  assert.equal(planState(root).parts.get('__proto__').reply.outcome, 'done')
  assert.equal(planState(root).parts.get('constructor').reply, undefined)
})

test('M74 通信 · 逆序求助后仅重派争议项，未改项仍有效，新增和改派共用三版四项上限', () => {
  const state = office()
  const [root] = state.tasks
  send(state)
  finish(state, 2, '下午两点')
  assert.equal(root.phase, 'waiting')
  assert.equal(deliverReply(state, state.tasks[2]), false)
  assert.equal(planState(root).complete, false)
  assert.throws(() => send(state, draft(1, [seats])))
  finish(state, 1, '名额有冲突，建议核对修订稿', 'help')
  assert.equal(root.phase, 'queued')
  assert.match(planState(root).parts.get('名额').reply.text, /需要帮助.*建议核对/)
  const revision = draft(1, [{ ...seats, to: 'd', text: '请查修订稿' }])
  assert.deepEqual(tool(state).parameters.properties.base.enum, [1])
  assert.equal(tool(state).parameters.properties.requests.minItems, 1)
  assert.throws(() => send(state, draft(0, [seats, time], 'stale')), /版本/)
  send(state, revision)
  assert.equal(state.tasks.length, 4)
  assert.equal(deliverReply(state, state.tasks[1]), false)
  assert.equal(planState(root).parts.get('名额').reply, undefined)
  assert.doesNotMatch(JSON.stringify(state.tasks[3]), /根据反馈|建议核对|时间/)
  finish(state, 3, '36 个')
  const additions = [
    { part: '地点', to: 'b', text: '请复查场地' },
    { part: '报名', to: 'e', text: '整理报名安排' },
  ]
  assert.throws(
    () => send(state, draft(2, [...additions, { part: '餐饮', to: 'c', text: '饮水' }])),
    /四项/,
  )
  send(state, draft(2, [...additions, { ...seats, to: 'd' }]))
  finish(state, 6, '确认 36 个')
  finish(state, 4, '书店')
  finish(state, 5, '线上预约')
  const plan = planState(root)
  assert.equal(plan.complete, true)
  assert.equal(plan.version, 3)
  assert.equal(plan.parts.size, 4)
  assert.equal(plan.parts.get('时间').reply.text, '下午两点')
  assert.equal(plan.parts.get('名额').reply.text, '确认 36 个')
  assert.equal(tool(state), undefined)
  assert.throws(() => send(state, draft(3, [time])))
  send(state, revision)
  assert.equal(state.tasks.length, 7)
})

test('M74 通信 · 断点恢复核对新旧版本的收发归属，拒绝伪造回信和缺失事件', () => {
  const state = office()
  send(state)
  finish(state, 1, '待核对', 'help')
  finish(state, 2, '下午两点')
  send(state, draft(1))
  finish(state, 4, '已停止', 'stopped')
  const resumed = JSON.parse(JSON.stringify(state))
  const root = resumed.tasks[0]
  assert.equal(planState(root).parts.get('时间').reply.outcome, 'stopped')
  for (const alter of [
    (events) => {
      events[0].version = 2
    },
    (events) => {
      events[1].batchSize = 3
    },
    (events) => {
      events[3].peer = 'd'
    },
    (events) => {
      events.splice(4, 1)
    },
    (events) => {
      events[5].call = events[0].call
    },
    (events) => {
      events[6].part = events[7].part
    },
    (events) => {
      events[8].part = '名额'
    },
    (events) => {
      events[8].outcome = 'approved'
    },
    (events) => {
      events.push({ ...events[8] })
    },
  ]) {
    const damaged = structuredClone(root)
    alter(damaged.history)
    assert.equal(planState(damaged), null)
  }
  const stale = structuredClone(resumed)
  Object.assign(stale.tasks[3], { phase: 'done', result: '错误内容' })
  stale.tasks[3].history[0].version = 1
  assert.equal(deliverReply(stale, stale.tasks[3]), false)
  resumed.employees[1].profile.tools = []
  finish(resumed, 3, '不可转交的内容')
  assert.equal(root.phase, 'queued')
  assert.equal(planState(root).parts.get('名额').reply.outcome, 'withheld')
  assert.doesNotMatch(JSON.stringify(root), /不可转交的内容/)
})
