import { fillProject, fillPrivate, fillMeeting } from './office-inputs.mjs'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { config, gatewayPage } from '../backend/dist/http/gateway.js'
import { openDuty } from '../backend/dist/modules/workforce/application/duty.js'
import { html, run, wait } from './browser-fixture.mjs'

const summary = (ui) => ui.d.querySelector('.hr-session-summary')?.textContent
const session = (owner, id = 'editor68') => ({
  id,
  owner,
  turns: 7,
  preference: '先核实时间与地点',
  created: 1000,
  updated: 1100,
  lastKind: 'private',
})
async function until(check) {
  for (let i = 0; i < 60; ++i) {
    if (check()) return
    await wait()
  }
  assert.fail('页面没有完成会话更新')
}
async function choose(ui, name, value) {
  await until(() => ui.d.querySelector('[aria-label="' + name + '"]'))
  const field = ui.d.querySelector('[aria-label="' + name + '"]')
  field.value = value
  field.dispatchEvent(new ui.w.Event('change', { bubbles: true }))
  await wait()
}
async function draft(ui, value) {
  const field = ui.d.querySelector('[aria-label="长期工作偏好"]')
  Object.getOwnPropertyDescriptor(ui.w.HTMLTextAreaElement.prototype, 'value').set.call(
    field,
    value,
  )
  field.dispatchEvent(new ui.w.Event('input', { bubbles: true }))
  await wait()
}
async function openEditor(ui) {
  await ui.click('查看阿言')
  await ui.click('档案', '.staff-views button')
  await ui.click('长期会话与工作偏好')
  await until(() => summary(ui))
}
async function openNotice(ui, source) {
  const note = ui.d.querySelector('.hr-session-note')
  assert.match(note.textContent, source)
  assert.match(note.textContent, /原文仅限本单/)
  note.querySelector('summary').click()
  await until(() => summary(ui))
  assert.match(summary(ui), /editor68/)
  assert.match(summary(ui), /先核实时间与地点/)
}
function service(t, harness, model = false) {
  const settings = config(model ? { CONSORS_MODEL: 'meeting-test' } : {}, true)
  const duty = openDuty({ path: ':memory:', settings, transport: assert.fail })
  t.after(() => duty.close())
  return {
    html: gatewayPage(html, settings, true),
    client: 'e'.repeat(48),
    async fetch(url, opts) {
      const body = JSON.parse(opts.body)
      if (url === '/api/duty') return Response.json(await duty.request(body))
      assert.equal(url, '/api/harness')
      return Response.json(await harness(body, opts.signal))
    },
  }
}

test('离线员工详情直达本人会话，修改偏好不加轮次，也不将员工编号填入派工资料', async (t) => {
  const before = await run(t)
  const stored = before.state()
  const c = stored.companies.find((co) => co.id === stored.active)
  const owner = c.staff.find((s) => s.name === '阿言').id
  c.employeeSessions = [session(owner)]
  const ui = await run(t, stored)
  await openEditor(ui)
  assert.match(summary(ui), /最近工作 私聊/)
  assert.doesNotMatch(summary(ui), /累计|轮次|7 轮/)
  assert.match(ui.d.querySelector('.hr-people [aria-pressed=true]').textContent, /阿言/)
  await draft(ui, '先写结论')
  assert.match(summary(ui), /先核实时间与地点/)
  await ui.click('保存到本会话')
  assert.match(summary(ui), /已确认偏好 · 先写结论/)
  const [saved] = ui.company().employeeSessions
  assert.equal(saved.id, 'editor68')
  assert.equal(saved.turns, 7)
  assert.equal(saved.preference, '先写结论')
  await ui.click('前往自主派工')
  assert.ok(!ui.d.querySelector('[aria-label="授权资料"]').value.includes(owner))
})

test('私聊、点名会议和项目返工显示同一员工的会话，查看不改变原授权', async (t) => {
  const stored = (await run(t)).state()
  const c = stored.companies.find((co) => co.id === stored.active)
  c.employeeSessions = [session(c.staff.find((s) => s.name === '阿言').id)]
  const ui = await run(t, stored)
  await ui.click('查看阿言')
  await ui.click('交代工作', '.staff-views button')
  await ui.click('私聊交付')
  await openNotice(ui, /私聊 · 查看阿言/)
  assert.equal(ui.d.querySelector('.grant input').checked, false)
  await ui.click('关闭', 'dialog button')
  await ui.click('会议', 'nav button')
  ui.d.querySelector('.project-entry').click()
  await wait()
  await fillProject(ui)
  ui.d.querySelector('.grant input').click()
  await wait()
  await ui.click('立项并开会')
  await choose(ui, '点名', 'editor')
  await openNotice(ui, /会议发言 · 查看阿言/)
  await ui.click('CEO 拍板')
  await ui.click('确认并派工')
  await until(() => ui.company().projects[0].stage === 'review')
  await ui.click('查看交付')
  await ui.click('批注返工')
  await openNotice(ui, /项目返工 · 查看阿言/)
  assert.equal(ui.btn('提交返工').disabled, true)
})

test('服务版展开才请求本人摘要，换人时取消旧请求，忽略乱序结果和额外字段', async (t) => {
  const calls = []
  let complete
  const ui = await run(
    t,
    undefined,
    service(t, (body, signal) => {
      calls.push({ body, signal })
      if (calls.length === 1) return new Promise((resolve) => (complete = resolve))
      return {
        sessions: [
          session(calls[0].body.owners[0]),
          {
            ...session(body.owners[0], 'lead68'),
            preference: '按时序排列',
            source: '其他单的原文',
          },
        ],
      }
    }),
  )
  await ui.click('查看阿言')
  await ui.click('交代工作', '.staff-views button')
  await ui.click('私聊交付')
  await fillPrivate(ui)
  assert.equal(calls.length, 0)
  ui.d.querySelector('.hr-session-note summary').click()
  await until(() => calls.length === 1)
  const { id, staff } = ui.company()
  assert.deepEqual(calls[0].body, {
    client: 'e'.repeat(48),
    company: id,
    op: 'sessions',
    owners: [staff.find((s) => s.name === '阿言').id],
  })
  await choose(ui, '私聊员工', staff[1].id)
  await until(() => summary(ui))
  assert.equal(calls[0].signal.aborted, true)
  complete({ sessions: [session(calls[0].body.owners[0])] })
  await wait()
  assert.match(summary(ui), /lead68/)
  assert.doesNotMatch(summary(ui), /editor68|先核实|其他单/)
  assert.equal(calls.length, 2)
  assert.equal(ui.d.querySelector('.grant input').checked, false)
})

test('看板复用版本，未改变时保留偏好草稿，旧响应无版本则下次完整读取', async (t) => {
  const reads = []
  const stored = (await run(t)).state()
  const owner = stored.companies
    .find((c) => c.id === stored.active)
    .staff.find((s) => s.name === '阿言').id
  const board = {
    sessions: [session(owner)],
    employees: [],
    tasks: [
      { id: 'old01', goal: '旧工作单标题', source: '其他单的资料', team: [owner], phase: 'done' },
    ],
  }
  const ui = await run(
    t,
    stored,
    service(t, (body) => {
      reads.push(body)
      if (reads.length === 1) return { ...board, revision: 'v1' }
      if (reads.length === 2) return { unchanged: true, revision: 'v1' }
      return board
    }),
  )
  await openEditor(ui)
  assert.doesNotMatch(ui.d.querySelector('.hr-panel').textContent, /旧工作单标题|其他单的资料/)
  await draft(ui, '保留草稿')
  for (let n = 2; n <= 4; ++n) {
    ui.w.dispatchEvent(new ui.w.StorageEvent('storage'))
    await until(() => reads.length === n)
    await wait()
    assert.equal(ui.d.querySelector('[aria-label="长期工作偏好"]').value, '保留草稿')
  }
  assert.deepEqual(
    reads.map((r) => r.ifRevision),
    [undefined, 'v1', 'v1', undefined],
  )
})

test('智能会议可一次核对全场候选人，指定发言人后只读取本人的偏好', async (t) => {
  const calls = []
  const ui = await run(
    t,
    undefined,
    service(
      t,
      (request) => {
        calls.push(request)
        return { sessions: request.owners.map((id) => session(id, 'staff' + id)) }
      },
      true,
    ),
  )
  await ui.click('经营工作台', 'nav button')
  await ui.click('智能会议', '.ws-menu button')
  await fillMeeting(ui)
  assert.ok(!ui.all('.m16 select').some((el) => el.options.length === 13))
  assert.doesNotMatch(ui.d.querySelector('.m16').textContent, /轮次上限|每个议题的轮次/)
  ui.d.querySelector('.m16-consent input').click()
  await wait()
  await ui.click('召开会议')
  await until(() => ui.d.querySelector('.m16-note'))
  const grant = ui.d.querySelector('.m16-consent input')
  assert.match(ui.d.querySelector('.m16-note').textContent, /该员工的已确认偏好/)
  assert.equal(grant.checked, false)
  ui.d.querySelector('.hr-session-note summary').click()
  await until(() => ui.all('.hr-session-summary').length === 4)
  const participants = ui.company().m16.meetings[0].members.map((s) => s.id)
  assert.deepEqual(
    calls.map((r) => r.owners),
    [participants],
  )
  await choose(ui, '点名发言', participants[1])
  await until(() => ui.all('.hr-session-summary').length === 1)
  assert.equal(calls.length, 2)
  assert.deepEqual(calls[1].owners, [participants[1]])
  assert.ok(summary(ui).includes('staff' + participants[1]))
  assert.equal(grant.checked, false)
})
