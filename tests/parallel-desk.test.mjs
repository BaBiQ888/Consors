import { test } from 'node:test'
import assert from 'node:assert/strict'
import { html, run, wait } from './browser-fixture.mjs'
import { load } from './load.mjs'
import { config, gatewayPage } from '../backend/dist/http/gateway.js'
import { openDuty } from '../backend/dist/modules/workforce/application/duty.js'
import { openHarness } from '../backend/dist/modules/employees/runtime.js'

const client = 'e'.repeat(48)
async function until(ready) {
  for (let i = 0; i < 200; i++) {
    if (ready()) return
    await wait()
  }
  assert.fail('等待复核面板超时')
}

async function desk(t, snapshot) {
  const settings = config(snapshot ? { CONSORS_MODEL: 'controlled' } : {}, true)
  const forbid = () => assert.fail('演练不可请求外部服务')
  const duty = openDuty({ path: ':memory:', settings, transport: forbid })
  const harness = openHarness({ path: ':memory:', settings, duty, transport: forbid, env: {} })
  t.after(() => {
    harness.close()
    duty.close()
  })
  const submits = []
  let initialized = false
  const ui = await run(t, undefined, {
    client,
    html: gatewayPage(html, settings, true),
    async fetch(url, opts) {
      const data = JSON.parse(opts.body)
      if (url === '/api/duty') {
        if (snapshot && !initialized) {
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
      if (data.op === 'submit') submits.push(data)
      return Response.json(snapshot ? snapshot : await harness.request(data))
    },
  })
  await ui.click('经营工作台', 'nav button')
  await ui.click('自主派工', '.hr-intro button')
  const field = (label) => ui.d.querySelector('.hr-panel [aria-label="' + label + '"]')
  const press = (label) => ui.click(label, '.hr-panel button')
  const authorize = () => field('授权本工作单')
  const check = async (label) => {
    field(label).click()
    await wait()
  }
  await until(() => authorize() && !authorize().disabled)
  return { ui, field, press, authorize, submits, check, harness }
}

test('M73 三人示例经授权只发一单，两个独立回信和原文行号可从后台及协作页核对', async (t) => {
  const { ui, field, press, authorize, submits, check, harness } = await desk(t)
  assert.equal(field('多人并行复核').checked, false)
  assert.equal(ui.all('.hr-people input:checked').length, 2)
  await press('载入三人示例')
  assert.equal(field('多人并行复核').checked, true)
  assert.equal(ui.all('.hr-people input:checked').length, 3)
  assert.equal(field('整单决策上限').value, '8')
  assert.equal(authorize().checked, false)
  assert.ok(ui.btn('授权并派工').disabled)
  assert.equal(submits.length, 0)
  await check('授权本工作单')
  await press('授权并派工')
  await until(
    () =>
      ui.d.querySelector('.hr-review progress')?.value === 2 && ui.d.querySelector('.hr-result'),
  )
  assert.equal(submits.length, 1)
  const [order] = submits
  assert.equal(order.engine, 'local')
  assert.equal(order.parallelReviews, true)
  assert.equal(order.approved, true)
  assert.equal(order.employees.length, 3)
  assert.deepEqual(order.grants, [])
  const state = await harness.request({ client, company: order.company, op: 'read' })
  assert.equal(state.tasks.length, 3)
  assert.deepEqual(state.sessions.map((s) => s.turns).sort(), [2, 2, 4])
  const cards = ui.all('.hr-review article')
  assert.equal(cards.length, 2)
  assert.match(cards[0].textContent, /第 1、3 行[\s\S]*〔第 1 行〕[\s\S]*〔第 3 行〕/)
  assert.match(cards[1].textContent, /第 2、4 行[\s\S]*〔第 2 行〕[\s\S]*〔第 4 行〕/)
  assert.doesNotMatch(cards[0].textContent, /36 个预约名额/)
  await press('查看同事协作')
  assert.match(ui.d.querySelector('.hr-review').textContent, /已回信 2 \/ 2/)
  assert.equal(ui.all('.hr-events li').length, 6)
})

test('M73 人员、轮次、原文与模式修改都撤销确认，模型模式不会继承演练开关', async (t) => {
  const { ui, field, press, authorize, check, submits } = await desk(t, {
    tasks: [],
    sessions: [],
    employees: [],
  })
  await check('授权本工作单')
  await check('多人并行复核')
  assert.ok(!authorize().checked && authorize().disabled)
  await press('载入三人示例')
  await check('授权本工作单')
  const limit = field('整单决策上限')
  async function select(value) {
    limit.value = value
    limit.dispatchEvent(new ui.w.Event('change', { bubbles: true }))
    await wait()
  }
  await select('6')
  assert.ok(!authorize().checked && authorize().disabled)
  await select('8')
  await check('授权本工作单')
  ui.all('.hr-people input:checked').at(-1).click()
  await wait()
  assert.ok(!authorize().checked && authorize().disabled)
  await press('载入三人示例')
  await check('授权本工作单')
  const source = field('授权资料')
  Object.getOwnPropertyDescriptor(ui.w.HTMLTextAreaElement.prototype, 'value').set.call(
    source,
    '自定义材料',
  )
  source.dispatchEvent(new ui.w.Event('input', { bubbles: true }))
  await wait()
  assert.ok(!authorize().checked && ui.btn('授权并派工').disabled)
  await press('载入三人示例')
  assert.equal(source.value, '自定义材料')
  assert.ok(authorize().disabled)
  await press('保留当前输入')
  assert.equal(source.value, '自定义材料')
  await check('授权本工作单')
  await press('员工模型')
  assert.ok(!authorize().checked && !field('多人并行复核'))
  assert.equal(submits.length, 0)
  await until(() => !authorize().disabled)
  await check('授权本工作单')
  await press('授权并派工')
  await until(() => submits.length === 1)
  assert.equal(submits[0].engine, 'model')
  assert.equal(Object.hasOwn(submits[0], 'parallelReviews'), false)
})

const event = (type, peer, text, call = 'shared', outcome) => ({
  type,
  name: 'request_reviews',
  peer,
  text,
  call,
  at: 1,
  outcome,
})
test('M73 同毫秒嵌套组、同人多次复核和逆序回信都按发件单、调用和同事配对', async () => {
  const { timeline70, reviewGroups73 } = await load(
    'frontend/modules/employees/hooks/harnessClient.ts',
  )
  const root = {
    id: 'order',
    owner: 'a',
    history: [
      event('sent', 'b', '问乙'),
      event('sent', 'c', '问丙'),
      event('reply', 'c', '丙先回'),
      event('reply', 'b', '乙后回'),
      event('sent', 'b', '再问乙', 'later'),
      event('sent', 'c', '再问丙', 'later'),
      event('reply', 'b', '乙再次回复', 'later', 'help'),
    ],
  }
  const child = (id, owner, parent, peer, text) => ({
    id,
    owner,
    parent,
    history: [event('received', peer, text)],
  })
  const b = child('b1', 'b', 'order', 'a', '问乙')
  b.history.push(
    event('sent', 'd', '问丁'),
    event('sent', 'e', '问戊'),
    event('reply', 'e', '戊回'),
    event('reply', 'd', '丁回'),
  )
  const c = child('c1', 'c', 'order', 'a', '问丙')
  const group = [
    b,
    c,
    child('e1', 'e', 'b1', 'b', '问戊'),
    root,
    child('d1', 'd', 'b1', 'b', '问丁'),
  ]
  const original = structuredClone(group)
  const timeline = timeline70(group)
  assert.deepEqual(
    timeline.map((r) => r.text),
    [
      '问乙',
      '问丙',
      '问丙',
      '丙先回',
      '问乙',
      '问丁',
      '问戊',
      '问戊',
      '戊回',
      '问丁',
      '丁回',
      '乙后回',
      '再问乙',
      '再问丙',
      '乙再次回复',
    ],
  )
  const groups = reviewGroups73(timeline)
  assert.equal(new Set(groups.map((g) => g.key)).size, 3)
  assert.deepEqual(
    groups.map((g) => g.requests.map((r) => r.answer?.text)),
    [
      ['乙后回', '丙先回'],
      ['丁回', '戊回'],
      ['乙再次回复', undefined],
    ],
  )
  assert.equal(groups[2].requests[0].answer.outcome, 'help')
  assert.deepEqual(group, original)
})

test('M73 求助与未转交按服务端状态展示，未回信成员保持等待', async (t) => {
  const root = {
    id: 'order',
    root: 'order',
    owner: 'lead',
    phase: 'waiting',
    engine: 'model',
    created: 1,
    team: ['lead', 'b', 'c', 'd'],
    goal: '核对材料',
    attempts: 1,
    limit: 12,
    usage: { input: 0, output: 0, unknown: 0 },
    history: [
      event('sent', 'b', '核对名额'),
      event('sent', 'c', '核对场地'),
      event('sent', 'd', '核对日期'),
      event('reply', 'c', '不得展示的原回复', 'shared', 'withheld'),
      event('reply', 'b', '缺少原始记录', 'shared', 'help'),
    ],
  }
  const { ui, press } = await desk(t, {
    tasks: [root],
    sessions: [],
    employees: root.team.map((id) => ({ id, name: id })),
  })
  await press('进入同事协作')
  const cards = ui.all('.hr-review article')
  assert.match(cards[0].textContent, /需要帮助[\s\S]*缺少原始记录/)
  assert.match(cards[1].textContent, /权限变化，未转交/)
  assert.match(cards[2].textContent, /等待回复/)
  assert.equal(ui.d.querySelector('.hr-review progress').value, 2)
  assert.doesNotMatch(ui.d.querySelector('.hr-panel').textContent, /不得展示的原回复/)
})
