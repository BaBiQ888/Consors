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
  assert.fail('等待续办界面超时')
}

async function desk(t, mock = false) {
  const client = 'b'.repeat(48)
  const settings = config({ CONSORS_MODEL: 'controlled' }, true)
  const transport = () => assert.fail('不得调用外部服务')
  const duty = openDuty({ settings, path: ':memory:', transport })
  const harness = openHarness({
    path: ':memory:', settings, duty, transport: mock ? transport : reviewTransport, env: {},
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
      if (data.op === 'submit' || data.op === 'continue') orders.push(data)
      if (mock && data.op === 'read') return Response.json({ tasks, employees: [], sessions: [] })
      if (mock && data.op === 'continue')
        return Response.json({ accepted: true, id: data.id, continuedFrom: 'different' })
      return Response.json(await harness.request(data))
    },
  })
  if (mock) {
    const team = ui.company().staff.slice(0, 2).map((s) => s.id)
    tasks.push({
      id: 'initial', root: 'initial', owner: team[0], team, phase: 'help', engine: 'model',
      created: 1, updated: 1, limit: 12, goal: '核对场地', attempts: 2,
      source: '旧资料', result: '请提供最新场地', usage: { input: 1, output: 1, unknown: 0 },
      origin: { kind: 'chat', id: 'oldchat' },
      tools: [{ id: 'oldtool', name: '整理', owners: team }],
      experienceOwners: team,
      history: [{ type: 'help', at: 1, text: '旧回执' }],
    })
  }
  await ui.click('经营工作台', 'nav button')
  await ui.click('自主派工', '.ws-menu button')
  const field = (name) => ui.d.querySelector('.hr-panel [aria-label="' + name + '"]')
  const press = (name) => ui.click(name, '.hr-panel button')
  const panel = () => ui.d.querySelector('.hr-panel').textContent
  const authorize = async () => {
    field('授权本工作单').click()
    await wait()
    assert.ok(field('授权本工作单').checked)
  }
  const source = async (value) => {
    const input = field('授权资料')
    Object.getOwnPropertyDescriptor(ui.w.HTMLTextAreaElement.prototype, 'value').set.call(input, value)
    input.dispatchEvent(new ui.w.Event('input', { bubbles: true }))
    await wait()
  }
  await until(() => field('授权本工作单') && !panel().includes('正在连接员工后台'))
  if (!mock) {
    await editOrder(ui, '工作目标', '核对开放日预约人数')
    await until(() => !field('授权本工作单').disabled)
  }
  return { ui, orders, tasks, field, press, panel, authorize, source }
}

test('M77 协商求助后补入确认行，新单独立授权交付，前后单双向可查', async (t) => {
  const { ui, orders, field, press, panel, authorize, source } = await desk(t)
  const complete = '周六开放。\n确认：预约名额为 28 人。\n入场请出示预约码。'
  await source(complete.replace('确认：预约名额为 28 人。\n', ''))
  await authorize()
  await press('授权并派工')
  await until(() => panel().includes('补充资料并续办'))
  await press('补充资料并续办')
  assert.equal(field('授权资料').value, '')
  assert.ok(field('工作目标').readOnly && field('工作单负责人').disabled)
  assert.equal(field('工作目标').value, orders[0].goal)
  assert.match(panel(), /请提供唯一且明确的确认行/)
  assert.ok(field('授权本工作单').disabled)
  await press('复制原文再编辑')
  assert.equal(field('授权资料').value, orders[0].source)
  await source(' ' + orders[0].source + '\n')
  assert.ok(field('授权本工作单').disabled)
  await source(complete)
  await authorize()
  await source(complete + '\n')
  assert.ok(!field('授权本工作单').checked)
  assert.equal(orders.length, 1)
  await authorize()
  await press('授权并续办')
  await until(() => ui.d.querySelector('.hr-result')?.textContent.includes('28 人'))
  assert.equal(orders.length, 2)
  const [old, fresh] = orders
  assert.equal(fresh.op, 'continue')
  assert.equal(fresh.continuedFrom, old.id)
  assert.notEqual(fresh.id, old.id)
  assert.equal(fresh.engine, 'model')
  assert.equal(fresh.limit, 24)
  assert.equal(fresh.negotiation, undefined)
  assert.equal(fresh.owner, old.owner)
  assert.deepEqual(fresh.employees, old.employees)
  assert.equal(field('选择后台工作单').value, fresh.id)
  await press('查看原求助单')
  assert.equal(field('选择后台工作单').value, old.id)
  assert.equal(ui.d.querySelector('.hr-tag').textContent, '已补料续办')
  assert.doesNotMatch(panel(), /补充资料并续办/)
  await press('查看续办单')
  await press('清除工作单')
  await press('确认清除')
  await until(() => panel().includes('返回工作单列表'))
  await press('返回工作单列表')
  assert.match(panel(), /续办单已清除或当前不可见/)
  assert.doesNotMatch(panel(), /补充资料并续办/)
})

test('M77 模型续办确认草稿替换，重新选人，不继承资料、来源与权限，拒绝串单回执', async (t) => {
  const { ui, tasks, orders, field, press, panel, authorize, source } = await desk(t, true)
  await source('其他草稿')
  await press('进入员工后台')
  await press('补充资料并续办')
  await press('保留当前草稿')
  await press('进入自主派工')
  assert.equal(field('授权资料').value, '其他草稿')
  await press('进入员工后台')
  await press('补充资料并续办')
  await press('替换草稿并续办')
  assert.doesNotMatch(panel(), /本地演练|整单决策上限/)
  assert.equal(ui.all('.hr-people input:checked').length, 1)
  assert.equal(field('授权资料').value, '')
  await source('场地变更为东厅。')
  await authorize()
  await press('授权并续办')
  await until(() => panel().includes('无法核对续办回执'))
  assert.equal(orders.length, 1)
  const [sent] = orders
  assert.equal(sent.op, 'continue')
  assert.equal(sent.continuedFrom, tasks[0].id)
  assert.equal(sent.engine, 'model')
  assert.equal(sent.employees.length, 1)
  assert.deepEqual(sent.grants, [])
  assert.doesNotMatch(JSON.stringify(sent), /旧资料|旧回执|oldchat|oldtool|请提供最新场地/)
  for (const key of ['origin', 'continuedBy', 'experience', 'history', 'result'])
    assert.ok(!(key in sent))
  assert.ok(!field('授权本工作单').checked)
  assert.ok(ui.btn('授权并续办').disabled)
  await press('取消续办')
  await press('进入自主派工')
  assert.equal(field('授权资料').value, '')
  assert.doesNotMatch(panel(), /授权并续办/)
})

test('M77 待核对的同事回执阻止续办，编辑期间旧单被其他页面续办后不能重复提交', async (t) => {
  const { ui, tasks, orders, field, press, panel, authorize, source } = await desk(t, true)
  const root = tasks[0]
  tasks.push({ ...root, id: 'child', owner: root.team[1], parent: root.id, phase: 'uncertain' })
  await press('进入员工后台')
  await press('刷新进度')
  await until(() => panel().includes('待核对回执'))
  assert.doesNotMatch(panel(), /补充资料并续办/)
  tasks.pop()
  await press('刷新进度')
  await until(() => panel().includes('补充资料并续办'))
  await press('补充资料并续办')
  await source('确认场地为西厅。')
  await authorize()
  root.continuedBy = 'another'
  ui.w.dispatchEvent(new ui.w.Event('storage'))
  await until(() => panel().includes('原工作单已续办'))
  assert.ok(field('授权本工作单').disabled)
  assert.equal(field('授权本工作单').checked, false)
  await press('授权并续办')
  assert.equal(orders.length, 0)
})
