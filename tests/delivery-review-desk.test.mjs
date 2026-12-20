import { reviewTransport, editOrder } from './desk-order-fixture.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { html, run, wait } from './browser-fixture.mjs'
import { config, gatewayPage } from '../backend/dist/http/gateway.js'
import { openDuty } from '../backend/dist/modules/workforce/application/duty.js'
import { openHarness } from '../backend/dist/modules/employees/runtime.js'

async function until(check) {
  for (let n = 0; n < 250; n++) {
    if (check()) return
    await wait()
  }
  assert.fail('等待交稿验收界面超时')
}

// Use the real local service for the complete flow. A controlled board lets
// us race another reviewer and return receipts for the wrong operation.
async function desk(t, controlled = false) {
  const client = 'd'.repeat(48)
  const settings = config({ CONSORS_MODEL: 'controlled' }, true)
  const transport = () => assert.fail('不得调用外部服务')
  const duty = openDuty({ settings, path: ':memory:', transport })
  const harness = openHarness({
    path: ':memory:', settings, duty, transport: controlled ? transport : reviewTransport, env: {},
  })
  t.after(() => {
    harness.close()
    duty.close()
  })
  const orders = []
  const tasks = []
  let initialized = false
  const ui = await run(t, undefined, {
    client,
    html: gatewayPage(html, settings, true),
    async fetch(url, options) {
      const data = JSON.parse(options.body)
      if (url === '/api/duty') {
        if (!initialized) {
          duty.request({
            client, company: data.company, action: 'limit', target: '', calls: 12, usd: null,
          })
          initialized = true
        }
        return Response.json(duty.request(data))
      }
      assert.equal(url, '/api/harness')
      if (['submit', 'continue', 'rework', 'acceptDelivery'].includes(data.op)) orders.push(data)
      if (controlled) {
        if (data.op === 'read') return Response.json({ tasks, employees: [], sessions: [] })
        if (data.op === 'continue')
          return Response.json({ accepted: true, id: data.id, continuedFrom: data.continuedFrom })
        if (data.op === 'rework')
          return Response.json({ accepted: true, id: data.id, reworkOf: 'another' })
        if (data.op === 'acceptDelivery')
          return Response.json({ accepted: true, id: data.id, deliveryVersion: 'f'.repeat(64) })
      }
      return Response.json(await harness.request(data))
    },
  })
  if (controlled) {
    const team = ui.company().staff.slice(0, 2).map((s) => s.id)
    tasks.push({
      id: 'initial', root: 'initial', owner: team[0], team, phase: 'done', engine: 'model',
      created: 1, updated: 1, limit: 12, goal: '核对场地', attempts: 2,
      source: '旧资料', result: '旧交稿', usage: { input: 1, output: 1, unknown: 0 },
      origin: { kind: 'chat', id: 'oldchat' }, deliveryVersion: 'a'.repeat(64),
      tools: [{ id: 'oldtool', name: '整理', owners: team }], experienceOwners: team,
      history: [{ type: 'finish', at: 1, text: '旧回执' }],
    })
  }
  await ui.click('经营工作台', 'nav button')
  await ui.click('自主派工', '.ws-menu button')
  const field = (name) => ui.d.querySelector('.hr-panel [aria-label="' + name + '"]')
  const press = (name) => ui.click(name, '.hr-panel button')
  const button = (name) => ui.all('.hr-panel button').find((b) => b.textContent.trim() === name)
  const panel = () => ui.d.querySelector('.hr-panel').textContent
  const authorize = async () => {
    field('授权本工作单').click()
    await wait()
    assert.ok(field('授权本工作单').checked)
  }
  const fill = async (name, value) => {
    const input = field(name)
    const proto = ui.w.HTMLTextAreaElement.prototype
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(input, value)
    input.dispatchEvent(new ui.w.Event('input', { bubbles: true }))
    await wait()
  }
  await until(() => field('授权本工作单') && !panel().includes('正在连接员工后台'))
  if (!controlled) {
    await editOrder(ui, '工作目标', '核对开放日预约人数')
    await until(() => !field('授权本工作单').disabled)
  }
  return { ui, orders, tasks, field, press, button, panel, authorize, fill }
}

test('M78 模型更正资料后独立返工，原稿保留，返工稿单独验收', async (t) => {
  const { ui, orders, field, press, button, authorize, panel, fill } = await desk(t)
  await fill('授权资料', '确认：预约名额为 28 人。')
  await authorize()
  await press('授权并派工')
  await until(() => button('退回返工'))
  await press('退回返工')
  assert.equal(orders.length, 1)
  assert.equal(field('返工反馈').value, '')
  assert.ok(field('工作目标').readOnly && field('工作单负责人').disabled)
  assert.equal(button('员工模型'), undefined)
  assert.equal(field('授权资料').value, '')
  assert.equal(field('允许负责人按需查阅旧稿').checked, false)
  assert.equal(field('协商与动态拆解'), null)
  await fill('返工反馈', '人数有变，请按新确认行核对')
  await press('复制原文再编辑')
  assert.equal(field('授权资料').value, orders[0].source)
  await authorize()
  await fill('授权资料', orders[0].source.replace('28 人', '32 人'))
  assert.equal(field('授权本工作单').checked, false)
  await authorize()
  await fill('返工反馈', '请按新名额核对')
  assert.ok(!field('授权本工作单').checked)
  await authorize()
  await press('授权并返工')
  await until(() => ui.d.querySelector('.hr-result')?.textContent.includes('32 人'))
  const [old, fresh] = orders
  assert.equal(fresh.op, 'rework')
  assert.equal(fresh.reworkOf, old.id)
  assert.match(fresh.deliveryVersion, /^[a-f0-9]{64}$/)
  assert.notEqual(fresh.id, old.id)
  assert.equal(fresh.goal, old.goal)
  assert.equal(fresh.owner, old.owner)
  assert.equal(fresh.engine, 'model')
  assert.equal(fresh.limit, 24)
  assert.equal(fresh.negotiation, undefined)
  assert.equal(fresh.feedback, '请按新名额核对')
  assert.equal(fresh.approved, true)
  assert.ok(!('includeDraft' in fresh))
  assert.match(panel(), /请按新名额核对/)
  await press('查看原交稿单')
  assert.equal(field('选择后台工作单').value, old.id)
  assert.equal(ui.d.querySelector('.hr-tag').textContent, '已退回返工')
  assert.match(ui.d.querySelector('.hr-result').textContent, /28 人/)
  assert.ok(!button('验收交稿') && !button('退回返工'))
  await press('查看返工单')
  await press('验收交稿')
  await press('暂不验收')
  assert.equal(orders.length, 2)
  await press('验收交稿')
  await press('确认验收')
  await until(() => ui.d.querySelector('.hr-tag')?.textContent === '已验收')
  const { company, client, ...accepted } = orders[2]
  assert.match(accepted.deliveryVersion, /^[a-f0-9]{64}$/)
  assert.deepEqual(accepted, {
    op: 'acceptDelivery', id: fresh.id, deliveryVersion: accepted.deliveryVersion, approved: true,
  })
  assert.ok(!button('验收交稿') && !button('退回返工'))
  await press('清除工作单')
  await press('确认清除')
  await until(() => button('返回工作单列表'))
  await press('返回工作单列表')
  assert.match(panel(), /返工单已清除或当前不可见/)
  assert.ok(!button('验收交稿') && !button('退回返工'))
})

test('M78 模型返工保护草稿，旧稿单独授权，空资料不继承原单内容，拒绝串单回执', async (t) => {
  const { ui, orders, tasks, field, press, button, authorize, panel, fill } = await desk(t, true)
  await fill('授权资料', '其他草稿')
  await press('进入员工后台')
  await press('退回返工')
  await press('保留当前草稿')
  await press('进入自主派工')
  assert.equal(field('授权资料').value, '其他草稿')
  await press('进入员工后台')
  await press('退回返工')
  await press('替换草稿并返工')
  assert.equal(button('本地演练'), undefined)
  assert.equal(ui.all('.hr-people input:checked').length, 1)
  assert.equal(field('授权资料').value, '')
  assert.equal(field('返工反馈').value, '')
  assert.equal(field('返工反馈').maxLength, 800)
  assert.ok(field('授权本工作单').disabled)
  const scope = '允许负责人按需查阅旧稿'
  assert.ok(!field(scope).checked)
  assert.match(panel(), /清除原单不会删除副本/)
  await fill('返工反馈', '   ')
  assert.ok(field('授权本工作单').disabled)
  await fill('返工反馈', '确认改为西厅')
  await authorize()
  field(scope).click()
  await wait()
  assert.ok(!field('授权本工作单').checked)
  await authorize()
  await press('进入员工后台')
  await press('返回返工草稿')
  assert.equal(field('返工反馈').value, '确认改为西厅')
  assert.ok(!field('授权本工作单').checked)
  await authorize()
  await press('授权并返工')
  await until(() => panel().includes('无法核对返工回执'))
  assert.equal(orders.length, 1)
  const [sent] = orders
  assert.equal(sent.op, 'rework')
  assert.equal(sent.reworkOf, tasks[0].id)
  assert.equal(sent.deliveryVersion, tasks[0].deliveryVersion)
  assert.equal(sent.includeDraft, true)
  assert.equal(sent.feedback, '确认改为西厅')
  assert.equal(sent.source, '')
  assert.equal(sent.employees.length, 1)
  assert.deepEqual(sent.grants, [])
  assert.doesNotMatch(JSON.stringify(sent), /旧资料|旧交稿|旧回执|其他草稿|oldchat|oldtool/)
  for (const key of ['origin', 'continuedFrom', 'experience', 'history', 'result', 'review'])
    assert.ok(!(key in sent))
  assert.ok(!field('授权本工作单').checked)
  assert.ok(button('授权并返工').disabled)
  await press('取消返工')
  await press('进入自主派工')
  assert.equal(field('授权资料').value, '')
  assert.ok(!field('返工反馈') && !field(scope))
})

test('M78 离岗仍可验收，切换工作单重置确认，撤回查稿授权则不传该字段', async (t) => {
  const { ui, tasks, orders, field, press, button, panel, authorize, fill } = await desk(t, true)
  const [root] = tasks
  tasks.push({ ...root, id: 'former', root: 'former', owner: 'departed', team: ['departed'] })
  await press('进入员工后台')
  await press('刷新进度')
  await until(() => panel().includes('原负责人已离岗'))
  assert.ok(!button('退回返工'))
  await press('验收交稿')
  const select = field('选择后台工作单')
  select.value = root.id
  select.dispatchEvent(new ui.w.Event('change', { bubbles: true }))
  await until(() => button('退回返工'))
  assert.ok(!button('确认验收'))
  await press('退回返工')
  await fill('返工反馈', '请核对')
  const checkbox = field('允许负责人按需查阅旧稿')
  checkbox.click()
  await wait()
  await authorize()
  checkbox.click()
  await wait()
  assert.ok(!field('授权本工作单').checked)
  await authorize()
  await press('授权并返工')
  await until(() => panel().includes('无法核对返工回执'))
  assert.equal(orders.length, 1)
  assert.equal(orders[0].reworkOf, root.id)
  assert.ok(!('includeDraft' in orders[0]))
})

test('M78 回执未决、版本变化、验收串版与跨窗口退回应阻断原授权', async (t) => {
  const { ui, tasks, orders, field, press, button, panel, authorize, fill } = await desk(t, true)
  const [root] = tasks
  tasks.push({ ...root, id: 'child', owner: root.team[1], parent: root.id, phase: 'uncertain' })
  await press('进入员工后台')
  await press('刷新进度')
  await until(() => panel().includes('待核对回执'))
  assert.ok(!button('验收交稿') && !button('退回返工'))
  tasks.pop()
  root.deliveryVersion = 'A'.repeat(64)
  await press('刷新进度')
  await until(() => panel().includes('无法核对交稿版本'))
  assert.ok(!button('验收交稿') && !button('退回返工'))
  root.deliveryVersion = 'b'.repeat(64)
  await press('刷新进度')
  await until(() => button('验收交稿'))
  await press('验收交稿')
  root.deliveryVersion = 'c'.repeat(64)
  await press('刷新进度')
  await until(() => button('验收交稿'))
  assert.ok(!button('确认验收'))
  assert.equal(orders.length, 0)
  await press('验收交稿')
  await press('确认验收')
  await until(() => panel().includes('无法核对验收回执'))
  assert.equal(orders.length, 1)
  assert.equal(orders[0].deliveryVersion, root.deliveryVersion)
  await until(() => button('退回返工') && !button('退回返工').disabled)
  await press('退回返工')
  await fill('返工反馈', '请精简内容')
  await authorize()
  root.review = { decision: 'returned', at: 2, successor: 'another' }
  ui.w.dispatchEvent(new ui.w.Event('storage'))
  await until(() => field('授权本工作单').disabled)
  assert.ok(!field('授权本工作单').checked)
  await press('授权并返工')
  assert.equal(orders.length, 1)
  await press('取消返工')
  assert.match(panel(), /返工单已清除或当前不可见/)
  assert.ok(!button('验收交稿') && !button('退回返工'))
})

test('M78 返工单记录反馈和查稿调用，原稿已清除仍可沿 M77 链路续办', async (t) => {
  const { ui, tasks, orders, field, press, button, panel, authorize, fill } = await desk(t, true)
  const [root] = tasks
  Object.assign(root, {
    reworkOf: 'cleared', feedback: '仅旧单可见的反馈', includeDraft: true, phase: 'help',
    result: '需要确认具体位置', history: [
      { type: 'tool', name: 'read_previous_draft', text: '已读取', at: 1 },
    ],
  })
  await press('进入员工后台')
  await press('刷新进度')
  await until(() => button('补充资料并续办'))
  assert.match(panel(), /原交稿单已清除或当前不可见/)
  assert.match(panel(), /仅旧单可见的反馈/)
  assert.match(panel(), /已授权负责人按需查阅旧稿/)
  assert.match(ui.d.querySelector('.hr-events').textContent, /read_previous_draft/)
  await press('补充资料并续办')
  assert.ok(!field('返工反馈') && !field('允许负责人按需查阅旧稿'))
  await fill('授权资料', '西厅南门')
  await authorize()
  await press('授权并续办')
  assert.equal(orders[0].op, 'continue')
  assert.equal(orders[0].continuedFrom, root.id)
  assert.doesNotMatch(JSON.stringify(orders[0]), /仅旧单可见的反馈|reworkOf|includeDraft|deliveryVersion/)
})
