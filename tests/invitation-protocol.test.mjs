import assert from 'node:assert/strict'
import { test } from 'node:test'
import { consume } from '../backend/dist/modules/employees/domain/turns.js'
import {
  sendMessage,
  planChildId,
  deliverReply,
  messageTools,
} from '../backend/dist/modules/employees/application/messages.js'
import {
  acceptedInvite,
  pendingInvite,
} from '../backend/dist/modules/employees/application/invitations.js'
import {
  invitationState,
  validInvitations,
} from '../backend/dist/modules/employees/application/invitation-journal.js'

const time = { part: '日期', to: 'he', text: '核实开放日期' }
const place = { part: '地点', to: 'yan', text: '确认活动场地' }
const stamp = 1700000000000
const request = (requests, base = 0, id = 'request-' + base) => ({
  id,
  name: 'invite_work',
  args: { base, reason: '需要核实不同事项', requests },
})
const answer = (decision = 'accept', version = 1, text = '愿意核对') => ({
  id: 'response',
  name: 'respond_invite',
  args: { version, decision, text },
})
const send = (state, call, task = state.tasks[0], at = task.updated + 1) =>
  sendMessage(state, task, call, at)
const descriptor = (state, task = state.tasks[0]) =>
  messageTools(state, task).find((t) => t.name === 'invite_work')

function office(limit = 24) {
  const team = ['lin', 'he', 'yan', 'lei', 'sun', 'wu']
  return {
    company: 'library',
    employees: team.map((id) => ({
      id,
      name: '员工' + id,
      role: '编辑',
      profile: { tools: ['draft_markdown', 'build_brief'], model: '', system: '个人配置' },
    })),
    sessions: [],
    tasks: [
      {
        id: 'notice',
        root: 'notice',
        owner: 'lin',
        engine: 'model',
        team,
        goal: '整理活动通知',
        source: '周五二楼开放',
        phase: 'queued',
        created: stamp,
        updated: stamp,
        limit,
        attempts: 0,
        history: [],
      },
    ],
  }
}

function finish(state, child, result, phase = 'done') {
  child.phase = phase
  child.result = result
  child.updated++
  child.history.push({
    type: phase === 'help' ? 'help' : 'finish',
    text: result,
    at: child.updated,
  })
  assert.equal(deliverReply(state, child, child.updated), true)
}

test('M82 目录复查成员和剩余轮次，邀请兼容两人工作单，未接受时仅可回应', () => {
  const state = office(3)
  const [root] = state.tasks
  root.team = ['lin', 'he']
  const call = request([time])
  assert.equal(descriptor(state), undefined)
  assert.throws(() => send(state, call), /无法继续拆分/)
  root.limit = 4
  root.engine = 'local'
  assert.equal(descriptor(state), undefined)
  assert.throws(() => send(state, call))
  root.engine = 'model'
  const tool = descriptor(state)
  assert.deepEqual(tool.parameters.properties.base.enum, [0])
  assert.equal(tool.parameters.properties.requests.minItems, 1)
  assert.ok(consume(state, root))
  assert.deepEqual(descriptor(state), tool)
  root.pending = call
  state.employees[1].profile.model = null
  assert.equal(descriptor(state), undefined)
  assert.throws(() => send(state, call), /权限/)
  state.employees[1].profile.model = ''
  send(state, call)
  const child = state.tasks[1]
  const first = pendingInvite(child)
  assert.equal(child.id, planChildId(state, root, call.id, time.to))
  assert.equal(first.expires - first.at, 120000)
  assert.deepEqual(
    messageTools(state, child).map((t) => t.name),
    ['respond_invite'],
  )
  assert.throws(() => send(state, { id: 'contact', name: 'list_employees', args: {} }, child))
  assert.throws(() => send(state, request([place]), child))
  assert.equal(root.phase, 'waiting')
  assert.equal(state.tasks.length, 2)
})

test('M82 邀请校验整批请求、版本和调用编号，重复邀请只保留一份且独立复核不受影响', () => {
  const state = office()
  const initial = structuredClone(state)
  const call = request([time, place])
  for (const args of [
    { ...call.args, source: '未经授权的资料' },
    { ...call.args, reason: ' ' },
    { ...call.args, base: 1 },
    { ...call.args, requests: [] },
    { ...call.args, requests: Array(5).fill(time) },
    ...[
      { ...place, approved: true },
      { ...place, text: 'x'.repeat(1201) },
      { ...place, part: ' 日期' },
      { ...place, part: '地点\n补充' },
      { ...place, part: '地'.repeat(49) },
      { ...place, part: time.part },
      { ...place, to: 'lin' },
      { ...place, to: 'unknown' },
      { ...place, to: time.to },
    ].map((r) => ({ ...call.args, requests: [time, r] })),
  ])
    assert.throws(() => send(state, { ...call, args }))
  assert.deepEqual(state, initial)
  const mixed = request([time, time, { ...time, part: '日期别名' }, { ...place, text: time.text }])
  const observation = send(state, mixed)
  const [root, first, second] = state.tasks
  assert.equal(state.tasks.length, 3)
  assert.equal(root.history[1].batchSize, 2)
  assert.equal(first.owner, time.to)
  assert.equal(second.owner, place.to)
  assert.doesNotMatch(JSON.stringify(first), /个人配置|不同事项|地点|日期别名/)
  const before = structuredClone(state)
  assert.equal(send(state, mixed), observation)
  assert.throws(() => send(state, call), /其他请求/)
  assert.throws(() => send(state, { ...mixed, args: { ...mixed.args, reason: '新依据' } }))
  assert.deepEqual(state, before)
})

test('M82 回应只绑定当前邀请，过期、错版、二次回应和撤权均不转交内容', () => {
  const state = office()
  send(state, request([time]))
  const [root, child] = state.tasks
  const first = pendingInvite(child)
  const before = structuredClone(state)
  for (const bad of [
    answer('accept', 2),
    answer('expired'),
    answer('counter', 1, ' '),
    answer('decline', 1, 'x'.repeat(401)),
    { ...answer(), args: { ...answer().args, to: 'yan' } },
  ])
    assert.throws(() => send(state, bad, child))
  assert.throws(() => send(state, answer(), child, first.expires))
  assert.deepEqual(state, before)
  child.phase = 'done'
  child.result = '未经接受即交稿'
  assert.equal(deliverReply(state, child), false)
  child.phase = 'queued'
  child.result = ''
  send(state, answer(), child, first.expires - 1)
  assert.ok(acceptedInvite(child))
  assert.equal(pendingInvite(child), undefined)
  assert.throws(() => send(state, answer('decline'), child))
  state.employees[1].profile.tools = []
  finish(state, child, '不应转交的草稿')
  const reply = root.history.at(-1)
  assert.equal(reply.outcome, 'withheld')
  assert.ok(!('decision' in reply))
  assert.doesNotMatch(JSON.stringify(root), /不应转交|愿意核对/)
  assert.equal(validInvitations(state), true)
})

test('M82 逆序回信、局部改派和迟到回信均按当前项处理，已完成项不重派', () => {
  const state = office()
  send(state, request([time, place]))
  const [root, first, second] = state.tasks
  const alternative = '建议请另一人核对会场。'
  send(state, answer('counter', 1, alternative), second)
  finish(state, second, alternative, 'help')
  assert.equal(root.history.at(-1).text, alternative)
  assert.equal(root.phase, 'waiting')
  assert.equal(deliverReply(state, second), false)
  assert.throws(() => send(state, request([place], 1)))
  send(state, answer(), first)
  finish(state, first, '周五')
  assert.equal(root.phase, 'queued')
  assert.equal(invitationState(root).parts.get(place.part).reply.decision, 'counter')
  assert.match(send(state, request([{ ...time, part: '日期别名' }], 1, 'repeat')), /沿用/)
  assert.equal(invitationState(root).version, 1)
  assert.throws(() => send(state, request([{ ...time, to: 'lei' }], 1)), /已完成/)
  assert.throws(() => send(state, request([place], 0, 'stale')), /版本/)
  const revise = request([time, { ...place, to: 'lei' }], 1)
  send(state, revise)
  assert.equal(deliverReply(state, second), false)
  assert.equal(state.tasks.length, 4)
  const replacement = state.tasks[3]
  assert.equal(replacement.owner, 'lei')
  assert.doesNotMatch(JSON.stringify(replacement), /另一人|核实开放日期/)
  send(state, answer('accept', 2), replacement)
  finish(state, replacement, '二楼')
  const current = invitationState(root)
  assert.equal(current.version, 2)
  assert.equal(current.parts.get(time.part).reply.version, 1)
  assert.equal(current.parts.get(place.part).reply.text, '二楼')
  assert.equal(validInvitations(state), true)
  assert.throws(
    () =>
      send(
        state,
        request(
          [
            { part: '联系人', to: 'sun', text: '确认联系人' },
            { part: '座位', to: 'lei', text: '确认座位' },
            { part: '报名', to: 'yan', text: '确认报名程序' },
          ],
          2,
        ),
      ),
    /四项/,
  )
  send(state, request([{ part: '报名', to: 'sun', text: '确认报名程序' }], 2))
  send(state, answer('decline', 3, '无法办理。'), state.tasks[4])
  finish(state, state.tasks[4], '无法办理。', 'help')
  assert.equal(root.history.at(-1).text, '无法办理。')
  assert.equal(descriptor(state), undefined)
  assert.throws(() => send(state, request([{ ...place, part: '报名' }], 3)))
  const final = structuredClone(state)
  send(state, revise)
  assert.deepEqual(state, final)
})

test('M82 嵌套邀请拒绝循环，保留等待中上级的汇总轮次和其他被邀人的最低用量', () => {
  const state = office(8)
  const [root] = state.tasks
  assert.ok(consume(state, root))
  root.pending = request([time, place])
  send(state, root.pending)
  delete root.pending
  const child = state.tasks[1]
  send(state, answer(), child)
  child.attempts++
  const nested = request([{ part: '核对', to: 'sun', text: '复查原句' }], 0, 'nested')
  // 2 spent, 2 for the other invitation, 1 root join, 1 child invite,
  // 2 for the nested invitation and 1 child join.
  assert.equal(descriptor(state, child), undefined)
  assert.throws(() => send(state, nested, child), /无法继续拆分/)
  for (const task of state.tasks) task.limit = 9
  assert.ok(descriptor(state, child))
  assert.throws(() => send(state, request([{ ...time, to: 'lin' }]), child), /上级/)
  send(state, nested, child)
  assert.equal(state.tasks[3].parent, child.id)
  assert.equal(state.tasks[3].root, root.id)
  assert.equal(validInvitations(state), true)
})
