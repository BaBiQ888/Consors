import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { config, createHandler } from '../backend/dist/http/gateway.js'
import { openHarness } from '../backend/dist/modules/employees/runtime.js'
import { createSessions } from '../backend/dist/modules/employees/application/sessions.js'
import { openEmployeeRepository } from '../backend/dist/modules/employees/application/recovery.js'
import { createKernel } from '../backend/dist/modules/runtime/kernel.js'
import { openDuty } from '../backend/dist/modules/workforce/application/duty.js'
import { html, run, wait } from './browser-fixture.mjs'
import { load } from './load.mjs'
import { call } from './work-order-fixture.mjs'

const office = await load('shared/domain/office/model.ts')
const material = '图书室周五开门。'
const result = '已核对，周五可以前往。'

async function hosted(t, panel, decide) {
  const initial = office.firstSave()
  const identity = { company: initial.active, client: 'e'.repeat(48) }
  const settings = config({ CONSORS_MODEL: 'controlled-81' })
  const store = openEmployeeRepository(':memory:')
  const sessions = createSessions(store.sessionStore)
  const kernel = createKernel(sessions)
  const duty = openDuty({
    settings,
    sessions,
    kernel,
    path: ':memory:',
    clock: () => 1_800_000_000_000,
    transport: assert.fail,
  })
  const commands = []
  const seen = []
  const harness = openHarness({
    settings,
    store,
    sessions,
    kernel,
    duty,
    env: {},
    async transport(url, options) {
      assert.equal(url, settings.endpoint)
      const input = JSON.parse(JSON.parse(options.body).messages.at(-1).content)
      seen.push(input)
      if (decide) return decide(input, JSON.parse(options.body).tools.map((t) => t.function))
      if (!input.history.length) return call('read_source')
      return input.history.some((e) => e.text?.includes(material))
        ? call('finish', { text: result })
        : call('help', { text: '请提供开放安排。' })
    },
  })
  duty.connectSchedule(harness)
  t.after(() => {
    harness.close()
    duty.close()
    sessions.close()
    store.close()
  })
  duty.request({ ...identity, action: 'limit', target: '', calls: 20, usd: null })
  const handle = createHandler(settings, html, assert.fail, duty, undefined, harness)
  const { origin } = settings
  const host = new URL(origin).host
  const page = await handle(new Request(origin, { headers: { host } }))
  const ui = await run(t, initial, {
    client: identity.client,
    html: await page.text(),
    fetch(path, init) {
      const { command } = JSON.parse(init.body)
      if (command) commands.push(command)
      return handle(
        new Request(origin + path, { ...init, headers: { ...init.headers, host, origin } }),
      )
    },
  })
  const field = (name) => ui.d.querySelector('[aria-label="' + name + '"]')
  const edit = async (name, text) => {
    const el = field(name)
    assert.ok(el, name)
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, text)
    el.dispatchEvent(
      new ui.w.Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }),
    )
    await wait()
  }
  const until = async (condition) => {
    for (let i = 0; i < 150; i++) {
      if (condition()) return
      if (i === 20) ui.d.querySelector('.entry-tools button')?.click()
      await wait()
    }
    assert.fail(ui.d.querySelector('.ws-body')?.textContent.slice(-950) || '经营工作台未就绪')
  }
  // One button sends the order (M118); a card appears only when the owner must decide.
  const main = (label) => [...ui.d.querySelectorAll('button')].find((b) => b.textContent === label)
  const authorize = async (label = '派工') => {
    await until(() => main(label) && !main(label).disabled)
    assert.equal(field('授权本次自主工作'), null)
  }
  const send = async (label = '派工') => {
    await authorize(label)
    main(label).click()
    await wait()
    if (main('确认派工')) {
      main('确认派工').click()
      await wait()
    }
  }
  // Attached material goes along by default; tests set it explicitly.
  const attach = async (on) => {
    if (field('附带本次资料').checked !== on) {
      field('附带本次资料').click()
      await wait()
    }
  }
  await ui.click('经营工作台', 'nav button')
  ui.d.querySelector('[data-module="' + panel + '"]').click()
  await wait()
  return {
    ...ui,
    edit,
    until,
    field,
    authorize,
    send,
    attach,
    commands,
    seen,
    board: () => harness.request({ ...identity, op: 'read' }),
    ledger: () => duty.request({ ...identity, action: 'sync' }),
  }
}

async function archive(ui, id, used = 2, expected = result) {
  const record = () => ui.d.querySelector('[data-entry-order="' + id + '"]')
  await ui.until(() => [...(record()?.querySelectorAll('button') ?? [])].some((b) => b.textContent === '验收交稿'))
  assert.equal(record().querySelector('.entry-result').textContent, expected)
  // Pressing the button is the acceptance; there is no separate checkbox (M118).
  assert.equal(ui.btn('验收交稿').disabled, false)
  await ui.click('验收交稿')
  await ui.until(() => record()?.textContent.includes('另存到文件中心'))
  assert.equal(ui.company().tasks.length, 0)
  await ui.click('另存到文件中心')
  await ui.until(() => ui.company().tasks.length === 1)
  const saved = ui.company().tasks[0]
  assert.equal(saved.work.attempt, id)
  assert.equal(saved.work.body, expected)
  assert.equal(saved.state, 'done')
  assert.doesNotMatch(JSON.stringify(saved), /图书室周五开门/)
  assert.equal(office.restore(office.backup(ui.company()), []).tasks.length, 1)
  assert.match(record().textContent, /已采用/)
  assert.equal(ui.ledger().totals.used, used)
}

test('M81 团队仅授权选定员工和资料，主管可自行核对交稿，另存不创建旧流程和额外费用', async (t) => {
  const ui = await hosted(t, 13)
  await ui.edit('协作目标', '确认周五能否前往')
  await ui.edit('协作原文', material)
  if (!ui.d.querySelector('.m13-team input:checked')) {
    ui.d.querySelector('.m13-team input').click()
    await wait()
  }
  ui.d.querySelector('[data-entry-kind="team"] > summary').click()
  await ui.until(() => ui.field('附带本次资料'))
  assert.equal(ui.field('附带本次资料').checked, true)
  const member = ui.d.querySelector('[aria-label^="允许"][aria-label$="参与本单"]')
  assert.equal(member.checked, false)
  member.click()
  await wait()
  await ui.attach(true)
  await ui.authorize()
  assert.equal(ui.seen.length, 0)
  await ui.send()
  const orders = ui.commands.filter((c) => c.op === 'submit')
  assert.equal(orders.length, 1)
  const [order] = orders
  assert.equal(order.origin.kind, 'team')
  assert.equal(order.origin.id, 'collaboration')
  assert.equal(order.owner, ui.field('协作主管').value)
  assert.equal(order.employees.length, 2)
  assert.equal(order.source, material)
  assert.deepEqual(order.grants, [])
  await archive(ui, order.id)
  await ui.edit('协作目标', '核实下周安排')
  assert.equal(ui.d.querySelector('[aria-label^="允许"][aria-label$="参与本单"]').checked, false)
  // The next order defaults to the source material again; taking it out keeps it private.
  assert.equal(ui.field('附带本次资料').checked, true)
  await ui.attach(false)
  await ui.send()
  const latest = ui.commands.filter((c) => c.op === 'submit').at(-1)
  assert.equal(latest.employees.length, 1)
  assert.equal(latest.source, '')
  await ui.until(() =>
    ui.d
      .querySelector('[data-entry-order="' + latest.id + '"]')
      ?.textContent.includes('请提供开放安排'),
  )
  assert.equal(ui.company().tasks.length, 1)
  assert.doesNotMatch(JSON.stringify(ui.seen.slice(2)), /图书室周五开门/)
  assert.equal(ui.commands.filter((c) => c.action === 'team').length, 0)
  assert.equal(ui.company().m13?.runs?.length || 0, 0)
})

test('M81 周期授权与立即执行分开确认，跨面板保留计划、暂停、恢复、验收和撤销', async (t) => {
  const ui = await hosted(t, 12)
  await ui.click('周期任务', '.ws-body button')
  await ui.click('新建自主周期计划')
  await ui.edit('自主计划名', '每日核对')
  await ui.edit('自主计划目标', '核实开放安排')
  await ui.edit('自主计划资料', material)
  await ui.click('核对计划与模型授权')
  await ui.authorize('创建自主计划')
  await ui.click('返回修改计划')
  await ui.edit('自主计划次数', '2')
  await ui.click('核对计划与模型授权')
  await ui.authorize('创建自主计划')
  assert.equal(ui.field('本次自主资料').readOnly, true)
  await ui.send('创建自主计划')
  const plan = () => ui.ledger().schedules?.[0]
  await ui.until(() => ui.field('自主计划 · 每日核对'))
  const { id, input } = ui.commands.find((c) => c.action === 'schedule' && c.operation === 'create')
  assert.equal(input.order.id, id)
  assert.equal(input.order.limit, 24)
  assert.equal(input.order.employees.length, 1)
  assert.deepEqual(input.order.grants, [])
  assert.equal(input.order.source, material)
  assert.equal(plan().remaining, 2)
  assert.doesNotMatch(JSON.stringify(plan()), /图书室周五开门|核实开放安排/)
  await ui.click('暂停自主计划')
  await ui.until(() => plan().next === null)
  ui.d.querySelector('[data-module="35"]').click()
  await wait()
  await ui.click('持续巡检', '.ws-body button')
  await ui.click('恢复自主计划')
  await ui.until(() => !!plan().next)
  await ui.click('立即执行自主计划')
  assert.equal(ui.seen.length, 0)
  assert.equal(plan().remaining, 2)
  const before = ui.commands.length
  await ui.click('确认执行一次')
  await ui.until(() => plan().remaining === 1 && ui.seen.length === 2)
  await ui.until(() =>
    ui.commands.slice(before).some((c) => c.action === 'sync' && c.delta && c.since),
  )
  const order = plan().last
  ui.d.querySelector('[data-entry-kind="schedule"] > summary').click()
  await archive(ui, order)
  assert.equal(ui.commands.filter((c) => c.op === 'submit').length, 0)
  await ui.click('撤销自主计划')
  assert.equal(plan().id, id)
  await ui.click('确认撤销计划')
  await ui.until(() => !ui.field('自主计划 · 每日核对'))
  assert.equal(plan(), undefined)
  assert.equal(ui.company().tasks[0].work.attempt, order)
})

test('M82 团队从原入口邀请，先回应再取资料，交稿采用后不再计费', async (t) => {
  const privateReply = '仅供主管核对的同事回信'
  const ui = await hosted(t, 13, ({ history }) => {
    const request = history.find((e) => e.type === 'received')
    if (request) {
      if (!history.some((e) => e.type === 'answer'))
        return call('respond_invite', { version: request.version, decision: 'accept', text: '可以查证' })
      if (!history.some((e) => e.name === 'read_source')) return call('read_source')
      return call('finish', { text: privateReply })
    }
    if (history.some((e) => e.type === 'reply' && e.text === privateReply))
      return call('finish', { text: result })
    if (!history.length) return call('inspect_team')
    const peer = JSON.parse(history.at(-1).text).find((m) => m.available)
    return call('invite_work', {
      base: 0, reason: '征询核查意愿',
      requests: [{ to: peer.id, part: '日期', text: '请确认开门日。' }],
    })
  })
  await ui.edit('协作目标', '确认开门日')
  await ui.edit('协作原文', material)
  if (!ui.d.querySelector('.m13-team input:checked')) {
    ui.d.querySelector('.m13-team input').click()
    await wait()
  }
  ui.d.querySelector('[data-entry-kind="team"] > summary').click()
  await ui.until(() => ui.field('附带本次资料'))
  ui.d.querySelector('[aria-label^="允许"][aria-label$="参与本单"]').click()
  await wait()
  await ui.attach(true)
  await ui.send()
  await ui.until(() => [...(ui.d?.querySelectorAll('button') ?? [])].some((b) => b.textContent === '验收交稿'))
  const progress = ui.field('当前邀请进度')
  assert.match(progress.textContent, /已完成 1/)
  assert.ok(!progress.closest('article').textContent.includes(privateReply))
  const recipient = ui.seen.filter((input) => input.history[0]?.type === 'received')
  assert.equal(recipient.length, 3)
  assert.ok(!JSON.stringify(recipient[0]).includes(material))
  assert.ok(JSON.stringify(recipient.at(-1)).includes(material))
  await archive(ui, ui.commands.find((c) => c.op === 'submit').id, 6)
})

test('M83 团队原入口按人选用插件，停用后下一单不再提供，保留同一会话', async (t) => {
  const seen = []
  const answer = '核对结果为三天内可退货。'
  const ui = await hosted(t, 13, (input, tools) => {
    const plugin = tools.find(({ name }) => name.startsWith('plugin_'))
    seen.push(plugin)
    if (plugin && !input.history.length) return call(plugin.name)
    if (input.history.at(-1)?.text === '三天内可退货。')
      return call('finish', { outcome: 'tool', toolNames: [plugin.name], text: answer })
    return call('help', { text: '请确认售后期限。' })
  })
  await ui.edit('协作目标', '请核对退货期限')
  await ui.edit('协作原文', '三天内可退货。')
  if (!ui.d.querySelector('.m13-team input:checked')) {
    ui.d.querySelector('.m13-team input').click()
    await wait()
  }
  const company = ui.company().id
  const owner = ui.field('协作主管').value
  const plugin = JSON.parse(await readFile('shared/plugins/m55-aftercare.json', 'utf8'))
  function install(status) {
    const items = [{ plugin, status, owners: [owner] }]
    ui.w.localStorage.setItem('consors:plugins:v1:' + company, JSON.stringify({
      revision: '2.' + status, items,
    }))
    ui.w.dispatchEvent(new ui.w.Event('consors:plugin-change'))
  }
  install('enabled')
  ui.d.querySelector('[data-entry-kind="team"] > summary').click()
  const option = () => [...ui.d.querySelectorAll('[data-entry-kind="team"] label')]
    .find((el) => el.textContent.includes(plugin.name + '授权给'))?.querySelector('input')
  await ui.until(option)
  assert.equal(option().checked, false)
  option().click()
  await wait()
  await ui.attach(true)
  await ui.send()
  const orders = () => ui.commands.filter((cmd) => cmd.op === 'submit')
  const first = orders()[0]
  assert.deepEqual(first.grants.map((g) => [g.kind, g.owners]), [['plugin', [owner]]])
  await archive(ui, first.id, 2, answer)
  assert.ok(seen[0].description.includes('只读 · ' + plugin.version))
  install('disabled')
  await ui.until(() => !option())
  await ui.send()
  await ui.until(() => seen.length === 3)
  assert.equal(seen[2], undefined)
  assert.deepEqual(orders()[1].grants, [])
  assert.equal(orders()[1].owner, owner)
  const board = await ui.board()
  assert.equal(board.sessions.length, 1)
  assert.ok(board.tasks.every((job) => job.session === board.sessions[0].id))
  assert.equal(ui.ledger().totals.used, 3)
})
