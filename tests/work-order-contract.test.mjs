import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  acceptsAutonomousWork, autonomousSwitch, maxWorkTurns, orderInputIssue, orderLimits, unsafeText,
} from '../shared/dist/contracts/work-order.js'

test('M80 工单契约 · 前端预检与后端准入共用目标、资料和工具上限', () => {
  const ok = { goal: '核对开放日名额', source: '初稿 36 人，确认稿 28 人。', grants: 0 }
  assert.equal(orderInputIssue(ok), '')
  assert.match(orderInputIssue({ ...ok, goal: '  ' }), /目标/)
  assert.match(orderInputIssue({ ...ok, goal: 'x'.repeat(orderLimits.goal + 1) }), /目标/)
  assert.match(orderInputIssue({ ...ok, goal: '核对‮名额' }), /目标/)
  assert.match(orderInputIssue({ ...ok, source: 'x'.repeat(orderLimits.source + 1) }), /资料/)
  assert.equal(orderInputIssue({ ...ok, source: '' }), '')
  assert.match(orderInputIssue({ ...ok, grants: orderLimits.grants + 1 }), /16 项工具/)
  assert.ok(unsafeText.test('\u0000') && !unsafeText.test('换行\n制表\t'))
  assert.equal(maxWorkTurns, 24)
})

test('M8 工单契约 · 自主接单要求有模型，未单独设置时沿用写稿权限', () => {
  assert.equal(acceptsAutonomousWork({ model: '', tools: ['draft_markdown'] }), true)
  assert.equal(acceptsAutonomousWork({ model: null, tools: ['draft_markdown'], autonomous: true }), false)
  assert.equal(acceptsAutonomousWork({ model: 'm', tools: [], autonomous: true }), true)
  assert.equal(acceptsAutonomousWork({ model: 'm', tools: ['draft_markdown'], autonomous: false }), false)
  assert.equal(autonomousSwitch({ tools: ['cite_lines'] }), false)
})
