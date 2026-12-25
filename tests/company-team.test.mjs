import { test } from 'node:test'
import assert from 'node:assert/strict'
import { management } from './company-fixture.mjs'
import { load } from './load.mjs'
const { hiringPolicy, planTeam } = await load('frontend/modules/employees/application/companyTeam.ts')
const { backup, restore } = await load('shared/domain/office/model.ts')
const { planCompanyRequest } = await load('frontend/modules/employees/application/companyAssistant.ts')
const answer = (name, args) => JSON.stringify({ name, arguments: args })
const task = { name: '甲', goal: '完成一次审校', limit: '4' }
const signal = new AbortController().signal
function office(staffed, policy = true) {
  const f = management()
  f.hire('甲', '主管')
  f.set({ names: ['甲'] }, ['plan_team'])
  if (staffed) f.hire('乙', '审校员')
  const initial = { company: f.read(), changes: [], shelf: null }
  if (policy) hiringPolicy(initial, { name: '甲', action: 'authorize', roles: ['审校员'],
    seats: '1', calls: '10', until: new Date(Date.now() + 3600000).toISOString().slice(0, 19) + 'Z' })
  return initial.company
}
const draft = c => ({ company: structuredClone(c), changes: [], shelf: null })
function choose(owner, goal, source, active, kind) {
  assert.equal(kind, 'staffing')
  assert.equal(goal, task.goal)
  const { people, hiring } = JSON.parse(source)
  if (people.some(p => p.role === '审校员')) return answer('select_team', { names: ['乙'] })
  return hiring?.seats ? answer('select_team', { hire: '丙', role: '审校员' }) : answer('ask_help', { message: '缺少审校员。' })
}

test('M106 同一目标，人员充足则复用、授权补缺则增员、无权则求助', async () => {
  for (const [staffed, policy, name] of [[true, true, '乙'], [false, true, '丙'], [false, false, '']]) {
    const c = office(staffed, policy)
    const d = draft(c)
    const result = await planTeam(d, c, task, ['demo'], choose, signal)
    if (name) {
      assert.deepEqual(result.members, [name])
      assert.equal(d.company.staff.length, 2)
      assert.equal(d.company.hiring[0].seats, staffed ? 1 : 0)
      assert.equal(d.company.hiring[0].calls, 5)
      assert.equal(restore(backup(d.company), []).hiring, undefined)
    } else {
      assert.match(result.help, /缺少/)
      assert.equal(d.assignment, undefined)
    }
  }
})
test('M106 人数、岗位、次数、期限、委托撤销和伪造授权均阻断', async () => {
  const hire = () => answer('select_team', { hire: '丙', role: '审校员' })
  for (const patch of [{ seats: 0 }, { calls: 4 }, { expires: 1 }, { roles: ['会计'] }]) {
    const c = office(false)
    Object.assign(c.hiring[0], patch)
    await assert.rejects(planTeam(draft(c), c, task, ['demo'], hire, signal), /授权|次数/)
  }
  const c = office(false)
  const d = draft(c)
  assert.throws(() => hiringPolicy(d, { name: '甲', action: 'authorize', roles: ['审校员'],
    seats: '1', calls: '8', until: '2099-02-31T12:00:00Z' }), /期限/)
  hiringPolicy(d, { name: '甲', action: 'revoke' })
  await assert.rejects(planTeam(d, d.company, task, ['demo'], hire, signal), /授权/)
  await assert.rejects(planTeam(draft(c), c, task, ['demo'], () => answer('employee_create', { name: '丙' }), signal), /无效/)
  const calls = [answer('team_plan', task), hire(), answer('finish', { message: '完成' })]
  const plan = await planCompanyRequest({ storage: { getItem: () => null }, current: () => true,
    read: () => c, write: assert.fail, models: ['demo'], decide: async () => calls.shift() },
    task.goal, [], signal, () => {})
  c.hiring = []
  await assert.rejects(plan.submit(), /变化/)
  assert.equal(c.staff.length, 1)
})

test('M106 放弃方案也计入已产生的主管调用，不扣其他委托的费用', async () => {
  const c = office(false)
  const rule = c.hiring[0]
  rule.calls = 5
  const bill = { owner: rule.supervisor, target: rule.id, called: true }
  c.duty = { ledger: { jobs: [{ ...bill, target: 'other' }] } }
  assert.equal((await planTeam(draft(c), c, task, ['demo'], choose, signal)).staged, true)
  c.duty.ledger.jobs.push(bill)
  await assert.rejects(planTeam(draft(c), c, task, ['demo'], assert.fail, signal), /次数/)
  assert.equal(hiringPolicy(draft(c), { name: '甲', action: 'inspect' }).calls, 4)
})
