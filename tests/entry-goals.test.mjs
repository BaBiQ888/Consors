import assert from 'node:assert/strict'
import { test } from 'node:test'
import { config, createHandler } from '../backend/dist/http/gateway.js'
import { openDuty } from '../backend/dist/modules/workforce/application/duty.js'
import { openHarness } from '../backend/dist/modules/employees/runtime.js'
import { html, run, wait } from './browser-fixture.mjs'
import { call } from './work-order-fixture.mjs'
import { load } from './load.mjs'

const office = await load('shared/domain/office/model.ts')
const { goalScope, goalVersion } = await load('frontend/modules/employees/application/goalScope.ts')
const notice = '书店周四开门。'

async function local(t, { solo = false, legacy = false } = {}) {
  const initial = office.firstSave()
  if (solo) initial.companies[0].staff.splice(1)
  const scope = { company: initial.active, client: 'a'.repeat(48) }
  const settings = config({ CONSORS_MODEL: 'goal-fixture' })
  const duty = openDuty({ settings, path: ':memory:', transport: assert.fail })
  const orders = []
  const seen = []
  const harness = openHarness({
    settings, duty, path: ':memory:', env: {},
    async transport(url, options) {
      assert.equal(url, settings.endpoint)
      const input = JSON.parse(JSON.parse(options.body).messages.at(-1).content)
      seen.push(input)
      const evidence = input.history.find((item) => item.name === 'read_source')
      if (!evidence) return call('read_source')
      return evidence.text.includes(notice)
        ? call('finish', { text: '周四可以前往。' })
        : call('help', { text: '请确认营业日期。' })
    },
  })
  t.after(() => {
    harness.close()
    duty.close()
  })
  duty.request({ ...scope, action: 'limit', target: '', calls: 8, usd: null })
  const handle = createHandler(settings, html, assert.fail, duty, undefined, harness)
  const { origin } = settings
  const host = new URL(origin).host
  const page = await (await handle(new Request(origin, { headers: { host } }))).text()
  const ui = await run(t, initial, {
    client: scope.client,
    html: legacy ? page.replace(' data-entry-feedback="1"', '') : page,
    fetch(path, init) {
      const { command } = JSON.parse(init.body)
      if (command?.op === 'submit') orders.push(command)
      return handle(new Request(origin + path, { ...init, headers: { ...init.headers, host, origin } }))
    },
  })
  const field = (name) => ui.d.querySelector('[aria-label="' + name + '"]')
  const edit = async (name, value) => {
    const el = field(name)
    assert.ok(el, name)
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, value)
    el.dispatchEvent(new ui.w.Event('input', { bubbles: true }))
    await wait()
  }
  async function until(condition) {
    for (let i = 0; i < 130; i++) {
      if (condition()) return
      if (i === 20) ui.d.querySelector('.entry-tools button')?.click()
      await wait()
    }
    assert.fail(ui.d.querySelector('dialog')?.textContent.slice(-500) || '入口未就绪')
  }
  // One button sends the order; attached material goes along by default (M118).
  const main = (name) => [...ui.d.querySelectorAll('button')].find((b) => b.textContent === name)
  const grant = () => field('授权本次自主工作')
  async function open(kind) {
    const details = ui.d.querySelector('[data-entry-kind="' + kind + '"]')
    assert.ok(details, kind)
    if (!details.open) details.querySelector('summary').click()
    await until(() => main('派工') && !main('派工').disabled)
    assert.equal(grant(), null)
    assert.equal(field('附带本次资料').checked, true)
  }
  async function send() {
    main('派工').click()
    await wait()
    if (main('确认派工')) {
      main('确认派工').click()
      await wait()
    }
  }
  return { ...ui, seen, orders, grant, open, send, field, edit, until,
    ledger: () => duty.request({ ...scope, action: 'sync' }),
    request: (command) => harness.request({ ...scope, ...command }) }
}

test('M88 单员工可直接按目标派工，验收后另存，不创建固定分工或重复计费', async (t) => {
  const ui = await local(t, { solo: true })
  await ui.click('目标派工')
  assert.equal(ui.d.querySelector('.plan-confirm'), null)
  assert.equal(ui.d.querySelector('.plan-options'), null)
  await ui.edit('团队目标', '什么时候可以前往？')
  await ui.edit('派工资料', notice)
  await ui.open('mission')
  assert.equal(ui.seen.length, 0)
  await ui.send()
  await ui.until(() => [...(ui.d?.querySelectorAll('button') ?? [])].some((b) => b.textContent === '验收交稿'))
  assert.equal(ui.orders.length, 1)
  const [order] = ui.orders
  assert.equal(order.origin.kind, 'mission')
  assert.equal(order.origin.id, order.owner)
  assert.match(order.origin.version, /^[a-f0-9]{64}$/)
  assert.equal(order.employees.length, 1)
  assert.equal(order.source, notice)
  assert.equal(order.limit, 24)
  assert.equal(ui.d.querySelector('[aria-label="自主决策上限"]'), null)
  assert.equal(order.plan, undefined)
  assert.doesNotMatch(JSON.stringify(ui.seen[0]), /书店周四开门/)
  assert.match(JSON.stringify(ui.seen[1]), /书店周四开门/)
  await ui.click('验收交稿')
  await ui.until(() => ui.d.querySelector('.entry-work').textContent.includes('另存到文件中心'))
  assert.equal(ui.company().tasks.length, 0)
  await ui.click('另存到文件中心')
  await ui.until(() => ui.company().tasks.length === 1)
  const [saved] = ui.company().tasks
  assert.equal(saved.work.attempt, order.id)
  assert.equal(saved.work.body, '周四可以前往。')
  assert.doesNotMatch(JSON.stringify(saved), /书店周四开门/)
  assert.equal(ui.ledger().totals.used, 2)
})

test('M88 主管切换执行方式需重新授权，未选资料不外发，缺料转求助', async (t) => {
  const ui = await local(t)
  await ui.click('主管托管')
  await ui.edit('团队目标', '何时营业？')
  await ui.edit('派工资料', notice)
  await ui.open('delegate')
  assert.equal(ui.field('允许阿言参与本单').checked, false)
  ui.field('允许阿言参与本单').click()
  await wait()
  // A confirmation raised for this order disappears when the mode changes.
  const card = () => ui.d.querySelector('.office-confirm')
  await ui.until(() => [...ui.d.querySelectorAll('button')].some((b) => b.textContent === '派工' && !b.disabled))
  await ui.click('派工')
  await ui.until(card)
  assert.equal(ui.orders.length, 0)
  await ui.click('固定分工')
  assert.equal(ui.d.querySelector('.plan-confirm input').checked, false)
  assert.equal(card(), null)
  await ui.click('自主执行')
  await ui.open('delegate')
  assert.equal(ui.field('允许阿言参与本单').checked, false)
  // Taking the material out keeps it from the order.
  ui.field('附带本次资料').click()
  await wait()
  assert.equal(ui.orders.length, 0)
  await ui.send()
  await ui.until(() => ui.seen.length === 2)
  const [order] = ui.orders
  assert.equal(order.origin.kind, 'delegate')
  assert.equal(order.origin.id, ui.company().staff[1].id)
  assert.equal(order.employees.length, 1)
  assert.equal(order.source, '')
  assert.equal(order.delegation, undefined)
  assert.doesNotMatch(JSON.stringify(ui.seen), /书店周四开门/)
  const board = await ui.request({ op: 'read' })
  assert.equal(board.tasks[0].phase, 'help')
  assert.equal(ui.company().tasks.length, 0)
  await assert.rejects(ui.request({ ...order, id: 'spoof', origin: { ...order.origin, id: 'other' } }))
  const employees = structuredClone(order.employees)
  employees[0].profile.tools = employees[0].profile.tools.filter((tool) => tool !== 'plan_team')
  await assert.rejects(ui.request({ ...order, id: 'revoked', employees }))
  assert.equal(ui.ledger().totals.used, 2)
})

test('M88 旧服务保留固定派工，负责人资格变化后原来源版本失效', async (t) => {
  const ui = await local(t, { legacy: true })
  await ui.click('目标派工')
  assert.ok(ui.d.querySelector('.plan-confirm'))
  assert.equal(ui.d.querySelector('[data-entry-kind="mission"]'), null)
  const company = ui.company()
  const lead = company.staff[1]
  assert.equal(goalScope(company, 'delegate').leads[0].id, lead.id)
  const before = goalVersion(company, lead.id, 'delegate')
  assert.ok(before)
  lead.role = '内容主管（代）'
  assert.notEqual(goalVersion(company, lead.id, 'delegate'), before)
  lead.agent = { model: '', system: '', tools: ['draft_markdown'] }
  assert.equal(goalVersion(company, lead.id, 'delegate'), '')
  assert.ok(goalVersion(company, lead.id, 'mission'))
  lead.agent.model = null
  assert.equal(goalVersion(company, lead.id, 'mission'), '')
  assert.equal(ui.seen.length, 0)
})
