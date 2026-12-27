import { fillProject } from './office-inputs.mjs'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { config, createHandler } from '../backend/dist/http/gateway.js'
import { openDuty } from '../backend/dist/modules/workforce/application/duty.js'
import { createSessions } from '../backend/dist/modules/employees/application/sessions.js'
import { openEmployeeRepository } from '../backend/dist/modules/employees/application/recovery.js'
import { createKernel } from '../backend/dist/modules/runtime/kernel.js'
import { openHarness } from '../backend/dist/modules/employees/runtime.js'
import { api } from '../shared/dist/contracts/api.js'
import { html, run, wait } from './browser-fixture.mjs'
import { call } from './work-order-fixture.mjs'
import { load } from './load.mjs'

const office = await load('shared/domain/office/model.ts')
const revision = await load('frontend/modules/projects/application/entryRevision.ts')
const document = '# 已复核的通知\n\n周五开放。'

async function until(ui, check) {
  for (let n = 0; n < 130; n++) {
    if (check()) return
    if (n === 24) ui.d.querySelector('.entry-tools button')?.click()
    await wait()
  }
  assert.fail(ui.d.querySelector('.entry-work')?.textContent.slice(-400) || '入口未就绪')
}

async function edit(ui, label, text) {
  const node = ui.d.querySelector('[aria-label="' + label + '"]')
  assert.ok(node, label)
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(node), 'value').set.call(node, text)
  node.dispatchEvent(new ui.w.Event('input', { bubbles: true }))
  await wait()
}

// The model sees only the source observation. Missing or contradictory evidence
// should change its next action without any branch in the product's UI.
async function hosted(t, initial = office.firstSave()) {
  const settings = config({ CONSORS_MODEL: 'controlled-81' })
  const client = 'b'.repeat(48)
  const company = initial.active
  const seen = []
  const commands = []
  const store = openEmployeeRepository(':memory:')
  const sessions = createSessions(store.sessionStore)
  const kernel = createKernel(sessions)
  const duty = openDuty({ path: ':memory:', settings, sessions, kernel, transport: assert.fail })
  duty.request({ client, company, action: 'limit', target: '', calls: 20, usd: null })
  const harness = openHarness({
    store,
    sessions,
    kernel,
    settings,
    duty,
    env: {},
    async transport(url, options) {
      assert.equal(url, settings.endpoint)
      const request = JSON.parse(options.body)
      const input = JSON.parse(request.messages.at(-1).content)
      seen.push(input)
      const source = input.history.find((row) => row.name === 'read_source')
      if (!source) return call('read_source')
      if (source.text.includes('没有提供资料')) return call('help', { text: '请补齐活动日程' })
      if (input.history.some((row) => row.name === 'find' && row.text.includes('周六')))
        return call('help', { text: '请先核实两份日期' })
      if (source.text.includes('周五') && source.text.includes('周六'))
        return call('find', { query: '周六' })
      return call('finish', { text: document })
    },
  })
  t.after(() => {
    harness.close()
    duty.close()
    sessions.close()
    store.close()
  })
  const handle = createHandler(settings, html, assert.fail, duty, undefined, harness)
  const { origin } = settings
  const host = new URL(origin).host
  const page = await handle(new Request(origin, { headers: { host } }))
  const ui = await run(t, initial, {
    client,
    html: await page.text(),
    async fetch(path, opts) {
      const body = JSON.parse(opts.body)
      if (path === api.agentRuntime) commands.push(body.command)
      return handle(
        new Request(origin + path, { ...opts, headers: { ...opts.headers, host, origin } }),
      )
    },
  })
  return {
    ...ui,
    seen,
    commands,
    ledger: () => duty.request({ client, company, action: 'sync' }),
    orders: () => commands.filter((row) => row.op === 'submit'),
  }
}

async function authorize(ui, kind, attach) {
  const details = ui.d.querySelector('details[data-entry-kind="' + kind + '"]')
  assert.ok(details, kind)
  if (!details.open) details.querySelector('summary').click()
  await dispatch(ui, details, attach)
  const order = ui.orders().at(-1)
  assert.equal(order.engine, 'model')
  assert.equal(order.employees.length, 1)
  assert.equal(order.origin.kind, kind)
  assert.match(order.origin.version, /^[a-f0-9]{64}$/)
  const record = () => details.querySelector('article[data-entry-order="' + order.id + '"]')
  await until(ui, () => record()?.querySelector('.entry-result'))
  return record
}

// One button sends the order (M118). Attached material goes along unless taken
// out; a confirmation card appears only when the owner must decide.
async function dispatch(ui, scope, attach = true, label = '派工') {
  const button = (name) => [...scope.querySelectorAll('button')].find((b) => b.textContent === name)
  await until(ui, () => button(label) && !button(label).disabled)
  const material = scope.querySelector('[aria-label="附带本次资料"]')
  if (material && material.checked !== attach) {
    material.click()
    await wait()
  }
  const count = ui.orders().length + ui.commands.filter((c) => c.op === 'rework' || c.op === 'continue').length
  button(label).click()
  await wait()
  if (button('确认派工')) {
    button('确认派工').click()
    await wait()
  }
  await until(ui, () => ui.orders().length + ui.commands.filter((c) => c.op === 'rework' || c.op === 'continue').length === count + 1)
}

async function accept(ui, record) {
  await ui.click('验收交稿')
  await until(ui, () => record()?.textContent.includes('已验收'))
}

test('M81 私聊原地派工与采用，智能处理和核查按各自证据求助，旧任务与账本不重写', async (t) => {
  const ui = await hosted(t)
  await ui.click('私聊交付')
  await edit(ui, '工作要求', '核对开放日期')
  await edit(ui, '参考资料', '书店只在周五开放。')
  const receipt = await authorize(ui, 'private', true)
  const order = ui.orders()[0]
  assert.equal(order.origin.id, order.owner)
  assert.equal(order.source, '书店只在周五开放。')
  assert.doesNotMatch(JSON.stringify(ui.seen[0]), /书店只在周五开放/)
  assert.match(JSON.stringify(ui.seen[1]), /书店只在周五开放/)
  const bell = () => ui.d.querySelector('header .m42-bell')?.getAttribute('aria-label')
  await until(ui, () => bell()?.includes('1 条未读'))
  assert.equal(ui.company().tasks.length, 0)
  await accept(ui, receipt)
  await until(ui, () => bell()?.includes('0 条未读'))
  assert.equal(ui.company().tasks.length, 0)
  const usage = receipt().querySelector(':scope > details > details')
  assert.match(usage.textContent, /用量与单号/)
  assert.equal(usage.open, false)
  assert.equal(receipt().querySelector('[aria-label="交稿文件名"]').value, '已复核的通知')
  await edit(ui, '交稿文件名', '开放/通知.md')
  await ui.click('另存到文件中心')
  await until(ui, () => ui.company().tasks.length === 1)
  const [saved] = ui.company().tasks
  assert.equal(saved.title, '开放通知')
  await ui.click('打开文件', '.entry-work button')
  assert.equal(receipt().querySelector('.reader h2')?.textContent, '已复核的通知')
  await ui.click('查看原文', '.reader button')
  assert.equal(receipt().querySelector('.reader textarea').value, document)
  assert.equal(receipt().querySelector('.reader textarea').readOnly, true)
  await ui.click('下载 Markdown', '.entry-work button')
  assert.equal(ui.downloads.at(-1).name, '开放通知.md')
  assert.equal(saved.work.attempt, order.id)
  assert.equal(saved.work.body, document)
  assert.doesNotMatch(JSON.stringify(saved), /书店只在周五开放/)
  assert.equal(office.restore(office.backup(ui.company()), []).tasks[0].state, 'done')
  assert.match(receipt().textContent, /已采用/)
  await ui.click('自主处理')
  const missing = await authorize(ui, 'agent', false)
  assert.match(missing().textContent, /请补齐活动日程/)
  assert.equal(ui.orders()[1].source, '')
  await ui.click('资料核查')
  await edit(ui, '参考资料', '通知甲说周五开放。\n通知乙说周六开放。')
  const conflict = await authorize(ui, 'audit', true)
  assert.match(conflict().textContent, /请先核实两份日期/)
  assert.doesNotMatch(JSON.stringify(ui.seen.slice(2)), /书店只在周五开放/)
  assert.deepEqual(ui.company().tasks, [saved])
  assert.equal(ui.ledger().totals.used, 7)
  assert.equal(ui.commands.filter((row) => row.action === 'submit').length, 0)
})

async function initialReview(t) {
  const ui = await run(t)
  await ui.click('会议', 'nav button')
  ui.d.querySelector('.project-entry').click()
  await wait()
  await fillProject(ui)
  ui.d.querySelector('.grant input').click()
  await wait()
  await ui.click('立项并开会')
  await until(ui, () => ui.d.querySelector('[aria-label="点名"]'))
  await ui.click('CEO 拍板')
  await ui.click('确认并派工')
  await until(ui, () => ui.company().projects[0].stage === 'review')
  assert.equal(ui.d.querySelector('.entry-work'), null)
  return ui.state()
}

test('M81 项目批注原地派工，采用只创建待审版本，未交付的求助不修改项目', async (t) => {
  const ui = await hosted(t, await initialReview(t))
  const original = ui.company().projects[0]
  const base = original.review.versions[0]
  await ui.click('项目', 'nav button')
  await ui.click('打开项目' + original.title)
  await ui.click('查看交付')
  await ui.click('批注返工')
  await edit(ui, '给编辑的批注', '修改开放时间')
  const missing = await authorize(ui, 'revision', false)
  assert.match(missing().textContent, /请补齐活动日程/)
  assert.deepEqual(ui.company().projects[0].review, original.review)
  const record = await authorize(ui, 'revision', true)
  const order = ui.orders().at(-1)
  assert.equal(order.source, base.body)
  assert.equal(order.origin.id, original.id)
  assert.equal(order.owner, original.members.editor.id)
  await accept(ui, record)
  assert.deepEqual(ui.company().projects[0].review, original.review)
  await edit(ui, '给编辑的批注', '尚未提交的新批注')
  await ui.click('采用为待审新版本')
  const current = () => ui.company().projects[0]
  await until(ui, () => current().review.versions.length === 2)
  const [first, second] = current().review.versions
  assert.deepEqual(first, base)
  assert.equal(second.parent, 1)
  assert.equal(second.body, document)
  assert.equal(second.task, order.id)
  assert.match(second.note, /修改开放时间/)
  assert.doesNotMatch(second.note, /尚未提交/)
  assert.deepEqual(current().review.approvals, original.review.approvals)
  assert.deepEqual(current().decision, original.decision)
  assert.equal(current().stage, 'review')
  assert.equal(
    office.restore(office.backup(ui.company()), []).projects[0].review.versions.length,
    2,
  )
  assert.equal(ui.ledger().totals.used, 4)
})

test('M81 项目写入事务重验项目、编辑、正文、分支和手工验收，不重复采用', async (t) => {
  const save = await initialReview(t)
  const c = save.companies[0]
  const p = c.projects[0]
  const key = revision.revisionVersion(c, p, 1)
  const entry = {
    owner: p.members.editor.id,
    origin: { kind: 'revision', id: p.id, version: 'a'.repeat(64) },
    id: 'accepted',
    goal: '修改时间',
    result: document,
  }
  const apply = (target, input = entry) =>
    revision.appendRevision(target, target.projects[0], 1, key, input)
  for (const change of [
    (copy) => {
      copy.id = 'other'
    },
    (copy) => {
      copy.projects[0].stage = 'archived'
    },
    (copy) => {
      copy.projects[0].members.editor.id = 'other'
    },
    (copy) => {
      copy.projects[0].review.versions[0].body += '正文变化'
    },
    (copy) => {
      copy.projects[0].review.pending = { id: 'held' }
    },
    (copy) => {
      copy.projects[0].review.approvals.push({ version: 1, at: Date.now() })
    },
    (copy) => {
      copy.projects[0].members.editor.name = '新名字'
    },
    (copy) => {
      copy.staff.find((s) => s.id === p.members.editor.id).agent = {
        model: null,
        system: '',
        tools: [],
      }
    },
  ]) {
    const copy = structuredClone(c)
    change(copy)
    assert.throws(() => apply(copy))
    assert.equal(copy.projects[0].review.versions.length, 1)
  }
  assert.throws(() => apply(c, { ...entry, result: '没有 Markdown 标题' }), /标题/)
  assert.throws(() => apply(c, { ...entry, origin: { ...entry.origin, id: 'other' } }), /来源/)
  apply(c)
  assert.throws(() => apply(c), /重复/)
  assert.throws(() => apply(c, { ...entry, id: 'new' }), /变化/)
  assert.equal(p.review.versions.length, 2)
  const branch = revision.revisionVersion(c, p, 1)
  const fresh = { ...entry, id: 'branch', result: '# 修订稿\n\n周二开放。' }
  assert.throws(() => revision.appendRevision(c, p, 2, branch, fresh), /变化/)
  revision.appendRevision(c, p, 1, branch, fresh)
  assert.equal(p.review.versions.at(-1).parent, 1)
  assert.equal(p.review.versions[1].body, document)
})

test('M118 办公室 · 一键交给员工：首次说明服务商、额度和单价，可当场增额并记住，之后额度内直接派工', async (t) => {
  const ui = await hosted(t)
  const [owner, partner] = ui.company().staff
  const open = async (person, goal) => {
    await ui.click('查看' + person.name)
    await ui.click('交代工作', '.staff-views button')
    await ui.fill('#employee-goal', goal)
  }
  await open(owner, '整理开放日通知')
  await ui.click('交给' + owner.name)
  const card = () => ui.d.querySelector('.office-confirm')
  await until(ui, () => !!card())
  assert.match(card().textContent, /第一次需要你同意/)
  assert.match(card().textContent, /额度只剩 20 次/)
  assert.equal(ui.orders().length, 0)
  assert.equal(ui.seen.length, 0)
  await ui.click('增加 100 次', '.office-confirm button')
  await until(ui, () => !!card() && !card().textContent.includes('额度只剩'))
  assert.match(card().textContent, /没有配置单价/)
  await ui.click('标为免费或本地', '.office-confirm button')
  await until(ui, () => !!card() && !card().textContent.includes('没有配置单价'))
  assert.equal(ui.orders().length, 0)
  await ui.click('确认派工', '.office-confirm button')
  await until(ui, () => ui.orders().length === 1)
  const [order] = ui.orders()
  assert.deepEqual([order.owner, order.goal, order.origin.kind, order.origin.id, order.approved, order.limit],
    [owner.id, '整理开放日通知', 'private', owner.id, true, 24])
  assert.deepEqual(order.grants, [])
  assert.equal(order.memories, undefined)
  await until(ui, () => ui.d.querySelector('#employee-goal')?.value === '')
  assert.equal(ui.company().autonomy.providers.length, 1)
  assert.deepEqual(ui.company().autonomy.free, ['controlled-81'])
  // Consent is remembered and the allowance now covers a whole order: no card.
  await open(partner, '核对开放日场次')
  await ui.click('交给' + partner.name)
  await until(ui, () => ui.orders().length === 2)
  assert.equal(card(), null)
  assert.equal(ui.orders()[1].owner, partner.id)
})

test('办公室 · 员工小窗复用私聊来源，邀请同事后重新核权，确认前没有模型请求', async (t) => {
  const ui = await hosted(t)
  const [owner, partner] = ui.company().staff
  const file = { name: '未授权.txt', size: 24, text: async () => '不应自动带入的内容' }
  const drop = new ui.w.Event('drop', { bubbles: true, cancelable: true })
  Object.defineProperty(drop, 'dataTransfer', { value: { types: ['Files'], files: [file] } })
  ui.btn('查看' + owner.name).dispatchEvent(drop)
  await wait()
  const field = ui.d.querySelector('#employee-goal')
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value').set.call(
    field,
    '虚构活动通知',
  )
  field.dispatchEvent(new ui.w.Event('input', { bubbles: true }))
  const roster = ui.d.querySelector('[aria-label="邀请协作同事"]')
  await wait()
  roster.value = partner.id
  roster.dispatchEvent(new ui.w.Event('change', { bubbles: true }))
  await wait()
  await ui.click('核对派工')
  const panel = ui.d.querySelector('.employee-panel')
  const send = () => [...panel.querySelectorAll('button')].find((b) => b.textContent === '派工')
  const invited = () => ui.d.querySelector('[aria-label="允许' + partner.name + '参与本单"]')
  await until(ui, () => send() && !send().disabled)
  assert.equal(invited().checked, true)
  assert.equal(ui.d.querySelector('[aria-label="自主决策上限"]'), null)
  assert.doesNotMatch(ui.d.querySelector('.employee-panel').textContent, /决策上限|轮次|每轮|整单共享|演示任务/)
  assert.equal(ui.d.querySelector('[aria-label="授权本次自主工作"]'), null)
  await ui.click('返回修改')
  await ui.click('核对派工')
  await until(ui, () => send() && !send().disabled)
  assert.equal(ui.orders().length, 0)
  assert.equal(ui.seen.length, 0)
  // The dropped file is attached by default; taking it out keeps it from the order.
  assert.equal(ui.d.querySelector('[aria-label="附带本次资料"]').checked, true)
  await dispatch(ui, panel, false)
  const [order] = ui.orders()
  assert.equal(order.owner, owner.id)
  assert.equal(order.origin.kind, 'private')
  assert.equal(order.origin.id, owner.id)
  assert.equal(order.goal, '虚构活动通知')
  assert.equal(order.limit, 24)
  assert.equal(order.source, '')
  assert.deepEqual(order.employees.map((p) => p.id).sort(), [owner.id, partner.id].sort())
  assert.deepEqual(order.grants, [])
  await until(ui, () =>
    ui.d.querySelector('.office-orders')?.textContent.includes('请补齐活动日程'),
  )
  assert.equal(ui.d.querySelector('#employee-goal').value, '')
  const previews = ui.commands.filter((cmd) => cmd.op === 'workStatus')
  assert.ok(previews.length > 0)
  assert.ok(previews.every((cmd) => cmd.attention === true && !cmd.owner && cmd.limit === 20))
  await ui.click('进度', '.staff-views button')
  await until(ui, () =>
    ui.commands.some((cmd) => cmd.op === 'workStatus' && cmd.owner === owner.id),
  )
  await ui.click('查看' + partner.name)
  await ui.click('进度', '.staff-views button')
  assert.doesNotMatch(ui.d.querySelector('.office-orders').textContent, /请补齐活动日程/)
  await ui.click('查看' + owner.name)
  await ui.click('进度', '.staff-views button')
  await until(ui, () =>
    ui.d.querySelector('.office-orders')?.textContent.includes('请补齐活动日程'),
  )
  assert.equal(ui.orders().length, 1)
})

test('办公室 · 模型中心只列模型与全公司切换，工作台预算搜索直接到用量且不发送模型请求', async (t) => {
  const ui = await hosted(t)
  await ui.click('经营工作台')
  await ui.click('模型中心', '.ws-menu button')
  await until(ui, () => ui.d.querySelector('.m33-option'))
  const panel = ui.d.querySelector('.m33')
  assert.match(panel.textContent, /全公司模型/)
  assert.match(panel.textContent, /给某位员工单独指定/)
  assert.doesNotMatch(panel.textContent, /估算单次费用|预估最低|按一次请求比价|管理员环境变量/)
  ui.d.querySelector('.ws-directory summary').click()
  await ui.fill('.ws-directory input', '预算')
  await ui.click('预算与用量', '.ws-directory button')
  await until(ui, () => ui.d.querySelector('dialog .duty-budget'))
  assert.equal(ui.seen.length, 0)
})

test('办公室 · 交稿同步待办、定位原单，合并进度保留验收与原单', async (t) => {
  const ui = await hosted(t)
  const file = { name: '资料.txt', size: 24, text: async () => '图书室周五开放。' }
  const drop = new ui.w.Event('drop', { bubbles: true, cancelable: true })
  Object.defineProperty(drop, 'dataTransfer', { value: { types: ['Files'], files: [file] } })
  ui.btn('查看林夏').dispatchEvent(drop)
  await wait()
  await ui.fill('#employee-goal', '核对活动开放日')
  await ui.click('核对派工')
  const field = (name) => ui.d.querySelector('.employee-panel [aria-label="' + name + '"]')
  await until(ui, () => field('附带本次资料'))
  await dispatch(ui, ui.d.querySelector('.employee-panel'))
  const bell = () => ui.d.querySelector('header .m42-bell')?.getAttribute('aria-label')
  await until(ui, () => bell()?.includes('1 条未读'))
  await ui.click('经营工作台')
  await until(ui, () => ui.d.querySelector('.ws-attention')?.textContent.includes('待验收'))
  await ui.click('消息中心', '.ws-menu button')
  await until(ui, () => ui.d.querySelector('.m42-messages')?.textContent.includes('待验收'))
  assert.equal(ui.all('.m42-messages article').length, 1)
  await ui.click('查看工作单', '.m42-messages button')
  await until(ui, () => ui.d.querySelector('.ws-body')?.textContent.includes('1 项待处理'))
  assert.match(ui.d.querySelector('.ws-body').textContent, /已复核的通知/)
  await ui.click('关闭工作台')
  await ui.click('进度', '.staff-views button')
  const status = () => ui.d.querySelector('.employee-panel .hr-status')?.textContent ?? ''
  await until(ui, () => status().includes('待验收') && [...(ui.d.querySelector('.employee-panel')?.querySelectorAll('button') ?? [])].some((b) => b.textContent === '验收交稿'))
  await ui.click('验收交稿', '.employee-panel button')
  await until(ui, () => status().includes('已验收'))
  assert.equal(ui.all('.employee-progress [data-entry-order]').length, 1)
  assert.equal(ui.all('.employee-progress .hr-status-list li').length, 0)
  assert.ok(ui.btn('查看工作单', '.employee-progress button'))
  assert.doesNotMatch(status(), /待验收/)
  assert.match(ui.d.querySelector('.office-orders').textContent, /已验收/)
  await ui.fill('[aria-label="交稿文件名"]', '开放日通知')
  await ui.click('另存到文件中心', '.office-orders button')
  await until(ui, () => ui.company().tasks.some(t => t.title === '开放日通知'))
  await ui.click('成果', 'nav[aria-label="主导航"] button')
  await until(ui, () => ui.d.querySelector('.result-entry .link'))
  assert.equal(ui.all('.file-center .shelf-row').length, 1)
  assert.match(ui.d.querySelector('.file-center .shelf-row').textContent, /开放日通知/)
  await ui.click('查看原工作单', '.file-center button')
  await until(ui, () => ui.d.querySelector('.ws-body')?.textContent.includes('已复核的通知'))
  assert.equal(ui.ledger().totals.used, 2)
  assert.equal(ui.orders().length, 1)
})

test('M81 私聊原入口补齐资料再退回返工，两次重新授权后验收新版', async (t) => {
  const ui = await hosted(t)
  await ui.click('私聊交付')
  await edit(ui, '工作要求', '核对开放日期')
  const first = await authorize(ui, 'private', false)
  assert.match(first().textContent, /补料续办/)
  async function follow(record, redo) {
    const label = redo ? '退回返工' : '补料续办'
    const button = () => [...record().querySelectorAll('button')].find((b) => b.textContent === label)
    await until(ui, button)
    button().click()
    const field = (name) => record().querySelector('[aria-label="' + name + '"]')
    await until(ui, () => field('本次自主资料'))
    const submit = () => [...record().querySelectorAll('button')].find((b) => b.textContent === (redo ? '提交返工' : '提交续办'))
    assert.equal(submit().disabled, true)
    const type = async (name, value) => {
      const el = field(name)
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, value)
      el.dispatchEvent(new ui.w.Event('input', { bubbles: true }))
      await wait()
    }
    if (redo) await type('返工反馈', '明确开放日')
    await type('本次自主资料', '书店周五开放。')
    await dispatch(ui, record(), true, redo ? '提交返工' : '提交续办')
    const sent = () => ui.commands.find((cmd) => cmd.op === (redo ? 'rework' : 'continue'))
    await until(ui, sent)
    assert.deepEqual(sent().origin, ui.orders()[0].origin)
    const next = () => ui.d.querySelector('[data-entry-order="' + sent().id + '"]')
    await until(ui, () => [...(next()?.querySelectorAll('button') ?? [])].some((b) => b.textContent === '验收交稿'))
    return next
  }
  const second = await follow(first, false)
  const third = await follow(second, true)
  await accept(ui, third)
  assert.equal(ui.commands.filter((cmd) => ['submit', 'continue', 'rework'].includes(cmd.op)).length, 3)
  assert.equal(ui.seen.length, 6)
})
