import assert from 'node:assert/strict'
import { test } from 'node:test'
import { config, createHandler } from '../backend/dist/http/gateway.js'
import { openDuty } from '../backend/dist/modules/workforce/application/duty.js'
import { createSessions } from '../backend/dist/modules/employees/application/sessions.js'
import { open72 } from '../backend/dist/modules/employees/application/recovery.js'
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
  const store = open72(':memory:')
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
  const checkbox = (label) => details.querySelector('[aria-label="' + label + '"]')
  const consent = () => checkbox('授权本次自主工作')
  await until(ui, () => consent() && !consent().disabled)
  assert.equal(consent().checked, false)
  if (attach) {
    assert.equal(checkbox('附带本次资料').checked, false)
    checkbox('附带本次资料').click()
    await wait()
  }
  consent().click()
  await wait()
  const count = ui.orders().length
  await ui.click('授权并自主执行')
  await until(ui, () => ui.orders().length === count + 1)
  const order = ui.orders().at(-1)
  assert.equal(order.engine, 'model')
  assert.equal(order.employees.length, 1)
  assert.equal(order.origin.kind, kind)
  assert.match(order.origin.version, /^[a-f0-9]{64}$/)
  const record = () => details.querySelector('article[data-entry-order="' + order.id + '"]')
  await until(ui, () => record()?.querySelector('.entry-result'))
  return record
}

async function accept(ui, record) {
  record().querySelector('[aria-label="确认验收本单"]').click()
  await wait()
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
  await accept(ui, receipt)
  assert.equal(ui.company().tasks.length, 0)
  await ui.click('另存到文件中心')
  await until(ui, () => ui.company().tasks.length === 1)
  const [saved] = ui.company().tasks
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
  await ui.click('载入示例')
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
