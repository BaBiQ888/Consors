import assert from 'node:assert/strict'
import { test } from 'node:test'
import { load } from './load.mjs'
import { companyUI } from './company-ui-fixture.mjs'
const { makeCompany } = await load('shared/domain/office/model.ts')
const { planCompanyRequest, declaredEffects } = await load('frontend/modules/employees/application/companyAssistant.ts')
const answer = (name, args) => JSON.stringify({ name, arguments: args })
const finish = answer('finish', { message: '请查看实际结果。' })
const create = answer('employee_create', { name: '小岚', role: '质检员' })
function fixture(decide) {
  let c = makeCompany('合成公司', false)
  return {
    storage: { getItem: () => null },
    read: () => c,
    write(edit) {
      const draft = structuredClone(c)
      edit(draft)
      c = draft
      return true
    },
    current: () => true,
    decide, models: ['demo'], dispatch: assert.fail, sync: async () => {},
  }
}
function plan(ports, signal = new AbortController().signal) {
  return planCompanyRequest(ports, '安排一名质检员', [], signal, () => {})
}
test('M101 总经理在确认前拦截改派、空单、跨公司人选和过期授权', async () => {
  const c = makeCompany('合成公司', true)
  const [lead, other] = c.staff
  const order = s => answer('work_assign', { name: s.name, goal: '整理分工表' })
  const calls = []
  const owners = []
  const ports = { ...fixture(async owner => {
    owners.push(owner)
    return calls.shift()
  }), read: () => c, assignmentOwner: lead.id }
  await assert.rejects(plan({ ...ports, assignmentOwner: makeCompany('另一家公司', true).staff[0].id }), /不在岗/)
  calls.push(answer('team_plan', { name: other.name, goal: '安排分工', limit: '4' }), finish)
  await assert.rejects(plan(ports), /不能改派/)
  assert.deepEqual(owners, ['_company_assistant', '_company_assistant'])
  calls.push(order(other), finish)
  await assert.rejects(plan(ports), /不能改派/)
  calls.push(finish)
  await assert.rejects(plan(ports), /未能按指定负责人/)
  calls.push(order(lead), finish)
  const proposal = await plan(ports)
  assert.ok(proposal.review)
  lead.agent = { model: null, system: '', tools: [] }
  await assert.rejects(proposal.submit(), /变化/)
  assert.equal(c.tasks.length, 0)
})

test('M101 M107 总经理按指定负责人纠正分工，确认后团队沿用原员工身份接单', async t => {
  const c = makeCompany('合成工作室', true)
  const [, lead, peer] = c.staff
  const goal = '整理发布会分工'
  const script = [
    ['work_assign', { name: peer.name, goal }],
    ['work_assign', { name: lead.name, members: [peer.name], goal }],
    ['finish', { message: '分工已拟好。' }],
  ]
  const { ui, seen, harness, scope, employeeCalls, until } = await companyUI(t, c, script)
  await ui.click('关闭', '.manager-panel button')
  await ui.click('和总经理聊天', '.pins button')
  await ui.click('交代工作', '.manager-chat button')
  const owner = ui.d.querySelector('.ca-manager select')
  assert.equal(owner.value, '')
  await ui.fill(owner, lead.id)
  await ui.fill('#company-request', goal)
  await ui.click('发送', '.company-assistant button')
  await until(() => ui.d.querySelector('.company-assistant')?.textContent.includes('确认执行'))
  assert.equal(owner.disabled, true)
  assert.match(JSON.stringify(seen[0].messages), /requiredAssignment/)
  assert.match(JSON.stringify(seen[1].messages), /不能改派/)
  const summary = ui.d.querySelector('.ca-changes').textContent
  assert.ok(summary.includes('派给 ' + lead.name))
  assert.ok(summary.includes('协作员工 · ' + peer.name))
  assert.equal(employeeCalls.length, 0)
  const orders = async () => (await harness.request({ ...scope, op: 'companyOrders' })).orders
  assert.equal((await orders()).length, 0)
  assert.equal(ui.d.querySelector('dialog'), null)
  await ui.click('查看' + peer.name, '.pins button')
  await ui.click('进度', '.staff-views button')
  await ui.click('聊天', '.manager-header button')
  await ui.click('交代工作', '.manager-header button')
  assert.equal(ui.d.querySelector('.ca-changes').textContent, summary)
  assert.ok(ui.d.querySelector('.company-assistant[data-review]'))
  await ui.click('收起总经理小窗')
  await ui.click('展开派工')
  assert.equal((await orders()).length, 0)
  await ui.click('确认执行')
  await until(() => ui.d.querySelector('.company-assistant')?.textContent.includes('已接单'))
  assert.equal(owner.value, '')
  const rows = await orders()
  assert.equal(rows.length, 1)
  assert.equal(rows[0].owner, lead.id)
  assert.deepEqual(new Set(rows[0].team), new Set([lead.id, peer.id]))
  assert.equal(ui.company().staff.length, 4)
})
test('M101 同一目标按最新观察决定是否招聘，不重复提交', async () => {
  const ports = fixture(async (_, goal, source) => {
    const context = JSON.parse(source)
    if (!context.observations.length) return answer('organization_list', {})
    return !context.observations[0].value.people.length && !context.staged.length ? create : finish
  })
  const proposal = await plan(ports)
  assert.equal(ports.read().staff.length, 0)
  assert.equal((await proposal.submit()).records.length, 1)
  await assert.rejects(proposal.submit(), /已经处理/)
  assert.equal((await (await plan(ports)).submit()).records.length, 0)
  assert.equal(ports.read().staff.length, 1)
})
test('M101 取消、过期、未知工具、多余参数与重复调用不写入', async () => {
  const control = new AbortController()
  const cancelled = fixture(async () => { control.abort(); return create })
  await assert.rejects(plan(cancelled, control.signal), /abort/i)
  const timeout = AbortSignal.abort(new DOMException('超时', 'TimeoutError'))
  await assert.rejects(plan(fixture(assert.fail), timeout), { name: 'TimeoutError' })
  const draft = [create, answer('clarify', { message: '部门名称是什么？' })]
  const clarify = fixture(async () => draft.shift())
  const result = await (await plan(clarify)).submit()
  assert.equal(result.records.length, 0)
  assert.equal(clarify.read().staff.length, 0)
  for (const bad of [answer('unknown', {}), answer('employee_create', { name: '职员', approved: true }), create]) {
    const ports = fixture(async () => bad)
    await assert.rejects(plan(ports), /无效|重复/)
    assert.equal(ports.read().staff.length, 0)
  }
  const calls = [create, finish]
  const ports = fixture(async () => calls.shift())
  const proposal = await plan(ports)
  ports.read().depts.push('新增')
  await assert.rejects(proposal.submit(), /变化/)
  assert.equal(ports.read().staff.length, 0)
})
test('M101 写入后可以再次核对，读操作不能清除写入失败，补齐依赖后可重试', async () => {
  const inspect = answer('capability_inspect', { name: '小岚' })
  const disable = answer('capability_set', { names: ['小岚'], action: 'disable', ids: ['build_brief'] })
  const enable = id => answer('capability_set', { names: ['小岚'], action: 'enable', ids: [id] })
  const calls = [create, inspect, disable, inspect, enable('local:actions'), answer('organization_list', {}), finish]
  const ports = fixture(async () => calls.shift())
  await assert.rejects(plan(ports), /未通过/)
  assert.equal(ports.read().staff.length, 0)
  calls.push(create, disable, enable('local:actions'), enable('build_brief'), enable('local:actions'), finish)
  assert.equal((await (await plan(ports)).submit()).records.length, 4)
})

test('M101 空公司原生工具连续建组、配置、接单和计费，管理工具不下放', async t => {
  const c = makeCompany('合成公司', false)
  const script = [
    ['department_create', { department: '售后部' }],
    ['employee_create', { name: '小岚', role: '质检员', department: '售后部' }],
    ['capability_set', { names: ['小岚'], action: 'enable', ids: ['local:mask'] }],
    ['work_assign', { name: '小岚', goal: '交付检查清单' }],
    ['finish', { message: '已安排。' }],
    ['capability_set', { names: ['小岚'], action: 'disable', ids: ['local:mask'] }],
    ['finish', { message: '已调整。' }],
  ]
  const { ui, until, seen, duty, scope, employeeCalls } = await companyUI(t, c, script)
  await ui.fill('#company-request', '建售后部，招小岚做质检，开通脱敏并让她交付检查清单。')
  await ui.click('发送', '.company-assistant button')
  await until(() => ui.d.querySelector('.company-assistant')?.textContent.includes('确认执行'))
  assert.equal(employeeCalls.length, 0)
  assert.equal(ui.company().staff.length, 0)
  assert.match(ui.d.querySelector('.company-assistant').textContent, /local:mask/)
  await ui.click('确认执行')
  await until(() => ui.d.querySelector('.company-assistant')?.textContent.includes('已接单'))
  await until(() => employeeCalls.length > 0)
  assert.equal(employeeCalls[0].tools.some(t => t.function.name === 'employee_create'), false)
  assert.ok(employeeCalls[0].tools.some(t => t.function.description.includes('文档脱敏')))
  assert.equal(ui.company().staff[0].dept, '售后部')
  assert.deepEqual(ui.company().m14.installed[0].automatic, [ui.company().staff[0].id])
  assert.equal(seen.length, 5)
  await ui.fill('#company-request', '把她的脱敏工具关闭')
  await ui.click('发送', '.company-assistant button')
  await until(() => ui.company().m14.installed[0].owners.length === 0)
  assert.equal(ui.company().m14.installed[0].automatic, undefined)
  assert.doesNotMatch(ui.d.querySelector('.company-assistant').textContent, /同步未确认/)
  assert.equal(seen.length, 7)
  const snapshot = await duty.request({ ...scope, action: 'sync' })
  assert.equal(snapshot.jobs.filter(j => j.owner === '_company_assistant' && j.called).length, 7)
})

function funded(c, calls) {
  c.duty = { pending: [], ack: [], ledger: {
    limits: { '': { calls, usd: null } }, totals: { used: 0, held: 0, amount: 0, unknown: 0 }, prices: [1, 2], jobs: [],
  } }
}
test('M118 额度足够、服务商已同意且有单价时派工直接提交；额度不足时说明并可增额', async () => {
  const c = makeCompany('合成公司', true)
  const [lead] = c.staff
  const calls = []
  const dispatched = []
  const ports = { ...fixture(async () => calls.shift()), read: () => c,
    routes: [{ alias: 'demo', model: 'demo', destination: 'api.example.test', prices: [1, 2] }], defaultModel: 'demo',
    dispatch: async (_, work) => { dispatched.push(work); return 'root-1' } }
  const order = () => calls.push(answer('work_assign', { name: lead.name, goal: '整理分工表' }), finish)
  funded(c, 200)
  c.autonomy = { providers: ['api.example.test'], free: [] }
  order()
  const proposal = await plan(ports)
  assert.deepEqual(proposal.reasons, [])
  assert.equal(proposal.review, false)
  assert.ok(proposal.changes.some(line => line.includes('派给 ' + lead.name)))
  const result = await proposal.submit()
  assert.equal(result.root, 'root-1')
  assert.equal(dispatched[0].owner, lead.id)

  funded(c, 10)
  order()
  const short = await plan(ports)
  assert.equal(short.review, true)
  assert.deepEqual(short.reasons.map(r => [r.kind, r.left, r.raisable]), [['calls', 10, true]])
  delete c.autonomy
  funded(c, 200)
  order()
  assert.deepEqual((await plan(ports)).reasons.map(r => r.kind), ['consent'])
})

test('M118 调用模型的操作须带线路才可直接办理，暂存变更不能自称调用模型', () => {
  const run = async () => ''
  assert.deepEqual(declaredEffects([{ effect: 'local' }, { effect: 'spend' }, {}], [
    { execute: run, effect: 'spend' }, { execute: run, effect: 'spend', spend: { turns: 1 } },
    { execute: run, effect: 'read' }, { effect: 'external', observation: null },
  ]), ['local', undefined, undefined, undefined, 'spend', 'read'])
})

test('M118 公司改名经助手直接办理，名称随公司存档保存', async () => {
  const calls = [
    answer('business_execute', { module: '25', action: 'rename', input: JSON.stringify({ name: '晨光工作室' }) }),
    answer('finish', { message: '公司已改名。' }),
  ]
  const ports = fixture(async () => calls.shift())
  const proposal = await plan(ports)
  assert.equal(proposal.review, false)
  assert.deepEqual(proposal.changes, ['公司改名 · 晨光工作室'])
  await proposal.submit()
  assert.equal(ports.read().name, '晨光工作室')
  assert.match(ports.read().events.map((e) => e.text).join('\n'), /公司助手 · 公司改名 · 晨光工作室/)
})
