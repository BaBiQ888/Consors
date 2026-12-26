import assert from 'node:assert/strict'
import { test } from 'node:test'
import { html, run, wait } from './browser-fixture.mjs'
import { load } from './load.mjs'

const model = await load('shared/domain/office/model.ts')
const floors = await load('shared/domain/office/expansion.ts')
function sample() {
  const save = model.firstSave()
  const c = save.companies[0]
  floors.addFloor(c)
  floors.addFloor(c)
  floors.renameFloor(c, 3, '创作部')
  floors.beginFloorVisit(c, 2, 1, c.staff[0].id)
  return { c, save }
}

test('M21 在主场景切换真实楼层，只显示本层员工和相邻虚化预览', async t => {
  const { save, c } = sample()
  const ui = await run(t, save)
  const { d, all, click } = ui
  assert.equal(all('.floor-rail [data-level]').length, 3)
  assert.equal(all('.pin[data-office-owner]').length, 3)
  await click('切换到 2F 研习中心')
  ui.render(600)
  assert.equal(all('.pin[data-office-owner]').length, 1)
  assert.equal(d.querySelector('.pin[data-office-owner]').dataset.officeOwner, c.staff[0].id)
  assert.equal(all('.manager-pin').length, 0)
  assert.equal(all('.floor-preview:not([hidden])').length, 2)
  await click('查看' + c.staff[0].name)
  await click('历史', '.staff-views button')
  assert.equal(all('.employee-panel').length, 1)
  assert.equal(all('aside').length, 0)
  await click('切换到 3F 创作部')
  ui.render(900)
  assert.equal(all('.pin[data-office-owner], .employee-panel').length, 0)
  assert.equal(all('.floor-preview:not([hidden])').length, 1)
  assert.deepEqual(ui.company().m21, c.m21)
  assert.equal(ui.company().tasks.length, 0)
})

test('M21 滚轮按一段手势切一层，固定后改为缩放，触屏与键盘尊重边界', async t => {
  const { save, c } = sample()
  const { w, d, click } = await run(t, save)
  const canvas = d.querySelector('.world canvas')
  const stage = () => d.querySelector('.meeting-space') ?? canvas
  const level = () => stage() === canvas ? Number(canvas.parentElement.dataset.level) : 'meeting'
  async function wheel(deltaY, timeStamp, ctrlKey = false) {
    const event = new w.WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY, ctrlKey })
    Object.defineProperty(event, 'timeStamp', { value: timeStamp })
    stage().dispatchEvent(event)
    await wait()
  }
  async function swipe(y, last, end = 'pointerup') {
    for (const [type, clientY] of [['pointerdown', y], ['pointermove', last], [end, last]]) {
      const event = new w.MouseEvent(type, { clientX: 4, clientY, bubbles: true })
      Object.defineProperty(event, 'pointerType', { value: 'touch' })
      stage().dispatchEvent(event)
    }
    await wait()
  }
  async function key(value) {
    w.dispatchEvent(new w.KeyboardEvent('keydown', { key: value, cancelable: true }))
    await wait()
  }
  await wheel(-20, 10)
  assert.equal(level(), 1)
  await wheel(-35, 50)
  assert.equal(level(), 'meeting')
  assert.equal(d.querySelectorAll('.floor-preview:not([hidden])').length, 2)
  assert.equal(d.querySelector('.floor-rail [data-meeting]').getAttribute('aria-pressed'), 'true')
  await wheel(-150, 85)
  assert.equal(level(), 'meeting')
  await wheel(-90, 330)
  assert.equal(level(), 2)
  await click('固定当前楼层')
  await wheel(-110, 400)
  assert.notEqual(d.querySelector('.camera span').textContent, '100%')
  await swipe(12, 103)
  await key('PageUp')
  assert.equal(level(), 2)
  const stored = JSON.parse(w.localStorage.getItem('consors:floor:v1:' + c.id))
  assert.deepEqual(stored, { level: 2, locked: true })
  await click('取消固定楼层')
  await wheel(-100, 660, true)
  await swipe(12, 103, 'pointercancel')
  assert.equal(level(), 2)
  await swipe(12, 103)
  assert.equal(level(), 3)
  await key('PageUp')
  assert.equal(level(), 3)
  await swipe(120, 20)
  assert.equal(level(), 2)
  await key('PageDown')
  assert.equal(level(), 'meeting')
  await key('PageDown')
  assert.equal(level(), 1)
  await key('PageDown')
  assert.equal(level(), 1)
})

test('M21 从楼层导览新增、分配常驻员工、进入楼层、查看本人档案并迁回一层', async t => {
  const ui = await run(t)
  const { d, click, all } = ui
  const [person] = ui.company().staff
  assert.equal(all('.floor-rail [data-meeting], .floor-rail [data-level]').length, 2)
  assert.equal(all('.floor-preview.above:not([hidden])').length, 1)
  assert.equal(all('.floor-preview.below:not([hidden])').length, 0)
  await click('楼层导览')
  await click('共 1 层 · 管理楼层与装修')
  await click('新增楼层')
  assert.equal(d.querySelector('.world').dataset.level, '2')
  await ui.fill('.m21 [aria-label="选择常驻员工"]', person.id)
  await click('调入本层')
  await click('进入本层')
  ui.render(830)
  assert.equal(all('dialog, .manager-pin').length, 0)
  assert.equal(all('.pin[data-office-owner]').length, 1)
  await click('查看' + person.name)
  await click('档案', '.staff-views button')
  assert.match(d.querySelector('.employee-panel dl').textContent, /常驻楼层2F/)
  await click('编辑档案')
  await ui.fill('[name="officeLevel"]', '1')
  await click('保存档案')
  assert.equal(d.querySelector('.world').dataset.level, '1')
  assert.equal(ui.company().staff[0].seat, person.seat)
  assert.equal(floors.workLevel(ui.company(), person.id), 1)
  assert.equal(all('.employee-panel, .manager-pin').length, 2)
  assert.equal(ui.company().tasks.length, 0)
})

test('M21 常驻与临时来访分开保存，离岗释放，拒绝重复编号及关闭有常驻员工的楼层', async () => {
  const { c } = sample()
  const [person] = c.staff
  const before = structuredClone([c.staff, c.items, c.tasks])
  floors.assignFloor(c, person.id, 3)
  assert.equal(floors.staffLevel(c, person.id), 2)
  assert.throws(() => floors.removeTop(c, 3), /常驻/)
  assert.throws(() => floors.assignFloor(c, person.id, 4), /楼层/)
  assert.throws(() => floors.assignFloor(c, 'other', 2), /在职/)
  const copy = model.restore(model.backup(c), [])
  assert.equal(floors.workLevel(copy, person.id), 3)
  floors.endFloorVisit(copy, person.id)
  assert.equal(floors.staffLevel(copy, person.id), 3)
  assert.deepEqual([c.staff, c.items, c.tasks], before)
  copy.m21.floors[0].residents = [person.id]
  assert.equal(floors.validM21(copy.m21, copy), false)
  copy.m21.floors[0].residents = ['missing']
  assert.equal(floors.validM21(copy.m21, copy), false)
  const hr = await load('shared/domain/office/talent.ts')
  hr.depart(c, person.id, 'suspend', '')
  assert.equal(floors.validM21(c.m21, c), true)
  assert.equal(floors.visiting(c, person.id), undefined)
  floors.removeTop(c, 3)
  assert.equal(c.m21.floors.length, 1)
})

test('M21 固定楼层随公司恢复，关闭顶层时回到有效楼层并清除固定', async t => {
  const { save, c } = sample()
  const key = 'consors:floor:v1:' + c.id
  const preference = { level: 3, locked: true }
  const ui = await run(t, save, {
    html: html.replace('<body>', '<body><script>localStorage.setItem(' +
      JSON.stringify(key) + ',' + JSON.stringify(JSON.stringify(preference)) + ')</script>'),
  })
  const level = () => ui.d.querySelector('.world').dataset.level
  assert.equal(level(), '3')
  assert.equal(ui.btn('取消固定楼层').getAttribute('aria-pressed'), 'true')
  await ui.click('楼层导览')
  await ui.click('共 3 层 · 管理楼层与装修')
  assert.match(ui.d.querySelector('.m21-map h3').textContent, /创作部/)
  await ui.click('关闭顶层')
  await ui.click('确认关闭顶层')
  await ui.click('进入本层')
  assert.equal(level(), '2')
  assert.equal(ui.btn('固定当前楼层').getAttribute('aria-pressed'), 'false')
  assert.deepEqual(JSON.parse(ui.w.localStorage.getItem(key)), { level: 2, locked: false })
  await ui.click('管理房间 B · 图书馆')
  assert.equal(ui.d.querySelectorAll('.m21-grid button')[1].getAttribute('aria-pressed'), 'true')
})

test('M21 未扩建也能上下滑动，固定会议室后滚轮缩放，编辑时不误切楼层', async t => {
  const ui = await run(t)
  const { w, d, click, company, all } = ui
  const storey = () => d.querySelector('.meeting-space')
  const active = () => storey() ?? d.querySelector('.world canvas')
  const key = 'consors:floor:v1:' + company().id
  async function swipe(start, end, last = 'pointerup') {
    for (const [type, clientY] of [['pointerdown', start], ['pointermove', end], [last, end]]) {
      const e = new w.MouseEvent(type, { clientX: 10, clientY, bubbles: true })
      Object.defineProperties(e, { pointerType: { value: 'touch' }, pointerId: { value: 2 } })
      active().dispatchEvent(e)
    }
    await wait()
  }
  const wheel = async (deltaY, ctrlKey = false) => {
    active().dispatchEvent(new w.WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY, ctrlKey }))
    await wait()
  }
  await swipe(40, 130)
  assert.ok(storey())
  assert.equal(all('.floor-preview.below:not([hidden])').length, 1)
  assert.equal(all('.floor-preview.above:not([hidden])').length, 0)
  await swipe(180, 90, 'pointercancel')
  await swipe(120, 80)
  await wheel(90, true)
  assert.ok(storey())
  await click('固定当前楼层')
  assert.deepEqual(JSON.parse(w.localStorage.getItem(key)), { level: 1, locked: true, meetings: true })
  const zoom = () => d.querySelector('.meeting-zoom small').textContent
  const before = zoom()
  await wheel(-100)
  assert.notEqual(zoom(), before)
  await swipe(180, 80)
  assert.ok(storey())
  await click('取消固定楼层')
  await click('添加会议室')
  await wheel(100)
  assert.ok(d.querySelector('.room-form'))
  await click('返回会议室层')
  await swipe(180, 80)
  assert.equal(storey(), null)
  await click('切换到会议室层')
  await wheel(100)
  assert.equal(storey(), null)
  assert.equal(company().m21, undefined)
})

test('M21 重新打开时恢复本公司固定的会议室，手动选择大厅后保留固定', async t => {
  const save = model.firstSave()
  const key = 'consors:floor:v1:' + save.companies[0].id
  const pref = { level: 1, locked: true, meetings: true }
  const ui = await run(t, save, {
    html: html.replace('<body>', '<body><script>localStorage.setItem(' +
      JSON.stringify(key) + ',' + JSON.stringify(JSON.stringify(pref)) + ')</script>'),
  })
  assert.ok(ui.d.querySelector('.meeting-space'))
  assert.equal(ui.btn('取消固定楼层').getAttribute('aria-pressed'), 'true')
  await ui.click('切换到 1F 办公室')
  assert.equal(ui.d.querySelector('.meeting-space'), null)
  assert.deepEqual(JSON.parse(ui.w.localStorage.getItem(key)), { level: 1, locked: true })
})
