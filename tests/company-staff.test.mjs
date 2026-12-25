import assert from 'node:assert/strict'
import { test } from 'node:test'
import { management } from './company-fixture.mjs'
import { load } from './load.mjs'
const { backup, restore } = await load('shared/domain/office/model.ts')

test('M102 自定义岗位、空位复用、上级与异常原子性', () => {
  const { hire, read, tool } = management()
  tool('department_create', { department: '研究部' })
  hire('甲', '深海遥感主管')
  hire('乙', '海冰研究员', { manager: '甲' })
  assert.equal(read().staff[1].boss, read().staff[0].id)
  assert.equal(read().items.length, 2)
  const before = read()
  assert.throws(() => hire('乙'), /同名/)
  assert.throws(() => hire('丙', '分析员', { department: '空缺' }), /部门/)
  assert.throws(() => tool('employee_update', { name: '甲', manager: '乙' }), /成环/)
  assert.equal(before, read())
  assert.equal(restore(backup(read()), []).staff.length, 2)
})
test('M102 复制不带私密说明或授权，交接、停用复职与正式离职', () => {
  const { hire, read, tool, set } = management()
  hire('甲', '审校员', { instructions: '合成私密说明' })
  set({ names: ['甲'] }, ['local:mask'])
  tool('employee_create', { name: '乙', copyFrom: '甲' })
  assert.equal(read().staff[1].agent.system, '')
  assert.equal(read().m14.installed[0].owners.length, 1)
  hire('丙', '助理', { manager: '甲' })
  const id = read().staff[0].id
  const change = action => tool('employee_status', { name: '甲', action })
  read().duty = { ledger: { jobs: [{ owner: id, status: 'running' }] } }
  assert.throws(() => change('suspend'), /待办/)
  delete read().duty
  tool('employee_status', { name: '甲', action: 'suspend', successor: '乙' })
  assert.equal(read().staff[1].boss, read().staff[0].id)
  change('resume')
  assert.equal(read().staff.at(-1).id, id)
  assert.equal(read().staff.at(-1).agent.model, null)
  assert.deepEqual(read().m14.installed[0].owners, [])
  tool('employee_update', { name: '甲', role: '策划' })
  assert.equal(read().staff.at(-1).role, '策划')
  change('dismiss')
  assert.throws(() => change('resume'), /停用/)
  assert.equal(restore(backup(read()), []).m17.departed.length, 1)
})
