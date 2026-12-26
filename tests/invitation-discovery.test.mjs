import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  discoveryTools,
  inspectTeam,
  visibleWork,
} from '../backend/dist/modules/employees/application/team-discovery.js'
import { sendMessage, deliverReply } from '../backend/dist/modules/employees/application/messages.js'

const call = { name: 'inspect_team', id: 'lookup', args: {} }
const empty = { active: 0, waiting: 0, done: 0, blocked: 0, stopped: 0 }

function office(size = 4) {
  const team = Array.from({ length: size }, (_, i) => 'person' + i)
  const task = {
    id: 'private-root',
    root: 'private-root',
    owner: team[0],
    team,
    engine: 'model',
    phase: 'queued',
    goal: '获准目标',
    source: '内部材料',
    limit: 24,
    attempts: 0,
    updated: 1,
    history: [{ type: 'create', at: 1, text: '已授权' }],
    grants: [{ owners: ['person1'], item: { name: '校对', body: '内部技能' } }],
  }
  return {
    company: 'local',
    employees: [...team, 'outsider'].map((id) => ({
      id,
      name: '员工' + id,
      role: '编辑',
      profile: { model: 'private-route', tools: ['draft_markdown'], system: '内部指令' },
    })),
    sessions: [{ owner: team[1], id: 'private-session', preference: '内部偏好' }],
    tasks: [task],
  }
}
const inspect = (state, task = state.tasks[0]) => JSON.parse(inspectTeam(state, task, call))
function invite(state, base, recipients) {
  const requests = recipients.map(([to, part]) => ({ to, part, text: '内部要求' + part }))
  sendMessage(
    state,
    state.tasks[0],
    {
      id: 'private-invite-' + base,
      name: 'invite_work',
      args: { base, reason: '内部分工', requests },
    },
    10 + base * 10,
  )
}
function answer(state, child, decision) {
  const { version, at } = child.history[0]
  sendMessage(
    state,
    child,
    {
      id: 'answer-' + child.owner,
      name: 'respond_invite',
      args: { version, decision, text: '内部回应' },
    },
    at + 1,
  )
}
function close(state, child, phase, result) {
  child.phase = phase
  child.result = result
  assert.ok(deliverReply(state, child, child.updated + 1))
}

test('M82 发现仅投影本单名单、能力名与状态数，不跨单读取同一员工', () => {
  const state = office()
  const [task] = state.tasks
  const other = {
    ...task,
    id: 'elsewhere',
    root: 'elsewhere',
    owner: 'person1',
    phase: 'approval',
    grants: [{ owners: ['person1'], item: { name: '他单技能' } }],
  }
  state.tasks.push(other)
  state.grants = other.grants
  const before = structuredClone(state)
  const [tool] = discoveryTools(state, task)
  assert.equal(tool.name, 'inspect_team')
  assert.equal(tool.kind, 'team')
  assert.equal(tool.parameters.additionalProperties, false)
  const list = inspect(state)
  assert.deepEqual(
    list.map((m) => m.id),
    task.team,
  )
  assert.deepEqual(list[1], {
    id: 'person1',
    name: '员工person1',
    role: '编辑',
    capabilities: ['draft_markdown', '校对'],
    available: true,
    work: empty,
  })
  assert.equal(list[0].available, false)
  assert.deepEqual(list[0].work, { ...empty, active: 1 })
  assert.doesNotMatch(JSON.stringify(list), /内部|他单|private|outsider|elsewhere|获准目标/)
  assert.deepEqual(state, before)
})

test('M82 受邀前无发现工具，接受后共享计数但隐藏同事分项、回信和调用号', () => {
  const state = office()
  invite(state, 0, [
    ['person1', '甲项'],
    ['person2', '乙项'],
  ])
  const [root, a, b] = state.tasks
  assert.deepEqual(discoveryTools(state, a), [])
  assert.throws(() => inspect(state, a))
  answer(state, a, 'accept')
  const list = inspect(state, a)
  assert.deepEqual(
    list.map((m) => m.available),
    [false, false, true, true],
  )
  assert.deepEqual(list[0].work, { ...empty, waiting: 1 })
  assert.deepEqual(list[1].work, { ...empty, active: 1 })
  assert.deepEqual(list[2].work, { ...empty, waiting: 1 })
  answer(state, b, 'accept')
  close(state, b, 'done', '同事核对结论')
  const latest = inspect(state, a)
  assert.deepEqual(latest[2].work, { ...empty, done: 1 })
  assert.doesNotMatch(JSON.stringify(latest), /甲项|乙项|结论|内部|private|msg_/)
  assert.throws(() => inspect(state, root))
  a.history[1].version++
  assert.throws(() => inspect(state, a))
})

test('M82 改派后只统计有效分项，已完成成果仍在，失效回执不再计入', () => {
  const state = office()
  invite(state, 0, [
    ['person1', '甲项'],
    ['person2', '乙项'],
  ])
  const [, a, b] = state.tasks
  answer(state, a, 'accept')
  close(state, a, 'done', '甲项原结论')
  answer(state, b, 'counter')
  close(state, b, 'help', '内部回应')
  assert.deepEqual(inspect(state)[2].work, { ...empty, blocked: 1 })
  invite(state, 1, [['person3', '乙项']])
  const next = state.tasks.at(-1)
  answer(state, next, 'accept')
  const byOwner = inspect(state, next)
  assert.deepEqual(byOwner[1].work, { ...empty, done: 1 })
  assert.deepEqual(byOwner[2].work, empty)
  assert.deepEqual(byOwner[3].work, { ...empty, active: 1 })
  state.employees[3].profile.model = null
  close(state, next, 'done', '未转交的交付')
  state.employees[3].profile.model = ''
  assert.deepEqual(inspect(state)[3].work, empty)
})

test('M82 来源和员工共用工作范围，旧分支的下级回信不计入新一版', () => {
  const state = office()
  invite(state, 0, [['person1', '甲项']])
  const [root, first] = state.tasks
  answer(state, first, 'accept')
  sendMessage(
    state,
    first,
    {
      id: 'branch',
      name: 'request_review',
      args: { to: 'person2', text: '核实前提' },
    },
    12,
  )
  const peer = state.tasks[2]
  close(state, peer, 'done', '来自旧分支的回信')
  close(state, first, 'help', '需核实')
  assert.deepEqual(inspect(state)[2].work, { ...empty, done: 1 })
  invite(state, 1, [['person3', '甲项']])
  const current = state.tasks.at(-1)
  answer(state, current, 'accept')
  assert.deepEqual(visibleWork(state.company, state.tasks), [root, current])
  assert.deepEqual(inspect(state, current)[2].work, empty)
  assert.throws(() => visibleWork(state.company, [root, { ...current, root: 'other' }]))
  assert.throws(() => visibleWork('other-company', state.tasks))
})

test('M82 不接受跨范围参数，复用调用编号仍须通过本次身份、权限和祖先检查', () => {
  const state = office()
  const [root] = state.tasks
  for (const bad of [
    { ...call, args: { employee: 'outsider' } },
    { ...call, args: [] },
    { ...call, args: { company: 'elsewhere' } },
    { ...call, name: 'find' },
    { ...call, id: '' },
    { ...call, token: 'other' },
  ])
    assert.throws(() => inspectTeam(state, root, bad))
  assert.throws(() => inspect(state, structuredClone(root)))
  root.pending = call
  inspect(state)
  assert.throws(() => inspectTeam(state, root, { ...call, id: 'other' }))
  state.employees[1].profile.model = null
  assert.deepEqual(discoveryTools(state, root), [])
  assert.throws(() => inspect(state))
  state.employees[1].profile.model = ''
  state.employees[0].profile.tools = []
  assert.throws(() => inspect(state))
  state.employees[0].profile.tools = ['draft_markdown']
  delete root.pending
  root.engine = 'local'
  assert.deepEqual(discoveryTools(state, root), [])
  assert.throws(() => inspect(state))
  root.engine = 'model'
  sendMessage(state, root, {
    name: 'request_review',
    id: 'ask',
    args: { to: 'person1', text: '复核' },
  })
  const child = state.tasks[1]
  assert.equal(inspect(state, child)[0].available, false)
  child.owner = root.owner
  assert.throws(() => inspect(state, child))
  assert.throws(() => inspect(office(1)))
})

test('M82 过长能力列表只显示有限名称，八人结果仍是完整短 JSON', () => {
  const state = office(8)
  const [task] = state.tasks
  task.grants = Array.from({ length: 16 }, (_, i) => ({
    owners: task.team,
    item: { name: String(i).padStart(100, '"'), schema: '内部参数' },
  }))
  const body = inspectTeam(state, task, call)
  assert.ok(body.length < 8192)
  const list = JSON.parse(body)
  assert.equal(list.length, 8)
  assert.ok(list.every((m) => m.moreCapabilities && m.capabilities.length <= 8))
  assert.doesNotMatch(body, /内部参数/)
})
