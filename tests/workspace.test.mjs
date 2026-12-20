import { fillTeam } from './office-inputs.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { load } from './load.mjs'
import { run, wait, html } from './browser-fixture.mjs'
import { config, createHandler, gatewayPage } from '../backend/dist/http/gateway.js'
import { openDuty } from '../backend/dist/modules/workforce/application/duty.js'

const [model, demo, hr, business] = await Promise.all(
  ['shared/domain/office/model.ts', 'frontend/demos/operationsDemo.ts', 'shared/domain/office/talent.ts', 'shared/domain/organization/finance.ts'].map((k) => load(k)),
)

async function until(predicate) {
  for (let n = 0; n < 100; n++) {
    if (predicate()) return
    await wait()
  }
  assert.fail('Page did not reach the expected state')
}
const panel = '.operations .ws-body button'
async function open(ui, id) {
  const node = ui.d.querySelector('[data-module="' + id + '"]')
  assert.ok(node)
  node.click()
  await wait()
  const content = ui.d.querySelector('[data-panel="' + id + '"]')
  assert.ok(content && content.querySelector('button'), 'Missing M' + id)
  return content
}

test('M12–M19 packaged UI · example isolation, eight panels, office downloads, restored accounting and return', async (t) => {
  const saved = model.firstSave()
  const original = saved.companies[0]
  const historical = await demo.practiceCompany()
  saved.companies.push(historical)
  saved.active = historical.id
  const ui = await run(t, saved)
  await ui.click('经营工作台', 'nav button')
  assert.doesNotMatch(ui.d.querySelector('.ws-body').textContent, /创建示例公司|进入成长示例/)
  const company = ui.company()
  assert.equal(company.staff.length, 5)
  assert.deepEqual(
    company.tasks.map((v) => v.state),
    ['review', 'done'],
  )
  assert.equal(ui.state().companies.length, 2)
  assert.deepEqual(ui.state().companies[0], original)
  assert.equal(company.duty, undefined)
  for (let i = 12; i <= 19; i++) await open(ui, i)
  const r = business.report(company, 'all', Date.now() + 864000000000)
  assert.equal(r.roi, 1.5)
  assert.equal(r.net, 30000000)
  assert.equal(r.waiting, 1)
  assert.equal(r.passed, 1)
  await ui.click('全部', panel)
  assert.match(ui.d.querySelector('.ws-body').textContent, /150(\.0+)?%/)
  await open(ui, 18)
  const files = ui.d.querySelector('[aria-label="打开公司办公文件"]')
  for (const f of company.m18.files) {
    files.value = f.id
    files.dispatchEvent(new ui.w.Event('change', { bubbles: true }))
    await wait()
    const kind = f.versions[0].content.kind
    await ui.click('下载 ' + kind.toUpperCase(), panel)
    const output = ui.downloads.at(-1)
    assert.ok(output.name.endsWith('.' + kind))
    assert.equal(Buffer.from(await output.blob.arrayBuffer()).readUInt32LE(0), 0x04034b50)
  }
  await ui.click('关闭工作台')
  ui.d.querySelector('.brand').click()
  await wait()
  ui.all('button.company')[0].click()
  await wait()
  assert.deepEqual(ui.company(), original)
  const restored = model.restore(model.backup(company), [company])
  assert.notEqual(restored.id, company.id)
  assert.equal(restored.m16.meetings[0].issues[0].resolution.task, restored.tasks[0].id)
  assert.equal(restored.m18.files.length, 3)
  assert.equal(restored.m14.installed[0].owners.length, 0)
  assert.equal(restored.m19.entries.length, 2)
  assert.equal(restored.duty, undefined)
})

test('M13 → M15 → M16 · packaged UI transfers only the explicitly selected material', async (t) => {
  const ui = await run(t)
  await ui.click('经营工作台', 'nav button')
  const team = await open(ui, 13)
  await fillTeam(ui)
  assert.ok(ui.btn('开始协作', panel).disabled)
  team.querySelector('.m13-check input[type=checkbox]').click()
  await wait()
  await ui.click('开始协作', panel)
  await until(() => ui.d.querySelector('.m13-file'))
  await ui.click('验收通过', panel)
  assert.equal(ui.company().tasks[0].state, 'done')
  await ui.click('送到知识库', panel)
  const task = ui.company().tasks[0]
  assert.equal(ui.d.querySelector('[data-panel="15"] textarea').value, task.work.body)
  await ui.click('确认收录并授权', panel)
  assert.equal(ui.company().m15.docs[0].text, task.work.body)
  const query = ui.d.querySelector('[aria-label="知识库问题"]')
  Object.getOwnPropertyDescriptor(ui.w.HTMLInputElement.prototype, 'value').set.call(query, '封面')
  query.dispatchEvent(new ui.w.Event('input', { bubbles: true }))
  await wait()
  await ui.click('检索依据', panel)
  assert.ok(ui.btn('带入会议', panel).disabled)
  ui.all('.m15-check input').at(-1).click()
  await wait()
  await ui.click('带入会议', panel)
  assert.ok(ui.all('[data-panel="16"] textarea').some((e) => e.value.includes('封面')))
  assert.equal(ui.company().m16, undefined)
})

test('M17 · staff departure retains historical tasks, project credits, files and employee reports', async (t) => {
  const c = await demo.practiceCompany()
  const lead = c.staff[1],
    recruit = c.staff[4]
  assert.throws(() => hr.depart(c, recruit.id, 'resign', ''), /待办/)
  model.transition(c, c.tasks[0], 'accept', Date.now())
  hr.depart(c, lead.id, 'resign', '')
  hr.depart(c, recruit.id, 'suspend', '')
  const restored = model.restore(model.backup(c), [])
  assert.equal(restored.staff.length, 3)
  assert.equal(restored.m17.departed.length, 2)
  const r = business.report(restored, 'all')
  assert.ok(r.personnel.some((s) => s.id === lead.id && !s.active && s.passed === 1))
  const ui = await run(t, { active: restored.id, companies: [restored] })
  await ui.click('文件中心', 'aside button')
  assert.match(ui.d.querySelector('.file-center').textContent, /宁言/)
  await ui.click('项目', 'nav button')
  const task = ui.all('aside button').find((b) => b.textContent.includes(restored.tasks[0].title))
  assert.ok(task)
  task.click()
  await wait()
  assert.match(ui.d.querySelector('aside').textContent, /已离岗/)
  assert.equal(ui.d.querySelector('.teaching'), null)
  hr.reactivate(restored, recruit.id, recruit.seat)
  assert.equal(model.restore(model.backup(restored), []).staff.length, 4)
})

test('M12 packaged service · durable receipt arrives after closing the page, without granting a duplicate or model call', async (t) => {
  const cfg = config({}, true)
  const db = openDuty({ path: ':memory:', settings: cfg })
  t.after(() => db.close())
  const handle = createHandler(cfg, html, fetch, db)
  const bridge = {
    html: gatewayPage(html, cfg, true),
    client: '8'.repeat(48),
    fetch: (path, options) =>
      handle(
        new Request(cfg.origin + path, {
          ...options,
          headers: { ...options.headers, origin: cfg.origin, host: new URL(cfg.origin).host },
        }),
      ),
  }
  const first = await run(t, undefined, bridge)
  const company = first.company().id
  const snapshot = () => db.request({ action: 'sync', company, client: bridge.client })
  await first.click('经营工作台', 'nav button')
  await open(first, 12)
  await first.click('新建周期任务', panel)
  await first.fill('[aria-label="周期资料范围"]', 'text')
  await first.fill('[aria-label="周期任务要求"]', '提炼待跟进事项')
  await first.fill('[aria-label="周期授权文本"]', '周五前确认采访时间，林夏负责联系。')
  first.d.querySelector('.m12-consent input').click()
  await wait()
  await first.click('保存并启用', panel)
  await until(() => first.company().duty?.ledger?.schedules?.length === 1)
  await first.click('立即执行', panel)
  const initial = first.state()
  first.w.close()
  await until(() => snapshot().jobs[0]?.status === 'done')
  const second = await run(t, initial, bridge)
  await until(() => second.company().tasks.length === 1)
  await second.click('经营工作台', 'nav button')
  await open(second, 12)
  await second.click('同步', panel)
  assert.equal(second.company().tasks.length, 1)
  assert.equal(second.company().tasks[0].state, 'review')
  assert.equal(snapshot().totals.used, 0)
  assert.equal(snapshot().jobs.length, 1)
  assert.equal(model.restore(model.backup(second.company()), []).duty, undefined)
})

test('M13 · individual contributors and revision count survive rotating history, transfer to M17 and M19', async () => {
  const [multi, people, work] = await Promise.all(
    ['shared/domain/collaboration/teamwork.ts', 'shared/domain/office/people.ts', 'shared/domain/platform/work.ts'].map((k) => load(k)),
  )
  const c = model.makeCompany('小组', true)
  const [, lead, editor] = c.staff
  const drafts = [
    { steps: [{ candidate: 1, task: '审查来源', lines: [4], after: 0 }] },
    { body: '初稿', lines: [4] },
    { revise: 1, comment: '补日期', summary: '' },
    { body: '周四交初稿', lines: [4] },
    { revise: 0, comment: '已核对', summary: '周四交初稿' },
  ]
  const result = await multi.collaborate(
    c,
    {
      lead: lead.id,
      pool: [editor.id],
      goal: '确认时间',
      engine: 'model',
      allowSkills: false,
      authorized: true,
      source: { id: 'notes', name: '原稿.md', text: work.sampleText },
    },
    new AbortController().signal,
    async () => JSON.stringify(drafts.shift()),
  )
  assert.ok(result.task, result.run.message)
  multi.saveRun(c, result)
  assert.throws(() => hr.depart(c, editor.id, 'suspend', ''), /待办/)
  model.transition(c, c.tasks[0], 'accept', Date.now())
  c.m13.runs = []
  const copy = model.restore(model.backup(c), [])
  assert.equal(people.career(copy, editor.id).total, 1)
  assert.equal(business.report(copy, 'all').returnCount, 1)
  hr.depart(copy, editor.id, 'suspend', '')
  assert.equal(
    model.restore(model.backup(copy), []).tasks[0].work.collaboration.workers[0],
    editor.id,
  )
  copy.tasks[0].work.collaboration.workers.push('unknownStaff')
  assert.throws(() => model.restore(model.backup(copy), []))
})
