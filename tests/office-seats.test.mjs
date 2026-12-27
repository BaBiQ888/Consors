import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { run, wait } from './browser-fixture.mjs'
import { load } from './load.mjs'

const office = 'frontend/modules/office/application/'
const { firstSave } = await load('shared/domain/office/model.ts')
const floors = await load('shared/domain/office/expansion.ts')
const { floorScene } = await load(office + 'floorScene.ts')
const { SeatChoices, floorSeats } = await load(office + 'seats.ts')
const { StudioMotion } = await load(office + 'showroom/motion.ts')

function sample() {
  const save = firstSave()
  const c = save.companies[0]
  floors.addFloor(c)
  floors.fitRoom(c, 2, 3, 'training')
  floors.assignFloor(c, c.staff[0].id, 2)
  floors.assignFloor(c, c.staff[1].id, 2)
  floors.beginFloorVisit(c, 2, 2, c.staff[2].id)
  return { save, c }
}

test('M21 楼上家具与座位一一对应，来访直接落座，换座不修改档案、来访、工位或任务', () => {
  const { c } = sample()
  const original = structuredClone(c)
  const view = floorScene(c, 2)
  const seats = new SeatChoices(c.id)
  const plan = seats.plan(view, 2)
  assert.equal(plan.seats.length, 6 + 3 + 3 + 6 + 2)
  assert.equal(new Set(plan.seats.map(s => s.key)).size, 20)
  assert.equal(view.items.length, 2)
  const [a, b, visitor] = view.staff
  assert.equal(plan.occupants.get(visitor.id).key, '2/server/1')
  const back = plan.seats.find(s => s.key === '3/training/5')
  assert.equal(back.face, -Math.PI)
  seats.choose(view, 2, a.id, back)
  seats.choose(view, 2, b.id, plan.seats.find(s => s.key === '1/library/2'))
  const moved = seats.plan(view, 2)
  const motion = new StudioMotion(undefined, () => {}, () => {})
  motion.sync(view, false, moved.occupants)
  motion.step(view, 1, 0.1, false)
  for (const e of view.staff) {
    const actor = motion.actors.get(e.id)
    const p = moved.occupants.get(e.id)
    assert.deepEqual(actor.root.position.toArray(), [p.x, p.lift, p.z])
    assert.equal(actor.root.rotation.y, p.face)
  }
  const current = motion.actors.get(a.id)
  motion.step(view, 1.1, 0.1, false, false, {
    at: { x: back.x + 2, z: back.z }, talking: a.id, gaze: '',
  })
  assert.notEqual(current.root.rotation.y, back.face)
  assert.deepEqual(current.root.position.toArray(), [back.x, back.lift, back.z])
  motion.step(view, 1.2, 0.1, false)
  assert.equal(current.root.rotation.y, back.face)
  assert.deepEqual(c, original)
  floors.fitRoom(c, 2, 3, 'empty')
  const updated = seats.plan(floorScene(c, 2), 2)
  assert.equal(updated.occupants.get(a.id).desk, a.seat)
  assert.equal(updated.occupants.get(b.id).key, '1/library/2')
})

test('M21 培训室六把椅子可同时使用，三位正式来访者仍各有座位', () => {
  const { c } = sample()
  const [a, b, visitor, other] = c.staff
  floors.endFloorVisit(c, visitor.id)
  for (const e of [a, b, visitor]) floors.beginFloorVisit(c, 2, 0, e.id)
  const extras = [4, 5].map(i => ({ ...other, id: 'staff' + i, seat: 'desk' + i }))
  c.staff.push(...extras)
  for (const e of [other, ...extras]) floors.assignFloor(c, e.id, 2)
  const view = floorScene(c, 2)
  const choices = new SeatChoices(c.id)
  const chairs = choices.plan(view, 2).seats.filter(s => s.room === 0)
  for (const [index, person] of [other, ...extras].entries())
    choices.choose(view, 2, person.id, chairs[3 + index])
  const occupied = [...choices.plan(view, 2).occupants.values()]
  assert.equal(new Set(occupied.map(s => s.key)).size, 6)
  assert.ok(occupied.every(s => s.room === 0))
  assert.equal(c.m21.floors[0].rooms[0].visitors.length, 3)
})

test('M9 会议椅、双人沙发、软墩跟随家具与房间旋转，避开总经理并为会议让座', () => {
  const c = firstSave().companies[0]
  c.items.push({ id: 'S1', kind: 'sofa', x: 0, z: 0, rotation: 1 },
    { id: 'P1', kind: 'stool', x: 1, z: 1 })
  c.layout = { areas: [], walls: [], placements: { meeting: { x: 2, z: 3, rotation: 1 } } }
  const seats = floorSeats(c)
  assert.equal(seats.filter(s => s.meeting).length, 4)
  assert.equal(seats.filter(s => s.key.startsWith('lounge/sofa/')).length, 2)
  assert.equal(seats.some(s => s.key.startsWith('ceo/swivel/')), false)
  assert.equal(seats.filter(s => s.key.startsWith('sofa/S1/')).length, 2)
  assert.ok(seats.some(s => s.key === 'stool/P1'))
  const chair = seats.find(s => s.meeting)
  assert.equal(chair.face, -Math.PI / 2)
  assert.ok(Math.abs(chair.x - 3.06) < 0.001)
  const choices = new SeatChoices(c.id)
  const [owner, other] = c.staff
  choices.choose(c, 1, owner.id, chair)
  choices.choose(c, 1, other.id, chair)
  const plan = choices.plan(c, 1)
  assert.equal(plan.occupants.get(owner.id).key, chair.key)
  assert.equal(plan.occupants.get(other.id).desk, other.seat)
  assert.equal(choices.plan(c, 1, true).occupants.get(owner.id).desk, owner.seat)
  assert.equal(choices.plan(c, 1).occupants.get(owner.id).key, chair.key)
})

function pointer(ui, pin, name, x = 20, y = 60, type = 'mouse') {
  const e = new ui.w.MouseEvent(name, { bubbles: true, clientX: x, clientY: y, button: 0 })
  Object.defineProperties(e, { pointerId: { value: 7 }, pointerType: { value: type } })
  pin.dispatchEvent(e)
}

test('M1 名牌长按高亮空位，吸附、落座、换层恢复和取消都不触发私聊或协作草稿', async t => {
  const { c, save } = sample()
  const ui = await run(t, save)
  const { all, w, d, click, render } = ui
  const [a, b] = c.staff
  const pin = e => d.querySelector('[data-office-owner="' + e.id + '"].pin')
  const targets = () => all('.seat-target')
  const key = 'consors:seats:v1:' + c.id
  await click('切换到 2F 研习中心')
  render(600)
  const origin = pin(a).style.left
  const sidebar = d.querySelector('aside')
  pointer(ui, pin(a), 'pointerdown')
  await delay(430)
  assert.equal(targets().length, 17)
  assert.equal(d.querySelector('[data-seat="2/server/1"]'), null)
  const target = d.querySelector('[data-seat="3/training/2"]')
  const x = parseFloat(target.style.left), y = parseFloat(target.style.top)
  pointer(ui, pin(a), 'pointermove', x, y)
  assert.ok(target.hasAttribute('data-target'))
  render(900)
  pointer(ui, pin(a), 'pointerup', x, y)
  pin(a).dispatchEvent(new w.MouseEvent('click', { bubbles: true, detail: 1 }))
  render(1200)
  await wait()
  const stored = w.localStorage.getItem(key)
  assert.match(stored, /3\/training\/2/)
  assert.equal(targets().length, 0)
  assert.notEqual(pin(a).style.left, origin)
  assert.equal(all('.employee-panel,.head-actions').length, 0)
  assert.ok(d.querySelector('aside') === sidebar)
  await click('切换到 1F 办公室')
  await click('切换到 2F 研习中心')
  render(1600)
  assert.ok(Math.abs(parseFloat(pin(a).style.left) - x) < 1)
  for (const stop of ['pointercancel', 'Escape', 'pointerup']) {
    pointer(ui, pin(b), 'pointerdown', 20, 60, 'touch')
    await delay(420)
    assert.equal(d.querySelector('[data-seat="3/training/2"]'), null)
    assert.ok(d.querySelector('[data-seat="desk/' + a.seat + '"]'))
    if (stop === 'Escape') w.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape' }))
    else pointer(ui, pin(b), stop, -50, -50, 'touch')
    assert.equal(targets().length, 0)
    assert.equal(w.localStorage.getItem(key), stored)
  }
  assert.deepEqual(ui.company().tasks, [])
  assert.deepEqual(ui.company().m21, c.m21)
})

test('M1 键盘可选空座并恢复焦点，切层中断长按', async t => {
  const { save } = sample()
  const ui = await run(t, save)
  const { w, d, click } = ui
  const pin = d.querySelector('.pin[data-office-owner]')
  pin.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'm', bubbles: true }))
  assert.ok(d.activeElement.matches('.seat-target'))
  d.activeElement.click()
  assert.equal(d.activeElement, pin)
  assert.equal(d.querySelector('.seat-targets'), null)
  pointer(ui, pin, 'pointerdown')
  await click('切换到 2F 研习中心')
  await delay(420)
  assert.equal(d.querySelector('.seat-targets'), null)
})
