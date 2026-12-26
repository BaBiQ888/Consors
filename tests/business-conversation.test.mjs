import assert from 'node:assert/strict'
import { test } from 'node:test'
import { call } from './work-order-fixture.mjs'
import { management } from './company-fixture.mjs'
import { companyUI } from './company-ui-fixture.mjs'

const act = (module, action, input = {}) => ['business_execute', { module: String(module), action, input: JSON.stringify(input) }]
const finish = ['finish', { message: '请核对回执。' }]
const next = ['finish', { message: '待核准后继续。', next: 'continue' }]
const name = '小岚'
async function dialog(t, f, employeeResponse) {
  const script = []
  const client = await companyUI(t, f.read(), script, employeeResponse)
  const { ui, until } = client
  const view = () => ui.d.querySelector('.company-assistant').textContent
  const send = async (goal, steps, end = finish) => {
    script.push(...steps, end)
    await ui.fill('#company-request', goal)
    await ui.click('发送', '.company-assistant button')
  }
  const approve = async () => {
    await until(() => view().includes('确认执行'))
    await ui.click('确认执行')
  }
  const done = async () => {
    await until(() => !ui.d.querySelector('#company-request').value)
    assert.doesNotMatch(view(), /未确认|操作失败/)
  }
  return { ...client, view, send, approve, done }
}

test('会话查目录、建文稿、培训，整批含需确认项时放弃无残留，本公司内操作直接办理并按原要求接续读回', async t => {
  const f = management()
  f.hire(name)
  const { ui, send, until, view, done, seen } = await dialog(t, f)
  const save = act(18, 'save', { kind: 'docx', title: '排期', body: '请在周五核对交付日期。' })
  // Bookkeeping in the same batch needs the owner, so nothing in the batch runs (M118).
  await send('起草排期，记一笔收入，再设置晨报', [save,
    ['finance_entry', { action: 'income', amount: '10.00', note: '合成收入' }], act(35,'watch',{name,time:'09:00'})])
  await until(() => view().includes('确认执行'))
  assert.match(view(), /改动额度、凭据或员工权限/)
  await ui.click('放弃草稿')
  assert.ok(!ui.company().m18?.files.length)
  assert.ok(!ui.company().m19?.entries.length)
  await send('另起草一份排期提纲',[act(18,'save',{kind:'docx',title:'排期提纲',body:'核对日期。'})])
  await done()
  assert.equal(ui.company().m18.files.length,1)
  await send('保存排期，让小岚采用分析风格，每天九点生成工作动态摘要，再核对计划', [
    ['business_catalog', {}], ['business_catalog', { module:'18' }], save,
    act(17,'train',{ name, style:'analyst' }),
    act(12,'digest',{ name, title:'晨报', goal:'摘录每天的工作动态', time:'09:00', cadence:'daily' }),
    next, act(18,'list'), act(12,'daily'),
  ])
  // Saving, training and a local digest stay inside the company: no confirmation.
  await done()
  assert.doesNotMatch(view(), /确认执行/)
  assert.match(view(), /创建本地摘录计划/)
  assert.equal(ui.company().m18.files[0].versions[0].content.text, '请在周五核对交付日期。')
  assert.equal(ui.company().duty.ledger.schedules[0].title, '晨报')
  assert.match(JSON.stringify(seen.at(-1).messages), /business_execute\/12\/digest/)
  assert.match(JSON.stringify(seen.at(-1).messages), /排期/)
})

test('会话按单授权，核对员工实际工单、分支与状态，分次确认偏好与记忆', async t => {
  const f = management()
  f.hire(name)
  f.set({ names:[name] }, ['local:mask'], 'grant')
  const { send, approve, view, done, until, harness, scope, employeeCalls, seen } = await dialog(t, f)
  await send('请小岚整理检查清单，只给本单选用脱敏', [
    act(69,'available',{name}), ['work_assign', { name, goal:'整理检查清单', extensions:[name+'=local:mask'],extensionsMode:'only' }],
  ])
  await approve()
  await done()
  await until(() => employeeCalls.length === 1)
  const board = () => harness.request({ ...scope, op:'read' })
  const [job] = (await board()).tasks
  const employee = async () => (await board()).sessions.find(s => s.owner === job.owner)
  const { id } = job
  assert.ok(job.tools?.length)
  await send('查刚才的工作、同事进度、员工会话和授权', [
    act(76,'list',{name}), act(70,'progress',{ id }), act(71,'inspect',{ id }), act(68,'summary',{name}),
  ])
  await done()
  assert.match(JSON.stringify(seen.at(-1).messages), /local:mask/)
  await send('以后结论放在开头，另记住交稿前核对日期', [
    act(68,'preference',{name,operation:'set',text:'结论放在开头'}), next,
    act(68,'memory',{name,operation:'save',title:'交稿要求',text:'交稿前核对日期。'}),
  ])
  // Preference and memory are the company's own records and run directly (M118).
  await done()
  assert.match(view(), /交稿要求/)
  assert.equal((await employee()).preference, '结论放在开头')
  const { owner, id: session } = (await employee())
  const memory = await harness.request({ ...scope, op:'memory', owner, session })
  assert.equal(memory.entries[0].title,'交稿要求')
  await send('清理刚才已交稿的测试单', [act(72,'remove',{ id })])
  await approve()
  await done()
  assert.equal((await board()).tasks.length, 0)
})

test('按本人要求采纳员工提议写入本人经验，正文只给本人看，另单选用不把正文交给管理模型', async t => {
  const f = management()
  f.hire(name)
  const lesson = '每次先对照修订时间再引用版本。'
  const { send, approve, done, until, harness, scope, employeeCalls, seen, view } = await dialog(t, f, calls =>
    calls.length === 1 ? call('propose_experience',{text:lesson}) : call('finish',{text:'版本核对完成。'}))
  await send('让小岚整理版本检查清单',[['work_assign',{name,goal:'核对清单的版本'}]])
  await approve()
  await done()
  await until(()=>employeeCalls.length === 2)
  const [job] = (await harness.request({...scope,op:'read'})).tasks
  const entries = async () => (await harness.request({...scope,op:'experience',owner:job.owner,session:job.session})).entries
  await send('采用小岚刚才提出的第一条经验',[
    act(68,'experience',{name,operation:'list'}),
    act(68,'experience',{name,operation:'remember',source:job.id,proposal:'1'}),
  ])
  await done()
  assert.match(view(), new RegExp(lesson))
  const [stored] = await entries()
  assert.equal(stored.kind,'proposal')
  await send('再请小岚复核，这单带上刚才的经验',[
    ['work_assign',{name,goal:'复核版本',experience:[name+'='+stored.id]}],
  ])
  // Consent is remembered; this fixture's small allowance is the only reason left (M118).
  await until(()=>view().includes('确认执行'))
  assert.match(view(), /次调用，额度只剩/)
  assert.doesNotMatch(view(), /第一次需要你同意/)
  await approve()
  await done()
  await until(()=>employeeCalls.length === 3)
  assert.doesNotMatch(JSON.stringify(seen), /先对照修订时间/)
  assert.ok((await harness.request({...scope,op:'read'})).tasks.some(t=>t.experienceOwners?.includes(job.owner)))
})

test('M42 发行页通过真实消息端口拒绝假成功，不以模型的结束语替代通知授权与登录', async t => {
  const { ui, send, approve, until, view, seen } = await dialog(t, management())
  await send('请打开这页的系统提醒。', [act(42, 'notify', { state: 'on' })],
    ['finish', { message: '提醒已打开，接着处理其他工作。', next: 'continue' }])
  await approve()
  await until(() => view().includes('此浏览器不支持系统提醒'))
  assert.doesNotMatch(view(), /提醒已打开|执行记录/)
  assert.equal(seen.length, 2)
  await send('刷新云端消息。', [act(42, 'sync')])
  await until(() => !!ui.d.querySelector('.company-assistant [role=alert]'))
  assert.match(view(), /云端消息刷新未确认/)
  assert.doesNotMatch(view(), /请核对回执。/)
})
