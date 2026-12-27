import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createHandler, config } from '../backend/dist/http/gateway.js'
import { createSessions } from '../backend/dist/modules/employees/application/sessions.js'
import { openEmployeeRepository } from '../backend/dist/modules/employees/application/recovery.js'
import { openHarness } from '../backend/dist/modules/employees/runtime.js'
import { openDuty } from '../backend/dist/modules/workforce/application/duty.js'
import { createKernel } from '../backend/dist/modules/runtime/kernel.js'
import { call } from './work-order-fixture.mjs'
import { html, run, wait } from './browser-fixture.mjs'
import { load } from './load.mjs'

const notes = await load('frontend/modules/collaboration/application/entryNotes.ts')
const { firstSave, backup, restore } = await load('shared/domain/office/model.ts')
const citation = '核对后建议周五开放，仍需 CEO 拍板。'

async function until(ui, condition) {
  for (let n = 0; n < 320; n++) {
    if (condition()) return
    await wait()
  }
  assert.fail(ui.d.querySelector('[data-entry-kind]')?.textContent.slice(-450) || '入口未显示')
}

async function office(t, delivery = citation) {
  const initial = firstSave()
  const identity = { company: initial.active, client: 'c'.repeat(48) }
  const settings = config({ CONSORS_MODEL: 'entry-fixture' })
  const issued = []
  const seen = []
  const store = openEmployeeRepository(':memory:')
  const sessions = createSessions(store.sessionStore)
  const kernel = createKernel(sessions)
  const duty = openDuty({
    path: ':memory:',
    settings,
    sessions,
    kernel,
    clock: () => 1_800_000_000_000,
    transport: assert.fail,
  })
  const harness = openHarness({
    settings,
    store,
    sessions,
    kernel,
    duty,
    env: {},
    transport: async (_url, options) => {
      const input = JSON.parse(JSON.parse(options.body).messages.at(-1).content)
      seen.push(input)
      if (!input.history.length) return call('read_source')
      if (input.history.some((e) => e.text?.includes('周五开放')))
        return call('finish', { text: delivery })
      return call('help', { text: '请提供确认后的开放时间。' })
    },
  })
  t.after(() => {
    harness.close()
    duty.close()
    sessions.close()
    store.close()
  })
  duty.request({ ...identity, action: 'limit', target: '', calls: 10, usd: null })
  const handle = createHandler(settings, html, assert.fail, duty, undefined, harness)
  const { origin } = settings
  const host = new URL(origin).host
  const page = await handle(new Request(origin, { headers: { host } }))
  const ui = await run(t, initial, {
    client: identity.client,
    html: await page.text(),
    fetch(path, init) {
      const { command } = JSON.parse(init.body)
      if (command?.op === 'submit') issued.push(command)
      return handle(
        new Request(origin + path, { ...init, headers: { ...init.headers, origin, host } }),
      )
    },
  })
  return { ...ui, seen, issued }
}

async function edit(ui, label, value) {
  const el = ui.d.querySelector('[aria-label="' + label + '"]')
  assert.ok(el, label)
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, value)
  el.dispatchEvent(new ui.w.Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }))
  await wait()
}

async function submit(ui, kind, goal, target, beforeReview) {
  const root = ui.d.querySelector('[data-entry-kind="' + kind + '"]')
  assert.ok(root)
  if (root.tagName === 'DETAILS') root.querySelector('summary').click()
  const field = (label) => root.querySelector('[aria-label="' + label + '"]')
  // One button sends the order; attached material goes along by default (M118).
  const main = (name) => [...root.querySelectorAll('button')].find((b) => b.textContent === name)
  await until(ui, () => main('派工') && !main('派工').disabled)
  assert.equal(field('自主工作目标').value, goal)
  assert.equal(field('附带本次资料').checked, true)
  assert.equal(ui.seen.length, 0)
  await edit(ui, '本次自主资料', '图书室已确认周五开放。')
  await until(ui, () => main('派工') && !main('派工').disabled)
  main('派工').click()
  await wait()
  if (main('确认派工')) {
    main('确认派工').click()
    await wait()
  }
  await until(ui, () => ui.seen.length >= 2)
  const acceptable = () => [...(root?.querySelectorAll('button') ?? [])].some((b) => b.textContent === '验收交稿')
  if (!acceptable()) await ui.click('刷新进度', '[data-entry-kind] button')
  await until(ui, acceptable)
  assert.equal(ui.issued.length, 1)
  const [command] = ui.issued
  assert.equal(command.owner, target)
  assert.equal(command.origin.kind, kind)
  assert.match(command.origin.version, /^[a-f0-9]{64}$/)
  assert.equal(command.goal, goal)
  assert.equal(command.source, '图书室已确认周五开放。')
  assert.deepEqual(
    command.employees.map((s) => s.id),
    [target],
  )
  assert.equal(ui.seen.length, 2)
  assert.doesNotMatch(JSON.stringify(ui.seen[0]), /图书室已确认周五开放/)
  assert.ok(root.textContent.includes(citation))
  if (beforeReview) await beforeReview()
  await ui.click('验收交稿')
  await until(ui, () =>
    [...root.querySelectorAll('button')].some((b) => b.textContent.includes(kind === 'team' ? '另存到文件中心' : '引用到')),
  )
  return command
}

test('M81 · 群聊从当前草稿和点名员工原地授权，单独引用已验收稿，保留轮次与原留言', async (t) => {
  const ui = await office(t)
  await ui.click('会议', 'nav button')
  ui.d.querySelector('.project-entry').click()
  await wait()
  await ui.click('首发文章模板')
  await edit(ui, '项目标题', '图书室开放通知')
  await edit(ui, '项目目标', '核实开放时间并准备通知')
  await edit(ui, '项目资料', '图书室周五开放，入馆前须预约。\n请编辑核实开放时段。')
  assert.equal(ui.d.querySelector('[aria-label="讨论上限"]'), null)
  ui.d.querySelector('.grant input').click()
  await wait()
  await ui.click('立项并开会')
  await until(ui, () => ui.d.querySelector('[aria-label="点名"]'))
  assert.deepEqual(ui.company().projects[0].posts, [])
  assert.equal(ui.d.querySelector('[aria-label="执行方式"]').value, 'legacy')
  await edit(ui, '群聊消息', '请核对图书室开放通知。')
  await ui.click('发送消息')
  assert.deepEqual(ui.company().projects[0].posts.map((m) => m.by), ['CEO'])
  assert.equal(ui.seen.length, 0)
  await edit(ui, '执行方式', 'autonomous')
  await edit(ui, '点名', 'editor')
  const goal = '请核实开放日期'
  await edit(ui, '群聊消息', goal)
  const project = () => ui.company().projects[0]
  const before = project()
  const command = await submit(ui, 'chat', goal, before.members.editor.id)
  assert.equal(command.origin.id, before.id)
  assert.deepEqual(project().posts, before.posts)
  await ui.click('引用到群聊（含编号最多 260 字）')
  await until(ui, () => project().posts.length === before.posts.length + 1)
  const after = project()
  assert.equal(after.posts.at(-1).by, 'CEO')
  assert.ok(after.posts.at(-1).text.includes(command.id))
  assert.ok(after.posts.at(-1).text.includes(citation))
  assert.deepEqual(after.posts.slice(0, -1), before.posts)
  assert.equal(after.round, before.round)
  assert.equal(after.decision, undefined)
  assert.deepEqual(restore(backup(ui.company()), []).projects[0].posts, after.posts)
  assert.equal(ui.d.querySelector('[aria-label="群聊消息"]').value, goal)
  assert.throws(
    () =>
      notes.quoteChat(ui.company(), after, notes.chatSource(ui.company(), before).versionKey, {
        ...command,
        result: citation,
      }),
    /已引用/,
  )
})

test('M81 · 智能会议从未发言议题授权，工作单不代替拍板，引用只进入原议题', async (t) => {
  const ui = await office(t)
  await ui.click('经营工作台', 'nav button')
  await ui.click('智能会议', '.ws-menu button')
  await edit(ui, '会议名称', '图书室开放评审会')
  await edit(ui, '议题', '何时开放？\n如何预约？')
  await edit(ui, '会前资料', '图书室周五开放。\n请编辑核实开放时段。\n读者需提前预约。')
  ui.d.querySelector('.m16-consent input').click()
  await wait()
  await ui.click('召开会议')
  const meeting = () => ui.company().m16.meetings[0]
  const before = meeting()
  const lead = ui.all('[aria-label="点名发言"] option').find((o) => o.value && !o.disabled).value
  await edit(ui, '点名发言', lead)
  await edit(ui, 'CEO 意见', '确认最新时间')
  const command = await submit(ui, 'meeting', before.issues[0].title + ' · 确认最新时间', lead)
  assert.equal(command.origin.id, before.id)
  assert.equal(command.origin.topic, 0)
  assert.deepEqual(meeting(), before)
  await ui.click('引用到本题（含编号最多 400 字）')
  await until(ui, () => meeting().issues[0].posts.length === 1)
  const after = meeting()
  assert.equal(after.issues[0].posts[0].mode, 'ceo')
  assert.ok(after.issues[0].posts[0].text.includes(citation))
  assert.equal(after.calls, before.calls)
  assert.equal(after.issues[0].resolution, undefined)
  assert.deepEqual(after.issues[1], before.issues[1])
  assert.deepEqual(restore(backup(ui.company()), []).m16.meetings[0].issues, after.issues)
  assert.equal(ui.company().tasks.length, 0)
  assert.equal(ui.d.querySelector('[aria-label="CEO 意见"]').value, '确认最新时间')
  const c = ui.company()
  const item = { ...command, result: citation }
  const next = notes.topicSource(c, after, 1)
  assert.throws(() => notes.quoteTopic(c, after, 1, next.versionKey, item), /已变更/)
  const revision = notes.topicSource(c, before, 0).versionKey
  assert.throws(() => notes.quoteTopic(c, after, 0, revision, item), /已引用/)
})

test('M81 · 项目重读阻止旧版、异公司、撤权、正在发言和重复引用，摘要不截断字符', () => {
  const people = ['lead', 'editor', 'secretary', 'designer'].map((id) => ({
    id,
    name: id,
    dept: id,
  }))
  const c = { id: 'company', staff: people }
  const project = {
    id: 'paper',
    created: 10,
    goal: '核实时间',
    stage: 'meeting',
    round: 1,
    members: Object.fromEntries(people.map((person) => [person.id, person])),
    posts: [{ by: 'lead', text: '待复核', time: 11 }],
  }
  const source = notes.chatSource(c, project)
  const item = {
    id: 'run',
    owner: 'editor',
    result: '📖'.repeat(300),
    origin: { ...source.origin, version: 'e'.repeat(64) },
  }
  const quote = (company, target) => notes.quoteChat(company, target, source.versionKey, item)
  assert.throws(() => quote({ ...c, id: 'other' }, project), /已变更/)
  assert.throws(() => quote({ ...c, m17: { suspended: ['editor'] } }, project), /已变更/)
  assert.throws(() => quote(c, { ...project, reply: { id: 'busy' } }), /等待/)
  assert.throws(() => quote(c, { ...project, stage: 'writing' }), /仅可查看/)
  const full = {
    ...project,
    posts: Array.from({ length: 30 }, () => ({ by: 'CEO', text: '意见' })),
  }
  assert.throws(() => quote(c, full), /留言已满/)
  assert.equal(full.posts.length, 30)
  assert.throws(
    () => quote(c, { ...project, posts: [{ ...project.posts[0], text: '已更改' }] }),
    /已变更/,
  )
  assert.equal(project.posts.length, 1)
  quote(c, project)
  const excerpt = project.posts.at(-1).text
  assert.ok(excerpt.length <= 260 && excerpt.endsWith('…'))
  assert.equal(excerpt.isWellFormed(), true)
  assert.throws(() => quote(c, project), /已引用/)
})

test('M81 · 议题已变更或已拍板时拒绝写回，CEO 意见仍有限额', () => {
  const person = { id: 'lead', name: '小满', role: '编辑' }
  const c = { id: 'company', staff: [person] }
  const m = {
    id: 'room',
    created: 1,
    members: [person],
    issues: [{ title: '时间', posts: [] }],
    evidence: [{ line: 1, text: '待定' }],
  }
  const source = notes.topicSource(c, m, 0)
  const item = {
    id: 'run',
    owner: 'lead',
    result: citation,
    origin: { ...source.origin, version: 'a'.repeat(64) },
  }
  const write = () => notes.quoteTopic(c, m, 0, source.versionKey, item)
  m.issues[0].posts.push({ text: '补充意见', by: '' })
  assert.throws(write, /已变更/)
  m.issues[0].resolution = { note: '暂缓' }
  assert.throws(write, /已有决定/)
  delete m.issues[0].resolution
  m.issues[0].posts = Array.from({ length: 8 }, () => ({ by: '', text: '意见' }))
  assert.throws(write, /8 条/)
  assert.equal(m.issues[0].posts.length, 8)
})

test('M3 · 默认目标项目只保存目标，明确授权后从原项目验收和找回文件', async (t) => {
  const body = '## 开放安排\n\n日期 | 场次\n:--- | ---:\n周五 | 上午\\|下午\n\n' + citation
  const ui = await office(t, body)
  await ui.click('会议', 'nav button')
  ui.d.querySelector('.project-entry').click()
  await wait()
  assert.equal(ui.btn('按目标协作').getAttribute('aria-pressed'), 'true')
  assert.doesNotMatch(ui.d.querySelector('dialog').textContent, /立项并开会|编辑和设计师/)
  const title = '图书室报名流程'
  const goal = '提供两列报名核对清单'
  const owner = ui.company().staff[1].id
  await edit(ui, '项目标题', title)
  await edit(ui, '项目目标', goal)
  await edit(ui, '项目负责人', owner)
  await edit(ui, '项目资料', '开放日尚未确认')
  await ui.click('立项并核对派工')
  await until(ui, () => ui.d.querySelector('[data-entry-kind="team"]'))
  const record = ui.company().goalProjects[0]
  assert.equal(record.owner, owner)
  assert.equal(record.material, '开放日尚未确认')
  assert.equal(ui.company().projects?.length || 0, 0)
  assert.equal(ui.issued.length, 0)
  const command = await submit(ui, 'team', title + '\n' + goal, owner)
  assert.equal(command.origin.id, record.id)
  assert.deepEqual(ui.company().goalProjects[0].files, [])
  assert.equal(ui.d.querySelector('[data-entry-order] td')?.textContent, '周五')
  await ui.click('另存到文件中心')
  await until(ui, () => ui.company().goalProjects[0].files.length === 1)
  assert.deepEqual(ui.company().goalProjects[0].files, [command.id])
  const copy = restore(backup(ui.company()), [])
  assert.deepEqual(copy.goalProjects[0], ui.company().goalProjects[0])
  assert.equal(copy.tasks[0].work.attempt, command.id)
  await ui.click('会议', 'nav button')
  await ui.click('打开项目' + title)
  assert.ok(ui.d.querySelector('aside').textContent.includes(copy.tasks[0].title))
  await until(ui, () => ui.d.querySelector('[data-entry-order]')?.textContent.includes(citation))
  await ui.click('打开文件', 'aside button')
  const reader = ui.d.querySelector('dialog[aria-label="交付文件"]')
  assert.equal(reader.querySelector('h3')?.textContent, '开放安排')
  assert.equal(reader.querySelector('td:last-child')?.textContent, '上午|下午')
  await ui.click('查看原文', 'dialog button')
  assert.equal(reader.querySelector('[aria-label="Markdown 正文"]').value, body)
  await ui.click('下载 Markdown', 'dialog button')
  assert.equal(await ui.downloads.at(-1).blob.text(), body)
  assert.equal(ui.issued.length, 1)
})

test('M16 · 会议室记录可直达早先的智能会议，不复制为新会议或自动发言', async (t) => {
  const ui = await office(t)
  await ui.click('会议', 'nav button')
  await ui.click('智能会议', 'aside button')
  async function open(title) {
    await edit(ui, '会议名称', title)
    await edit(ui, '议题', title + '核对')
    await edit(ui, '会前资料', '报名需要登记姓名和场次。')
    ui.d.querySelector('.m16-consent input').click()
    await wait()
    await ui.click('召开会议')
    await until(ui, () => ui.d.querySelector('.m16-discussion'))
  }
  await open('第一次报名会')
  const before = ui.company().m16.meetings[0]
  await ui.click('新建会议', '.m16 button')
  await open('第二次报名会')
  await ui.click('关闭工作台')
  await ui.click('打开智能会议第一次报名会')
  await until(ui, () => ui.d.querySelector('[aria-label="选择会议"]')?.value === before.id)
  assert.equal(ui.company().m16.meetings.length, 2)
  assert.deepEqual(ui.company().m16.meetings[1], before)
  assert.equal(ui.seen.length, 0)
})

test('M3 目标项目期限随单提交，预算可直达，交接保留旧档署名，归档与恢复不派工', async (t) => {
  const ui = await office(t)
  const title = '图书室交接'
  const [first, second] = ui.company().staff
  await ui.click('会议', 'nav button')
  ui.d.querySelector('.project-entry').click()
  await wait()
  await edit(ui, '项目标题', title)
  await edit(ui, '项目目标', '核对时间')
  await edit(ui, '项目负责人', first.id)
  await edit(ui, '项目截止日期', '2028-02-29')
  await edit(ui, '项目验收条件', '给出日期')
  await edit(ui, '项目资料', '待确认')
  await ui.click('立项并核对派工')
  const project = () => ui.company().goalProjects[0]
  await until(ui, () => project() && ui.d.querySelector('[data-entry-kind="team"]'))
  const budget = async () => {
    ui.all('aside button').find((el) => el.textContent.includes('项目预算与用量')).click()
    await until(ui, () => ui.d.querySelector('[aria-label="按项目查看"]'))
    assert.equal(ui.d.querySelector('[aria-label="按项目查看"]').value, project().id)
  }
  await budget()
  await ui.fill('dialog input[name=calls]', '2')
  await ui.click('保存预算')
  await until(ui, () => ui.company().duty.ledger.limits[project().id]?.calls === 2)
  await ui.click('关闭', 'dialog button')
  const command = await submit(ui, 'team', title + '\n核对时间\n截止日期：2028-02-29\n验收条件：给出日期', first.id, async () => {
    await ui.click('项目设置与交接')
    await until(ui, () => ui.d.querySelector('fieldset')?.textContent.includes('待验收'))
    assert.equal(ui.btn('归档项目').disabled, true)
    await edit(ui, '变更项目负责人', second.id)
    assert.equal(ui.btn('确认交接并保存').disabled, true)
    await ui.click('收起项目设置')
  })
  await ui.click('另存到文件中心')
  await until(ui, () => project().files.length === 1)
  await budget()
  await until(ui, () => ui.d.querySelector('dialog').textContent.includes('可用 0 次'))
  await ui.click('关闭', 'dialog button')
  await ui.click('项目设置与交接')
  await until(ui, () => ui.d.querySelector('fieldset')?.textContent.includes('已存文件 1 份'))
  await edit(ui, '变更项目负责人', second.id)
  await ui.click('确认交接并保存')
  await until(ui, () => project().owner === second.id)
  const copy = restore(backup(ui.company()), [])
  assert.equal(copy.tasks.find((t) => t.work?.attempt === command.id).owner, first.id)
  assert.deepEqual(copy.goalProjects[0].fileOwners, [first.id])
  await ui.click('项目设置与交接')
  await until(ui, () => !ui.btn('归档项目').disabled)
  await ui.click('归档项目')
  await until(ui, () => project().archivedAt)
  assert.equal(ui.d.querySelector('[aria-label="本次自主授权"]'), null)
  await ui.click('项目设置与交接')
  await until(ui, () => !ui.btn('恢复项目').disabled)
  await ui.click('恢复项目')
  await until(ui, () => !project().archivedAt)
  assert.equal(ui.issued.length, 1)
  assert.equal(ui.seen.length, 2)
})
