import test from 'node:test'
import assert from 'node:assert/strict'
import { run, wait } from './browser-fixture.mjs'
import { load } from './load.mjs'
import { openHub } from '../backend/dist/modules/organization/application/hub.js'

const [model, m22, m25, { makeDemo }] = await Promise.all(
  ['shared/domain/office/model.ts', 'frontend/modules/platform/application/cloud.ts', 'shared/domain/office/industries.ts', 'frontend/demos/demo.ts'].map((k) => load(k)),
)
const panel = '.ws-body'
async function until(check, ui) {
  for (let i = 0; i < 120; i++) {
    if (check()) return
    await wait()
  }
  assert.fail(
    'No expected change. ' +
      ui.d.querySelector('.ws-body')?.textContent.slice(0, 155) +
      ' ' +
      ui.d.querySelector('[role=alert]')?.textContent.slice(0, 120),
  )
}
function play(ui) {
  const field = (selector) => {
    const el = ui.d.querySelector(selector)
    assert.ok(el, selector)
    return el
  }
  async function change(selector, value) {
    const el = field(selector)
    const prototype = Object.getPrototypeOf(el)
    Object.getOwnPropertyDescriptor(prototype, 'value').set.call(el, value)
    el.dispatchEvent(new ui.w.Event('input', { bubbles: true }))
    await wait()
  }
  async function click(...names) {
    for (const name of names) {
      const buttons = ui.all(panel + ' button')
      const b = buttons.find(
        (el) => el.textContent.trim() === name || el.getAttribute('aria-label') === name,
      )
      assert.ok(
        b && !b.disabled,
        'Expected active ' +
          name +
          ' among ' +
          buttons.map((b) => b.textContent.trim().slice(0, 18)).join('/'),
      )
      b.click()
      await wait()
    }
  }
  async function authorize(count) {
    const input = field('.m13-check input[type="checkbox"]')
    assert.equal(input.checked, false)
    assert.equal(ui.btn('开始协作', panel + ' button').disabled, true)
    input.click()
    await wait()
    await click('开始协作')
    // Saving the company precedes React rendering the new review controls.
    await until(
      () =>
        ui.company().tasks.length === count &&
        ui.all(panel + ' button').some((b) => !b.disabled && b.textContent.trim() === '验收通过'),
      ui,
    )
    assert.equal(ui.company().tasks[0].state, 'review')
    assert.equal(ui.company().m13.runs[0].calls, 0)
  }
  return { field, click, change, authorize }
}

test('M25→13→26→27→13 packaged · first order to next delivery with separate authorization and version-specific checklist', async (t) => {
  const ui = await run(t)
  const { field, click, change, authorize } = play(ui)
  const original = ui.company()
  await ui.click('经营工作台', 'nav button')
  field('.ws-directory summary').click()
  await ui.click('行业模板', '.ws-directory button')
  await change('[aria-label="新公司名称"]', original.name)
  await click('软件公司', '创建公司')
  assert.equal(ui.state().companies.length, 1)
  await change('[aria-label="新公司名称"]', '远山软件')
  await click('创建公司')
  assert.equal(ui.company().m25.template, 'software')
  assert.equal(ui.company().staff.length, 4)
  assert.equal(ui.company().tasks.length, 0)
  assert.equal(ui.d.querySelector(panel), null)
  assert.equal(ui.d.querySelector('.ws-next'), null)
  await ui.click('经营工作台', 'nav button')
  field('.ws-directory summary').click()
  await ui.click('团队协作', '.ws-directory button')
  assert.equal(field(panel).dataset.panel, '13')
  assert.equal(field('[aria-label="协作原文"]').value, '')
  assert.equal(field('[aria-label="协作目标"]').value, '')
  const draft = m25.firstOrder(ui.company())
  await change('[aria-label="协作目标"]', draft.goal)
  await change('[aria-label="协作原文"]', draft.text)
  assert.match(field('[aria-label="协作原文"]').value, /旧版客户端/)
  assert.equal(ui.all('.m13-person input:checked').length, 2)
  await authorize(1)
  const first = ui.company().tasks[0]
  assert.match(first.work.body, /断网恢复/)
  await click('验收通过', '工作复盘', '下一步', '采用建议清单')
  assert.equal(field('[aria-label="选择复盘交付"]').value, first.id)
  await change('[aria-label="改进意见"]', '内部备注：单独与叶青核对试用名单，禁止写入流程。')
  await click('保存复盘')
  const saved = ui.company().m26.entries[0]
  assert.equal(saved.target, first.id)
  assert.ok(saved.steps.length >= 3)
  await click('存为部门流程')
  const preview = field('.m26-share').textContent
  assert.doesNotMatch(preview, /旧版客户端|叶青|试用名单/)
  await click('确认转交')
  assert.equal(field(panel).dataset.panel, '27')
  assert.equal(field('.m27 textarea').value, saved.steps.join('\n'))
  assert.equal(ui.company().m27, undefined)
  await click('确认保存流程')
  assert.doesNotMatch(field(panel).textContent, /载入新材料示例/)
  const material = '.m27 textarea[placeholder="粘贴新材料，保留原文换行。"]'
  assert.equal(field(material).value, '')
  await change(material, '开放日在周五举行。\n小赵负责汇总名单。\n活动时间尚待确认。')
  await click('带入团队协作')
  assert.equal(field(panel).dataset.panel, '13')
  assert.match(field('[aria-label="协作原文"]').value, /开放日/)
  assert.doesNotMatch(field('[aria-label="协作原文"]').value, /旧版客户端|叶青|试用名单/)
  assert.equal(ui.company().tasks.length, 1)
  await authorize(2)
  const second = ui.company().tasks[0]
  assert.notEqual(second.id, first.id)
  assert.ok(!second.work.body.includes('旧版客户端'))
  assert.equal(ui.company().m27.links[0].task, second.id)
  assert.equal(ui.company().m27.links[0].version, 1)
  await click('查看流程清单')
  field('.m27-checks input').click()
  await wait()
  assert.deepEqual(ui.company().m27.links[0].checked, [0])
  assert.equal(ui.company().tasks[0].state, 'review')
  await click('编辑流程')
  await change('.m27 textarea', saved.steps.join('\n') + '\n提交之前核实第二位复核人')
  await click('保存为 v2')
  const c = ui.company()
  assert.equal(c.m27.routines[0].versions.length, 2)
  assert.equal(c.m27.links[0].version, 1)
  assert.equal(ui.all('.m27-checks input').length, saved.steps.length)
  assert.deepEqual(c.m27.links[0].checked, [0])
  assert.deepEqual(ui.state().companies[0], original)
  const restored = model.restore(model.backup(c), [c])
  for (const key of ['m25', 'm26', 'm27']) assert.deepEqual(restored[key], c[key])
  const hub = openHub({ path: ':memory:' })
  t.after(() => hub.close())
  const { session } = await hub.request({
    action: 'register',
    username: '远山验收',
    password: 'test-account-only',
  })
  const { item } = await hub.request({
    session,
    action: 'push',
    base: 0,
    raw: m22.prepareSnapshot(c).raw,
  })
  const { raw } = await hub.request({ session, action: 'pull', id: item.id })
  const remote = model.restore(raw, [])
  assert.deepEqual(remote.m27, c.m27)
  assert.deepEqual(remote.m26, c.m26)
  assert.equal(remote.m25.template, 'software')
  const reloaded = await run(t, ui.state())
  assert.deepEqual(reloaded.company().m27, c.m27)
  const reopened = play(reloaded)
  const banner = reopened.field('.ws-next')
  assert.match(banner.textContent, /查看流程清单/)
  banner.click()
  await wait()
  assert.equal(reopened.field('[aria-label="关联工作单"]').value, second.id)
  assert.equal(reopened.field('.m27-checks input').checked, true)
  await reopened.click('查看工作单')
  reopened.field('.file-card').click()
  await wait()
  await reloaded.click('保存修改')
  assert.deepEqual(reloaded.company().m27.links[0].checked, [0])
  reopened.field('.file-card').click()
  await wait()
  await reopened.change(
    '[aria-label="Markdown 正文"]',
    second.work.body + '\n修订：开放日改为周一。',
  )
  await reloaded.click('保存修改')
  assert.deepEqual(reloaded.company().m27.links[0].checked, [])
  assert.equal(reloaded.company().m27.links[0].version, 1)
  await reloaded.click('验收通过')
  assert.equal(reloaded.company().tasks[0].state, 'done')
})

test('M26 · project room opens the matching review even when another project is approved', async (t) => {
  const company = await makeDemo()
  const ui = await run(t, { companies: [company], active: company.id })
  const p = ui.company().projects.find((p) => p.stage === 'review')
  assert.ok(p)
  await ui.click('会议', 'nav button')
  await ui.click('打开项目' + p.title, '.project-card')
  await ui.click('项目复盘')
  assert.equal(ui.d.querySelector('[aria-label="选择复盘交付"]').value, p.id)
  assert.equal(ui.d.querySelector(panel).dataset.panel, '26')
})

test('M25 · original create dialog opens a four-person team without a sample draft or active run', async (t) => {
  const ui = await run(t)
  await ui.click('创建公司')
  ui.val('name', '云岭设计')
  ui.d.querySelector('[data-template="design"]').click()
  await wait()
  await ui.click('创建并进入')
  const c = ui.company()
  assert.equal(c.name, '云岭设计')
  assert.equal(c.m25.template, 'design')
  assert.deepEqual(c.tasks, [])
  assert.equal(c.staff.length, 4)
  assert.equal(ui.d.querySelector('.ws-next'), null)
  assert.doesNotMatch(ui.d.body.textContent, /首单示例|预览首单/)
  await ui.click('经营工作台', 'nav button')
  ui.d.querySelector('.ws-directory summary').click()
  await ui.click('团队协作', '.ws-directory button')
  assert.equal(ui.d.querySelector('[aria-label="协作原文"]').value, '')
  assert.ok(ui.btn('开始协作', panel + ' button').disabled)
  assert.equal(ui.company().m13, undefined)
})
