import { historicalOrder, editOrder } from './desk-order-fixture.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { html, run, wait } from './browser-fixture.mjs'
import { load } from './load.mjs'
import { config, gatewayPage } from '../backend/dist/http/gateway.js'
import { openDuty } from '../backend/dist/modules/workforce/application/duty.js'
import { openHarness } from '../backend/dist/modules/employees/runtime.js'

const client = 'c'.repeat(48)
async function until(check) {
  for (let n = 0; n < 200; n++) {
    if (check()) return
    await wait()
  }
  assert.fail('等待协商界面超时')
}

async function desk(t, tasks) {
  const settings = config(tasks ? { CONSORS_MODEL: 'controlled' } : {}, true)
  const forbid = () => assert.fail('协商演练不得调用外部模型')
  const duty = openDuty({ settings, path: ':memory:', transport: forbid })
  const harness = openHarness({ path: ':memory:', settings, duty, transport: forbid, env: {} })
  t.after(() => {
    harness.close()
    duty.close()
  })
  let initialized = false
  const orders = []
  const ui = await run(t, undefined, {
    client,
    html: gatewayPage(html, settings, true),
    async fetch(url, options) {
      const data = JSON.parse(options.body)
      if (url === '/api/duty') {
        if (tasks && !initialized) {
          duty.request({
            client,
            company: data.company,
            action: 'limit',
            target: '',
            calls: 12,
            usd: null,
          })
          initialized = true
        }
        return Response.json(duty.request(data))
      }
      assert.equal(url, '/api/harness')
      if (data.op === 'submit') orders.push(data)
      return Response.json(
        tasks ? { tasks, employees: [], sessions: [] } : await harness.request(data),
      )
    },
  })
  await ui.click('经营工作台', 'nav button')
  await ui.click('自主派工', '.ws-menu button')
  const field = (name) => ui.d.querySelector('.hr-panel [aria-label="' + name + '"]')
  const press = (name) => ui.click(name, '.hr-panel button')
  const toggle = async (name) => {
    field(name).click()
    await wait()
  }
  await until(() => field('授权本工作单'))
  return { ui, press, field, orders, toggle, harness }
}

test('M74 历史协商单第二版只改派有分歧的分项，旧建议留在历史', async (t) => {
  const { ui, press, field, orders, harness } = await desk(t)
  assert.equal(field('协商与动态拆解'), null)
  assert.equal(field('多人并行复核'), null)
  assert.equal(field('整单决策上限'), null)
  assert.equal(orders.length, 0)
  assert.ok(ui.btn('授权并派工').disabled)
  const sent = await historicalOrder(harness, client, ui.company(), 'negotiation')
  await press('进入员工后台')
  await press('刷新进度')
  await until(
    () => ui.d.querySelector('.hr-result') && ui.d.querySelector('.hr-plan progress')?.value === 2,
  )
  assert.equal(orders.length, 0)
  assert.equal(sent.engine, 'local')
  assert.equal(sent.negotiation, true)
  assert.equal(sent.parallelReviews, undefined)
  assert.equal(sent.employees.length, 3)
  assert.equal(sent.approved, true)
  assert.match(ui.d.querySelector('.hr-result').textContent, /第 3 行.*28 人/)
  assert.doesNotMatch(ui.d.querySelector('.hr-result').textContent, /36 人/)
  const verify = () => {
    assert.match(ui.d.querySelector('.hr-plan h3').textContent, /第 2 版/)
    const cards = ui.all('.hr-plan article')
    assert.equal(cards.length, 2)
    assert.match(cards[0].textContent, /沿用第 1 版[\s\S]*第 1 行/)
    assert.match(cards[1].textContent, /改派[\s\S]*第 3 行.*28 人/)
    assert.doesNotMatch(cards[1].textContent, /36 人/)
    assert.ok(
      cards.every((el) => el.querySelector('b').textContent.includes(sent.employees[1].name)),
    )
    assert.match(ui.d.querySelector('.hr-plan-past').textContent, /已替换 · 需要帮助[\s\S]*36 人/)
  }
  verify()
  await press('查看同事协作')
  verify()
})

test('M74 模型派工在目标、材料和协作范围变化后重新确认，不带演练参数', async (t) => {
  const { ui, press, field, orders, toggle } = await desk(t, [])
  const consent = field('授权本工作单')
  assert.ok(consent.disabled)
  assert.equal(field('整单决策上限'), null)
  assert.doesNotMatch(ui.d.querySelector('.hr-panel').textContent, /载入协商示例|本地演练/)
  await editOrder(ui, '工作目标', '核对开放日信息')
  await until(() => !consent.disabled)
  await toggle('授权本工作单')
  await editOrder(ui, '授权资料', '自己的资料')
  assert.equal(consent.checked, false)
  await toggle('授权本工作单')
  await editOrder(ui, '工作目标', '核对人数')
  assert.equal(consent.checked, false)
  await toggle('授权本工作单')
  await toggle('允许' + ui.company().staff[1].name + '参与')
  assert.equal(consent.checked, false)
  assert.equal(orders.length, 0)
  await toggle('授权本工作单')
  await press('授权并派工')
  await until(() => orders.length === 1)
  assert.equal(orders[0].engine, 'model')
  assert.equal(orders[0].employees.length, 2)
  assert.equal(orders[0].source, '自己的资料')
  assert.equal(orders[0].goal, '核对人数')
  assert.equal(orders[0].limit, 24)
  assert.ok(!('negotiation' in orders[0]) && !('parallelReviews' in orders[0]))
})

const event = (type, version, part, peer, text, outcome) => ({
  name: 'plan_work',
  at: 1,
  call: 'call' + version,
  version,
  type,
  peer,
  part,
  text,
  outcome,
})
const initial = [
  event('plan', 1, undefined, undefined, '按项目分工'),
  event('sent', 1, '日期', 'b', '核对日期'),
  event('sent', 1, '场地', 'c', '核对场地'),
  event('reply', 1, '场地', 'c', '原场地', 'done'),
  event('reply', 1, '日期', 'b', '周六', 'done'),
  event('plan', 2, undefined, undefined, '复核场地，增加接待'),
  event('sent', 2, '场地', 'b', '查最新安排'),
  event('sent', 2, '接待', 'c', '查接待安排'),
]
test('M74 同毫秒逆序、改派和重复回信按当前版本、调用、分项和员工匹配', async () => {
  const { workPlan74 } = await load('frontend/modules/employees/hooks/harnessClient.ts')
  const history = [
    ...initial,
    event('reply', 1, '场地', 'c', '旧回复', 'done'),
    { ...event('reply', 2, '场地', 'b', '错误调用', 'done'), call: 'call1' },
    event('reply', 2, '场地', 'c', '串项', 'done'),
    event('reply', 2, '接待', 'c', '请补资料', 'help'),
    event('reply', 2, '接待', 'c', '重复', 'done'),
  ]
  const original = structuredClone(history)
  const { versions, current } = workPlan74(history)
  assert.equal(versions.length, 2)
  assert.equal(current.size, 3)
  assert.equal(current.get('日期').answer.text, '周六')
  assert.equal(current.get('场地').answer, undefined)
  assert.equal(current.get('接待').answer.text, '请补资料')
  assert.deepEqual(history, original)
})

test('M74 等待重派期间不沿用旧答复，未转交的回信及子单日志不渲染', async (t) => {
  const root = {
    id: 'job',
    root: 'job',
    owner: 'lead',
    team: ['lead', 'b', 'c'],
    engine: 'model',
    phase: 'waiting',
    limit: 12,
    attempts: 2,
    created: 1,
    goal: '核对安排',
    usage: { input: 0, output: 0, unknown: 0 },
    history: [...initial, event('reply', 2, '接待', 'c', '受限原文', 'withheld')],
  }
  const child = {
    ...root,
    parent: 'job',
    id: 'child',
    owner: 'c',
    phase: 'done',
    result: '受限结果',
    history: [
      event('received', 2, '接待', 'lead', '核对接待'),
      { type: 'finish', at: 1, text: '受限结果' },
    ],
  }
  const { ui, press } = await desk(t, [root, child])
  await press('进入员工后台')
  const cards = ui.all('.hr-plan article')
  assert.match(cards[0].textContent, /沿用第 1 版/)
  assert.match(cards[1].textContent, /等待回复/)
  assert.doesNotMatch(cards[1].textContent, /原场地/)
  assert.match(cards[2].textContent, /未转交/)
  const bar = ui.d.querySelector('.hr-plan progress')
  assert.equal(bar.max, 3)
  assert.equal(bar.value, 1)
  assert.doesNotMatch(ui.d.querySelector('.hr-panel').textContent, /受限/)
})
