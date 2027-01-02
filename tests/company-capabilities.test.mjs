import assert from 'node:assert/strict'
import { test } from 'node:test'
import { management } from './company-fixture.mjs'
import { load } from './load.mjs'
import { enabled } from '../backend/dist/modules/employees/domain/turns.js'
const { validateAccess, validAgent } = await load('shared/domain/employees/agent.ts')
const { install, parseSkill, connectorItem } = await load('shared/domain/tools/skills.ts')
const { stageTool } = await load('frontend/modules/employees/application/companyTools.ts')
const { backup, restore } = await load('shared/domain/office/model.ts')

test('M103 独立设置模型、工作说明、聊天、自主接单和写稿', () => {
  const { tool, hire, set, read } = management()
  hire('甲', '分析员', { instructions: '仅根据材料回答', model: 'test' })
  const p = () => read().staff[0].agent
  const target = { names: ['甲'] }
  assert.equal(p().model, 'test')
  assert.throws(() => tool('employee_update', { name: '甲', model: 'missing' }), /模型/)
  set(target, ['draft_markdown'])
  set(target, ['draft_markdown'], 'disable')
  validateAccess(p(), 'chat', 'model')
  assert.throws(() => validateAccess(p(), 'private', 'model'), /写稿/)
  assert.equal(enabled({ profile: p() }, 'model'), true)
  set(target, ['autonomous'], 'disable')
  assert.equal(enabled({ profile: p() }, 'model'), false)
  set(target, ['chat'], 'disable')
  assert.throws(() => validateAccess(p(), 'chat', 'model'), /聊天/)
  assert.equal(validAgent({ ...p(), chat: 'yes' }), false)
  assert.equal(restore(backup(read()), []).staff[0].agent.autonomous, false)
})
test('M103 按实际目录授权技能、内置项及 MCP，观察不泄露正文和连接摘要', () => {
  const { tool, hire, set, read } = management()
  hire('甲')
  const skill = parseSkill('---\nname: 对账\ndescription: 查明差异\n---\n内部指引不应传入管理模型')
  install(read(), skill)
  const secret = 'e'.repeat(64)
  const connector = connectorItem({ id: 'demo', type: 'mcp', key: secret, label: '合成服务' },
    { name: 'check', inputSchema: { type: 'object' } })
  install(read(), connector)
  const catalog = tool('capability_list')
  assert.doesNotMatch(JSON.stringify(catalog), /内部指引|e{64}/)
  const target = { names: ['甲'] }
  set(target, ['skill:' + skill.id, 'mcp:demo/check', 'local:mask'])
  const info = tool('capability_inspect', { name: '甲' })
  assert.doesNotMatch(JSON.stringify(info), /内部指引|e{64}/)
  assert.ok(info.extensions.some(x => x.id === 'mcp:demo/check'))
  const draft = {company:read(),changes:[],shelf:null}
  const assign = name => stageTool(draft,{name:'work_assign',args:{
    name:'甲',goal:'核对工单',extensions:['甲='+name],extensionsMode:'only',
  }},['test'])
  assert.equal(assign('mcp:demo/check').draft.assignment.extensions[0].id,'mcp:'+connector.id)
  assert.throws(()=>assign('mcp:demo/other'),/唯一可用/)
  const installed = draft.company.m14.installed.find(g => g.item.id === connector.id)
  installed.owners = []
  assert.throws(()=>assign('mcp:demo/check'),/唯一可用/)
  installed.owners = [draft.company.staff.find(s=>s.name==='甲').id]
  assert.equal(info.extensions.filter(x => x.automatic).length, 3)
  assert.throws(() => set(target, ['fake']), /没有/)
  assert.throws(() => tool('capability_install', { id: 'local:html' }), /本地/)
  set(target, ['build_brief'], 'disable')
  assert.throws(() => set(target, ['local:actions']), /依赖/)
  assert.equal(read().m14.installed.length, 3)
  const copy = management(restore(backup(read()), []))
  assert.equal(copy.tool('capability_inspect', { name: '甲' }).extensions.length, 0)
  assert.equal(copy.tool('capability_list').find(g => g.kind === 'skill').requiresNewGrant, true)
  copy.set(target, ['skill:' + skill.id])
  assert.equal(copy.tool('capability_inspect', { name: '甲' }).extensions.length, 1)
})
