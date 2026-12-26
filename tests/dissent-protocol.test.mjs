import assert from 'node:assert/strict'
import { test } from 'node:test'
import { inspectTeam } from '../backend/dist/modules/employees/application/team-discovery.js'
import { sendMessage, deliverReply, messageTools } from '../backend/dist/modules/employees/application/messages.js'
import {
  invitationState, unfinishedInvitations, validInvitations,
} from '../backend/dist/modules/employees/application/invitation-journal.js'

const requests = [{ part: '日期', to: 'he', text: '确认是否周五开放' }]
const invite = (base, tasks = requests) => ({
  id: 'batch' + base, name: 'invite_work', args: { base, requests: tasks, reason: '请核对公告' },
})
const answer = (version) => ({
  id: 'answer', name: 'respond_invite', args: { version, decision: 'accept', text: '我来核实' },
})
const object = (overrides) => ({
  id: 'objection', name: 'raise_objection',
  args: { version: 1, text: '周五开放有误', evidence: '公告第三行明确写周六开放', ...overrides },
})
const resolve = (overrides) => ({
  id: 'resolve', name: 'resolve_objection',
  args: { part: '日期', peer: 'he', version: 1, decision: 'adopt', reason: '按正式公告更正', ...overrides },
})
const send = (state, task, call) => sendMessage(state, task, call, task.updated + 1)
const available = (state, task, name) => messageTools(state, task).some((tool) => tool.name === name)

function office() {
  const team = ['lin', 'he', 'yan']
  const root = {
    id: 'notice', root: 'notice', owner: 'lin', engine: 'model', team,
    goal: '整理活动通知', source: '公告', phase: 'queued', created: 1, updated: 1,
    limit: 24, attempts: 0, history: [],
  }
  const state = {
    company: 'library', tasks: [root], sessions: [],
    employees: team.map((id) => ({
      id, name: id, role: '编辑', profile: { tools: ['draft_markdown'], model: '', system: '' },
    })),
  }
  send(state, root, invite(0))
  return state
}

function dispute(state, child, version = 1) {
  send(state, child, answer(version))
  assert.ok(available(state, child, 'raise_objection'))
  send(state, child, object({ version }))
  child.phase = 'help'
  child.result = child.history.at(-1).text
  child.history.push({ type: 'help', text: child.result, at: ++child.updated })
  assert.ok(deliverReply(state, child, child.updated))
  assert.equal(deliverReply(state, child, child.updated), false)
  assert.ok(validInvitations(state))
}

test('M89 提出异议限当前接单者，撤权、空依据、混淆分隔符及过期版本均无写入', () => {
  const state = office()
  const [root, child] = state.tasks
  assert.equal(available(state, child, 'raise_objection'), false)
  assert.throws(() => send(state, child, object()))
  send(state, child, answer(1))
  const before = structuredClone(state)
  for (const change of [
    { version: 2 }, { text: '' }, { evidence: ' ' }, { evidence: '甲\n依据：乙' },
    { evidence: '甲'.repeat(401) }, { peer: 'yan' },
  ]) assert.throws(() => send(state, child, object(change)))
  assert.throws(() => send(state, root, object()))
  assert.deepEqual(state, before)
  state.employees[0].profile.model = null
  assert.throws(() => send(state, child, object()))
  assert.deepEqual(state.tasks, before.tasks)
})

test('M89 取舍绑定原回信，重复、伪造和跳过处置均不能改变结果', () => {
  for (const decision of ['adopt', 'overrule']) {
    const state = office()
    const [root, child] = state.tasks
    dispute(state, child)
    assert.match(unfinishedInvitations(root), /异议/)
    assert.ok(available(state, root, 'resolve_objection'))
    const before = structuredClone(state)
    for (const override of [{ part: '地点' }, { peer: 'yan' }, { version: 2 },
      { decision: 'done' }, { reason: ' ' }, { extra: true }])
      assert.throws(() => send(state, root, resolve(override)))
    assert.throws(() => send(state, root, invite(1, [{ ...requests[0], to: 'yan' }])))
    assert.deepEqual(state, before)
    send(state, root, resolve({ decision }))
    assert.throws(() => send(state, root, resolve({ decision })))
    assert.equal(unfinishedInvitations(root), undefined)
    assert.equal(child.phase, 'help')
    assert.equal(available(state, root, 'resolve_objection'), false)
    root.phase = 'done'
    assert.ok(validInvitations(state))
    for (const mutate of [
      (a) => a.history.pop(),
      (a) => { a.history.at(-1).call = 'other' },
      (a) => { a.history.at(-1).peer = 'yan' },
      (a) => { a.history.at(-1).decision = 'reassign' },
      (a) => a.history.push({ ...a.history.at(-1) }),
      (_, b) => { b.history[2].text = '异议：无依据' },
      (_, b) => { b.history[1].decision = 'decline' },
    ]) {
      const copy = structuredClone(state)
      mutate(...copy.tasks)
      assert.equal(validInvitations(copy), false)
    }
  }
})

test('M89 重新分工须实际调整，保留原异议且旧决定不可套用下一版，末版不可再改派', () => {
  const state = office()
  const [root, child] = state.tasks
  dispute(state, child)
  send(state, root, resolve({ decision: 'reassign' }))
  assert.match(unfinishedInvitations(root), /异议/)
  assert.throws(() => send(state, root, invite(1)))
  send(state, root, invite(1, [{ ...requests[0], to: 'yan' }]))
  assert.equal(invitationState(root).parts.get('日期').resolution, undefined)
  dispute(state, state.tasks[2], 2)
  assert.throws(() => send(state, root, resolve()))
  send(state, root, { ...resolve({ version: 2, peer: 'yan', decision: 'reassign' }), id: 'second' })
  send(state, root, invite(2))
  dispute(state, state.tasks[3], 3)
  assert.throws(() => send(state, root, resolve({ version: 3, decision: 'reassign' })))
  send(state, root, { ...resolve({ version: 3 }), id: 'last' })
  assert.equal(unfinishedInvitations(root), undefined)
  assert.equal(root.history.filter((e) => e.type === 'resolution').length, 3)
  assert.ok(validInvitations(state))
})

test('M89 嵌套邀请不得用上级异议绕过下级未决分项', () => {
  const state = office()
  const [, child] = state.tasks
  send(state, child, answer(1))
  send(state, child, invite(0, [{ ...requests[0], to: 'yan' }]))
  dispute(state, state.tasks[2])
  assert.equal(available(state, child, 'raise_objection'), false)
  assert.throws(() => send(state, child, object()))
  send(state, child, resolve({ peer: 'yan' }))
  assert.ok(available(state, child, 'raise_objection'))
  send(state, child, object())
  child.phase = 'help'
  child.result = child.history.at(-1).text
  assert.ok(deliverReply(state, child, ++child.updated))
  assert.ok(validInvitations(state))
  child.history = child.history.filter((e) => e.type !== 'resolution')
  assert.equal(validInvitations(state), false)
})

test('M89 发现同事时区分待取舍、已解决和实际交稿，不返回异议正文', () => {
  const state = office()
  const [root, child] = state.tasks
  dispute(state, child)
  const inspect = () => {
    const raw = inspectTeam(state, root, { id: 'roster', name: 'inspect_team', args: {} })
    assert.doesNotMatch(raw, /公告第三行|周五开放|正式公告/)
    return JSON.parse(raw).find((p) => p.id === child.owner).work
  }
  assert.equal(inspect().blocked, 1)
  send(state, root, resolve())
  assert.deepEqual(inspect(), { active: 0, waiting: 0, done: 0, blocked: 0, stopped: 0, resolved: 1 })
})
