import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { unzipSync } from 'fflate'
import { load } from './load.mjs'
import { run, wait } from './browser-fixture.mjs'
import { verifyDelivery } from '../backend/dist/generated/delivery-verification.js'
import { openCloud } from '../backend/dist/modules/organization/application/station.js'
const [model, core, { exampleSchedulePlan }, { runExecution }, { approveStep }, { verifyPackage }, { prepareSnapshot }] =
  await Promise.all(
    ['shared/domain/office/model.ts', 'shared/domain/projects/deliveryProject.ts', 'frontend/modules/projects/application/scheduling.ts', 'frontend/modules/projects/application/execution.ts', 'frontend/modules/projects/application/approval.ts', 'frontend/modules/projects/application/packaging.ts', 'frontend/modules/platform/application/cloud.ts'].map((n) =>
      load(n),
    ),
  )
const { activeProject, savePlan, editProject, validPortfolio, runningSteps, record } = core
const company = () => model.makeCompany('远山书局', true)
test('交付项目 · 便携版验收穿过全部模块和恢复边界', async () => {
  const { summary, files } = await verifyDelivery()
  assert.equal(files, 10)
  assert.equal(summary.firstPassRate, 0.5)
})
test('交付项目 · 历史状态校验拒绝伪造通过、事件缺失和错误依赖版本', async () => {
  const c = company()
  savePlan(c, exampleSchedulePlan(c))
  await runExecution(c, { approved: true })
  const original = activeProject(c)
  editProject(c, original, (p) => approveStep(p, 'facts', 1, true))
  assert.equal(original.states.facts.phase, 'review')
  assert.throws(() => editProject(c, original, (p) => approveStep(p, 'actions', 1, true)), /变化/)
  const after = structuredClone(c.portfolio)
  assert.throws(() =>
    editProject(c, activeProject(c), (p) => {
      p.source = 'changed'
      throw Error('abort')
    }),
  )
  assert.deepEqual(c.portfolio, after)
  const restored = model.restore(model.backup(c), [])
  assert.deepEqual(restored.portfolio, c.portfolio)
  for (const corrupt of [
    (p) => (p.states.summary.phase = 'approved'),
    (p) => (p.states.summary.versions[0].inputs.actions = 2),
    (p) => p.events.pop(),
    (p) => (p.events[1].at = 0),
    (p) => (p.steps[0].deps = ['summary']),
    (p) => (p.steps[0].id = '__proto__'),
    (p) => (p.states.facts.versions[0].inputs.extra = 0),
    (p) => p.events.push({ type: 'export', at: p.updated }),
    (p) => (p.states.facts.versions[0].body = ''),
    (p) => (p.names.secret = 'x'),
  ]) {
    const clone = structuredClone(c)
    corrupt(activeProject(clone))
    assert.equal(validPortfolio(clone.portfolio), false, corrupt.toString())
    assert.throws(() => model.restore(model.backup(clone), []))
  }
})
test('交付项目 · 页面中断后不自动重发，完整快照经站点传输仅恢复新副本', async (t) => {
  const c = company()
  const p = savePlan(c, exampleSchedulePlan(c))
  editProject(c, p, (d) =>
    record(d, { at: Date.now(), type: 'start', engine: 'model', step: 'facts' }),
  )
  const preview = prepareSnapshot(c)
  assert.equal(preview.projects, 1)
  const cloud = openCloud({ path: ':memory:' })
  t.after(() => cloud.close())
  const { session } = await cloud.request({
    action: 'register',
    username: '试验书局',
    password: randomUUID(),
  })
  const { item } = await cloud.request({ action: 'push', session, base: 0, raw: preview.raw })
  const { raw } = await cloud.request({ action: 'pull', session, id: item.id })
  const next = model.restore(raw, [c])
  const project = activeProject(next)
  assert.notEqual(next.id, c.id)
  assert.equal(project.states.facts.phase, 'stopped')
  assert.equal(project.events.at(-1).engine, 'model')
  assert.equal(runningSteps(project).size, 0)
  assert.equal(runningSteps(activeProject(c)).size, 1)
  assert.equal(validPortfolio(next.portfolio), true)
  const count = project.events.length
  model.interrupt(next)
  assert.equal(project.events.length, count)
})
test('交付项目 · 切换、容量和版本保护，旧项目不能改动新项目', () => {
  const c = company()
  const plan = exampleSchedulePlan(c)
  const a = savePlan(c, plan)
  const b = savePlan(c, { ...plan, title: '读者来信' })
  assert.notEqual(a.id, b.id)
  assert.throws(() => savePlan(c, plan, a))
  assert.throws(() => editProject(c, a, () => {}))
  assert.equal(activeProject(c).title, '读者来信')
  for (let i = 2; i < core.limits.projects; i++) savePlan(c, plan)
  assert.throws(() => savePlan(c, plan), /最多/)
  assert.equal(validPortfolio(c.portfolio), true)
  const start = savePlan(c, plan, activeProject(c))
  for (let i = start.events.length; i < core.limits.events - 2; i++)
    record(start, { type: 'plan', at: Date.now() })
  record(start, { type: 'start', step: 'facts', at: Date.now(), engine: 'model' })
  assert.throws(() =>
    record(start, { type: 'start', step: 'risks', at: Date.now(), engine: 'model' }),
  )
  model.interrupt(c)
  assert.equal(start.events.length, core.limits.events)
  assert.ok(validPortfolio(c.portfolio))
})
async function desk(t, initial) {
  const ui = await run(t, initial)
  await ui.click('经营工作台', 'nav button')
  ui.d.querySelector('.ws-directory summary').click()
  const get = (s) => ui.d.querySelector(s)
  const field = (name) => get('[aria-label="' + name + '"]')
  const find = (name) =>
    ui
      .all('.ws-body button')
      .find((b) => b.textContent.trim() === name || b.getAttribute('aria-label') === name)
  async function until(query, label) {
    for (let i = 0; i < 200; i++) {
      const value = query()
      if (value) return value
      await wait()
    }
    assert.fail(label + ' · ' + get('.ws-body')?.textContent.slice(-450))
  }
  async function press(...names) {
    for (const name of names) {
      const button = await until(() => {
        let b = find(name)
        return b && !b.disabled && b
      }, name)
      button.click()
      await wait()
    }
  }
  async function permit(label, button) {
    const box = await until(() => field(label) && !field(label).disabled && field(label), label)
    assert.equal(box.checked, false, label)
    assert.equal(find(button).disabled, true, button)
    box.click()
    await press(button)
  }
  const fill = (label, text) => ui.fill(field(label), text)
  async function draft() {
    const plan = exampleSchedulePlan(ui.company())
    assert.equal(field('项目名称').value, '')
    assert.equal(field('项目资料').value, '')
    assert.equal(find('载入读书会示例'), undefined)
    await fill('项目名称', plan.title)
    await fill('项目目标', plan.goal)
    await fill('项目资料', plan.source)
    for (const [index, step] of plan.steps.entries()) {
      if (index) await press('添加任务')
      await fill('任务标题', step.title)
      await fill('执行人', step.owner)
      await fill('任务类型', step.kind)
      await fill('预计分钟', String(step.minutes))
      await fill('任务要求', step.prompt)
      for (const dep of step.deps) {
        const row = plan.steps.findIndex((s) => s.id === dep)
        field('依赖任务 ' + (row + 1)).click()
        await wait()
      }
    }
  }
  return {
    ...ui,
    draft,
    press,
    until,
    field,
    find,
    permit,
    fill,
    project: () => activeProject(ui.company()),
  }
}
test('交付项目 · 打包页面完成排期、并行、退回、批准、ZIP 和回放，关页重开仍可核验', async (t) => {
  const { press, until, find, permit, fill, company, downloads, project, state, click, draft } =
    await desk(t)
  await click('项目排期', '[data-module]')
  await draft()
  await press('保存排期', '前往并行执行')
  assert.equal(project().events.length, 1)
  await permit('授权本批执行', '开始执行')
  await press('前往版本审批', '退回修改')
  await fill('退回意见', '仅保留第 1 行')
  await permit('确认本次退回', '确认退回')
  const summary = project().steps.find((step) => step.kind === 'summary')
  assert.equal(project().states[summary.id].phase, 'stale')
  assert.equal(find('前往交付打包').disabled, true)
  await press('返回并行执行')
  await permit('授权本批执行', '开始执行')
  await press('前往版本审批')
  for (let i = 0; i < 4; i++) await permit('确认本次审批', '批准此版本')
  await press('前往交付打包', '预览交付包')
  await permit('确认本次下载', '下载交付包')
  assert.equal(downloads.length, 1)
  const bytes = new Uint8Array(await downloads[0].blob.arrayBuffer())
  assert.equal(Object.keys(unzipSync(bytes)).length, 10)
  const checked = await verifyPackage(bytes, project())
  assert.equal(checked.manifest.source, false)
  assert.deepEqual(
    checked.manifest.tasks.map((s) => s.version),
    [2, 1, 1, 2],
  )
  await until(() => project().events.at(-1).type === 'export', '导出事件')
  await press('查看项目回放', '上一步', '回到最新', '导出脱敏复盘')
  const report = JSON.parse(await downloads[1].blob.text())
  assert.equal(report.summary.attempts, 6)
  assert.equal(report.summary.peakParallel, 3)
  assert.equal(report.summary.exports, 1)
  assert.doesNotMatch(JSON.stringify(report), /山野|仅保留|小满|摄影/)
  const reopened = await desk(t, state())
  assert.deepEqual(reopened.company().portfolio, company().portfolio)
  await reopened.click('项目回放', '[data-module]')
  assert.ok(reopened.field('回放进度'))
  await reopened.press('进入交付打包')
  assert.ok(reopened.find('预览交付包'))
})
test('交付项目 · 离开草稿可取消，新建独立项目后选择、删除均只影响指定对象', async (t) => {
  const { press, fill, field, project, company, click, d, draft } = await desk(t)
  await click('项目排期', '[data-module]')
  await draft()
  await press('进入并行执行', '继续编辑')
  assert.equal(field('项目名称').value, '山野书店读书会')
  await press('保存排期')
  const first = project()
  await press('新建项目')
  await draft()
  await fill('项目名称', '冬季荐书')
  await press('保存排期')
  const second = project()
  assert.notEqual(first.id, second.id)
  await fill('切换交付项目', first.id)
  assert.equal(field('项目名称').value, first.title)
  await press('删除当前交付项目', '保留项目')
  assert.equal(company().portfolio.projects.length, 2)
  await press('删除当前交付项目', '确认删除项目')
  assert.deepEqual(company().portfolio.projects, [second])
  assert.equal(field('项目名称').value, second.title)
  await click('关闭工作台')
  assert.equal(d.querySelector('dialog.operations'), null)
  await click('冬季荐书已批准 0 / 4 项 · 并行执行', '.dp-resume')
  assert.equal(d.querySelector('.ws-body')?.dataset.panel, '64')
})

test('交付项目 · 桌面文稿只生成排期草稿，继续保存会撤销之前的离开提示', async (t) => {
  const { press, find, field, project, company, d, click, fill } = await desk(t)
  await click('桌面操作', '[data-module]')
  await fill('交付文件名', '预约说明')
  await fill('交付正文', '东厅可预约 24 席。\n西厅可预约 8 席。')
  await fill('调度目标', '核实东厅和西厅预约名额。')
  await press('预览交付', '转交项目排期')
  assert.equal(company().portfolio, undefined)
  const source = field('项目资料').value
  assert.match(source, /东厅/)
  assert.doesNotMatch(field('任务要求').value, /换书|店长/)
  await press('进入并行执行')
  assert.ok(find('放弃修改并离开'))
  await press('保存排期')
  assert.equal(find('放弃修改并离开'), undefined)
  assert.equal(d.querySelector('.ws-body').dataset.panel, '63')
  assert.equal(project().source, source)
  assert.deepEqual(
    project().events.map((e) => e.type),
    ['create'],
  )
  assert.doesNotMatch(JSON.stringify(project()), /店长|读书会|换书/)
})

test('交付项目 · 提前拒绝不能安全写入交付包的控制字符，允许正常的多语言标题', () => {
  const c = company()
  const plan = exampleSchedulePlan(c)
  for (const ch of ['\u202e', '\u2069', '\ufffe']) {
    assert.throws(() => savePlan(c, { ...plan, source: plan.source + ch }))
    assert.equal(c.portfolio, undefined)
  }
  const p = savePlan(c, { ...plan, title: '读书会 📚 · Book club' })
  assert.equal(p.title, '读书会 📚 · Book club')
  assert.ok(validPortfolio(c.portfolio))
})
