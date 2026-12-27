import assert from 'node:assert/strict'
import { test } from 'node:test'
import { call } from './work-order-fixture.mjs'
import { companyUI } from './company-ui-fixture.mjs'
import { management } from './company-fixture.mjs'
import { load } from './load.mjs'

const { workSource, orderSummary, followWork } = await load('frontend/modules/employees/application/companyOrders.ts')
const { meetingTool, projectTool } = await load('frontend/modules/employees/application/companyOperations.ts')
const finish = ['finish', { message: '请核对操作记录。' }]
const expiry = () => new Date(1_800_000_000_000 + 3600000).toISOString().replace(/\.\d{3}Z$/, 'Z')
const project = { action: 'create', title: '验收排期', goal: '整理检查清单', name: '小岚', criteria: '注明日期', material: '本周五进行复核。' }

test('M107 本机团队交付只验收当前稿，完整稿件只出现在确认中', async () => {
  const { makeCompany } = await load('shared/domain/office/model.ts')
  const { collaborate, saveRun } = await load('shared/domain/collaboration/teamwork.ts')
  const c=makeCompany('临时团队',true)
  const [,lead,editor,designer]=c.staff
  const signal=new AbortController().signal
  const result=await collaborate(c,{
    lead:lead.id, pool:[editor.id,designer.id], goal:'整理行动和风险', authorized:true, engine:'extract',
    source:{id:'memo',name:'交通记录',text:'阿禾周四必须核对清单。降雪可能影响出行。'}, allowSkills:false,
  },signal)
  saveRun(c,result)
  const [order]=orderSummary(c,[],{name:lead.name})
  assert.equal(order.state,'待验收')
  assert.equal(orderSummary(c,[],{name:editor.name}).length,0)
  assert.ok(!JSON.stringify(order).includes('核对清单'))
  const draft={company:structuredClone(c),changes:[],shelf:null}
  const args={action:'accept',id:order.id}
  await assert.rejects(followWork(draft,{...args,action:'stop'},signal))
  await assert.rejects(followWork(draft,{...args,id:'task:unknown'},signal))
  const { observation }=await followWork(draft,args,signal)
  assert.equal(draft.changes[0].effect,'approval')
  assert.equal(draft.changes[0].preview,c.tasks[0].work.body)
  assert.ok(!JSON.stringify(observation).includes('核对清单'))
  assert.equal(c.tasks[0].state,'review')
  assert.equal(draft.company.tasks[0].state,'done')
  assert.equal(orderSummary(draft.company,[],{})[0].review,'accepted')
  await assert.rejects(followWork(draft,args,signal))
})

test('M107 项目与会议沿用原入口来源，不允许把旧版材料带入另一单', async () => {
  const f = management()
  f.hire('小岚')
  f.hire('小安')
  f.set({ names: ['小岚','小安'] }, ['meeting'])
  const d = { company: f.read(), changes: [], shelf: null }
  const c = d.company
  const work = { owner: c.staff[0].id, members: [c.staff[1].id], goal: '整理排期' }
  await projectTool(d, project, new AbortController().signal)
  const original = await workSource(c, { ...work, project: project.title })
  assert.equal(original.origin.id, c.goalProjects[0].id)
  c.goalProjects[0].revision = 1
  await assert.rejects(workSource(c, { ...work, project: project.title, follow: { origin: original.origin } }), /来源/)
  const meeting = { action: 'create', title: '质检会', names: ['小岚','小安'], topics: ['交稿时间'], material: '周五之前完成首稿并核对署名。' }
  meetingTool(d, meeting)
  const task = { ...work, meeting: meeting.title, topic: '交稿时间' }
  const issue = await workSource(c, task)
  assert.equal(issue.origin.kind, 'meeting')
  assert.notEqual(issue.origin.version, original.origin.version)
  assert.doesNotMatch(issue.source, /本周五进行复核/)
  meetingTool(d, { action: 'close', title: meeting.title, topic: task.topic, note: '等待补充资料。' })
  await assert.rejects(workSource(c, task), /议题/)
})

test('M106 M107 M109 M110 在已有公司授权主管、增员、按项目接单、返工、查账并逐版验收', async t => {
  const f = management()
  f.hire('小岚', '质检主管')
  f.set({ names: ['小岚'] }, ['plan_team'])
  const script = []
  const { ui, until, seen, scope, harness, employeeCalls } = await companyUI(t, f.read(), script)
  const view = () => ui.d.querySelector('.company-assistant').textContent
  const orders = async () => (await harness.request({ ...scope, op: 'companyOrders' })).orders
  async function ask(goal, steps, review = true) {
    script.push(...steps, finish)
    await ui.fill('#company-request', goal)
    await ui.click('发送', '.company-assistant button')
    if (review) {
      await until(() => view().includes('确认执行'))
      await ui.click('确认执行')
    }
    await until(() => !ui.d.querySelector('#company-request').value)
    assert.doesNotMatch(view(), /未确认|操作失败/)
  }
  await ask('授权小岚增员一名审校员', [['hiring_policy', {
    name: '小岚', action: 'authorize', roles: ['审校员'], seats: '1', calls: '6', until: expiry(),
  }]])
  assert.equal(ui.company().hiring.length, 1)
  await ask('建立验收排期项目，让主管判断缺口并组队完成检查清单', [
    ['project_manage', project],
    ['team_plan', { name: '小岚', goal: '整理检查清单', project: project.title, limit: '4' }],
    ['select_team', { hire: '小安', role: '审校员' }],
  ])
  assert.deepEqual(seen[4].tools.map(t => t.function.name), ['select_team','ask_help'])
  assert.equal(ui.company().hiring[0].seats, 0)
  assert.equal(ui.company().hiring[0].calls, 1)
  await until(() => employeeCalls.length === 1)
  const [original] = await orders()
  assert.equal(original.team.length, 2)
  assert.equal(original.origin.id, ui.company().goalProjects[0].id)
  await ask('给刚交付的清单补上日期，退回修改', [['work_list', {}],
    ['work_follow', { action: 'rework', id: original.id, feedback: '补上日期' }]])
  await until(() => employeeCalls.length === 2)
  const [revision, previous] = await orders()
  assert.equal(previous.review, 'returned')
  assert.equal(revision.reworkOf, original.id)
  await ask('查这个项目的成本、质量并验收第二稿', [['business_report', { project: project.title }],
    ['work_follow', { action: 'accept', id: revision.id }]])
  assert.equal((await orders())[0].review, 'accepted')
  assert.match(view(), /验收交付/)
  assert.doesNotMatch(JSON.stringify(seen.at(-1)), /本周五进行复核/)
  assert.notEqual(employeeCalls.length, 0)
})

test('M107 从对话创建每周计划，按原编号撤销，不派即时单', async t => {
  const f = management()
  f.hire('小岚')
  const script = []
  const { ui, until, employeeCalls } = await companyUI(t, f.read(), script)
  const plans = () => ui.company().duty.ledger.schedules
  async function schedule(goal, args) {
    script.push(['schedule_manage', args], finish)
    await ui.fill('#company-request', goal)
    await ui.click('发送', '.company-assistant button')
    await until(() => ui.d.querySelector('.company-assistant').textContent.includes('确认执行'))
    await ui.click('确认执行')
    await until(() => !ui.d.querySelector('#company-request').value)
  }
  await schedule('让小岚每周二上午十点整理周报，共两次', { action: 'create', name: '小岚', title: '周报',
    goal: '整理周报', cadence: 'weekly', weekday: '2', count: '2', time: '10:00' })
  const [plan] = plans()
  assert.equal(plan.cadence, 'weekly')
  assert.equal(plan.weekday, 2)
  assert.equal(plan.remaining, 2)
  await schedule('撤销这项周报计划', { action: 'revoke', id: plan.id })
  assert.deepEqual(plans(), [])
  assert.equal(employeeCalls.length, 0)
})

test('M107 对话中给等待原单补证，确认前不唤醒，员工等待原因不传给助手', async t => {
  const f = management()
  f.hire('小岚')
  const script = [['work_assign', { name: '小岚', goal: '核实开馆时间' }], finish]
  const { ui, until, harness, scope, employeeCalls, seen } = await companyUI(t, f.read(), script,
    calls => calls.length === 1 ? call('wait_for_event', { reason: '需要开馆日期', timeoutSeconds: 60 })
      : call('finish', { text: '周三开馆。' }))
  ui.d.defaultView.Date.now = () => Date.now()
  async function preview(goal) {
    await ui.fill('#company-request', goal)
    await ui.click('发送', '.company-assistant button')
    await until(() => ui.d.querySelector('.company-assistant').textContent.includes('确认执行'))
  }
  async function accept() {
    await ui.click('确认执行')
    await until(() => !ui.d.querySelector('#company-request').value)
  }
  await preview('让小岚核实开馆时间')
  await accept()
  await until(() => employeeCalls.length === 1)
  const [order] = (await harness.request({ ...scope, op: 'companyOrders' })).orders
  assert.equal(order.phase, 'listening')
  script.push(['work_list', {}], ['work_intervene', { id: order.id, action: 'evidence', evidence: '确认周三' }], finish)
  await preview('给原单补充资料，确认周三')
  assert.equal(employeeCalls.length, 1)
  assert.match(ui.d.querySelector('.company-assistant').textContent, /需要开馆日期/)
  assert.doesNotMatch(JSON.stringify(seen.at(-1)), /需要开馆日期/)
  await accept()
  await until(() => employeeCalls.length === 2)
  assert.match(JSON.stringify(employeeCalls[1]), /确认周三/)
  const current = (await harness.request({ ...scope, op: 'companyOrders' })).orders
  assert.equal(current.length, 1)
  assert.equal(current[0].id, order.id)
  assert.equal(current[0].phase, 'done')
})
