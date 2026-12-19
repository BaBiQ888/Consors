import assert from 'node:assert/strict'
import { test } from 'node:test'
import { planTurn } from '../backend/dist/modules/employees/application/plan-turn.js'
import { dissentTools } from '../backend/dist/modules/employees/application/dissent.js'
import { loopIssue } from '../backend/dist/modules/employees/application/loop-state.js'
import { inviteTTL } from '../backend/dist/modules/employees/application/invitation-journal.js'

const team = ['lin', 'he', 'lu', 'wan', 'shu']
const issue = (version, count = 1) => {
  const batch = { name: 'invite_work', call: 'internal-' + version, version, at: version * 10 }
  return [
    { ...batch, type: 'invitation', text: '请核实展期' },
    ...team.slice(version, version + count).map((peer, i) => ({
      ...batch, type: 'sent', part: '展厅' + i, text: '核对新版' + version, peer,
      expires: batch.at + inviteTTL, batchSize: count,
    })),
  ]
}
const reply = ({ call, peer, part, version, at }, text = '异议：原展期已变\n依据：第 2 行') => ({
  type: 'reply', name: 'invite_work', decision: 'object', outcome: 'help',
  call, peer, part, version, at: at + 1, text,
})
const resolve = ({ call, peer, part, version, at }, decision, text = '以新通知为准') => ({
  type: 'resolution', name: 'resolve_objection', decision,
  call, peer, part, version, at: at + 2, text,
})
async function project(history) {
  const task = {
    history, owner: team[0], team, goal: '查证', engine: 'model', phase: 'thinking',
    attempts: 12, remaining: 12, updated: 100, source: 'internal-source',
  }
  const employee = {
    id: task.owner, name: '小林', role: '编辑', profile: { model: '', tools: ['draft_markdown'] },
  }
  let projection
  await planTurn({ task, employee, settings: { model: 'fixture' }, tools: dissentTools(task) },
    async ({ system, input }) => {
      assert.doesNotMatch(input, /internal-/)
      projection = { system, ...JSON.parse(input) }
      return { action: 'help', text: '查证中' }
    })
  return projection
}

test('M89 异议、取舍与改派分别进入当前观察，旧依据和工具参数不随改派进入新轮', async () => {
  const log = issue(1)
  log.push(reply(log[1]))
  const first = await project(log)
  assert.match(first.system, /resolve_objection/)
  assert.doesNotMatch(first.system, /raise_objection|原展期/)
  assert.equal(first.workState.invitations.blocked, 1)
  assert.equal(first.history.at(-1).decision, 'object')
  log.push(resolve(log[1], 'reassign'))
  const next = await project(log)
  assert.equal(next.workState.invitations.blocked, 1)
  assert.equal(next.workState.last, 'resolution')
  assert.equal(next.history.at(-1).decision, 'reassign')
  assert.doesNotMatch(next.system, /resolve_objection/)
  const second = issue(2)
  log.push(
    { type: 'tool', name: 'resolve_objection', args: { reason: 'internal-args' }, text: 'internal-receipt' },
    ...second,
    reply(second[1], '异议：仅一号厅举办\n依据：第 3 行'),
    resolve(second[1], 'overrule', '第 4 行还有另一展厅'),
  )
  const updated = await project(log)
  assert.doesNotMatch(JSON.stringify(updated.history), /原展期|新通知|reassign/)
  assert.deepEqual(updated.workState.invitations, { version: 2, waiting: 0, blocked: 0, done: 0, resolved: 1 })
  assert.deepEqual(updated.history.at(-1), {
    type: 'resolution', name: 'resolve_objection', part: '展厅0', peer: 'lu',
    decision: 'overrule', version: 2, text: '第 4 行还有另一展厅',
  })
  log.at(-1).version = 1
  await assert.rejects(project(log), (err) => err.unsent === true)
})

test('M89 四份异议保留文末依据与取舍理由，序列化历史仍有上限', async () => {
  const batch = issue(1, 4)
  const evidence = '异议：' + '"'.repeat(400) + '\n依据：' + '"'.repeat(397) + '末条证'
  const reason = '"'.repeat(396) + '裁决依据'
  const log = [
    ...batch,
    ...batch.slice(1).map((s) => reply(s, evidence)),
    ...batch.slice(1).map((s) => resolve(s, 'adopt', reason)),
    { type: 'error', name: 'find', text: '最新观察'.repeat(9000) },
  ]
  const { history, workState } = await project(log)
  assert.equal(workState.invitations.resolved, 4)
  assert.equal(history.filter((e) => e.text === evidence).length, 4)
  assert.equal(history.filter((e) => e.text === reason).length, 4)
  assert.match(history.at(-1).text, /^最新观察/)
  assert.ok(JSON.stringify(history).length <= 32000)
})

test('M89 交替异议工具错误暂停求助，新回信打断计数', () => {
  const a = { type: 'error', name: 'raise_objection', text: '不适用' }
  const b = { type: 'error', name: 'resolve_objection', text: '版本过期' }
  assert.match(loopIssue({ engine: 'model', history: [a, b, a, b] }), /交替/)
  assert.equal(loopIssue({ engine: 'model', history: [a, b, { type: 'reply' }, a, b] }), undefined)
})
