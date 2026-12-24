import assert from 'node:assert/strict'
import { test } from 'node:test'
import { load } from './load.mjs'
import { busyTask } from './office-work.mjs'

const path = 'frontend/modules/office/application/showroom/'
const { loadStudio } = await load(path + 'geometry.ts')
const { StudioMotion } = await load(path + 'motion.ts')
const { furniture, interior, companionModel } = await load(path + 'world.ts')
const { meetingSeats } = await load(path + 'routes.ts')
const { makeCompany, backup, restore, newItem, decor } = await load('shared/domain/office/model.ts')
const { seatPoint, yaw, sampleLayout, designError, offset } = await load(
  'shared/domain/office/layout.ts',
)
const { roles } = await load('shared/domain/collaboration/project.ts')
const { applyOfficeCommand } = await load('frontend/app/application/formCommands.ts')

function office(t) {
  const c = makeCompany('测试工作室', true)
  const studio = loadStudio()
  t.after(() => studio.dispose())
  const phases = [],
    activity = []
  const motion = new StudioMotion(
    studio,
    (_id, text) => activity.push(text),
    (v) => phases.push(v),
  )
  motion.sync(c)
  let time = 0
  function frame(n = 1, still = false) {
    for (let i = 0; i < n; i++) motion.step(c, (time += 1 / 30), 1 / 30, still)
  }
  return { c, studio, motion, phases, activity, frame }
}
const near = (a, b) => assert.ok(Math.hypot(a.x - b.x, a.z - b.z) < 0.002)
const deskFor = (c, a) => c.items.find((i) => i.id === a.seat)
function hire(c, n, seat = '') {
  const fields = { name: '同事' + n, role: '编辑', dept: c.depts[1], seat, grade: '专员', boss: '' }
  return applyOfficeCommand(c, {
    modal: 'hire',
    val: (k) => fields[k] ?? '',
    employee: '',
    selected: '',
    look: n % 6,
  }).id
}
test('M9 the Blender kit decodes offline, shares rigid geometry and releases it once', (t) => {
  const { studio } = office(t)
  const room = interior(studio)
  assert.ok(room.root.getObjectByName('glass'))
  assert.ok(!room.south.visible)
  for (const name of ['floor', 'sofa', 'keyboard', 'pantry', 'chair0', 'head4', 'dog', 'cat']) {
    const { position, normal, color } = studio.part(name).geometry.attributes
    assert.ok(position.count > 0)
    assert.equal(position.count, normal.count)
    assert.equal(color.count, normal.count)
    assert.ok(position.array.every(Number.isFinite))
  }
  for (const dog of [true, false]) companionModel(studio, dog).pose(1, true, false, false)
  const one = furniture(studio, { id: 'D1', kind: 'desk' })
  const two = furniture(studio, { id: 'D2', kind: 'desk' })
  assert.notEqual(one.getObjectByName('swivel'), two.getObjectByName('swivel'))
  const geo = one.getObjectByName('display').geometry
  assert.equal(two.getObjectByName('display').geometry, geo)
  let disposed = 0
  geo.addEventListener('dispose', () => disposed++)
  t.after(() => assert.equal(disposed, 1))
})

test('M9 a preview at an actual desk stands before walking and sits before typing without creating work', (t) => {
  const { c, motion, phases, activity, frame } = office(t)
  const before = JSON.stringify(c)
  assert.ok(motion.rehearse(c).path.length > 1)
  const a = [...motion.actors.values()].find((a) => a.target === 'preview')
  const start = seatPoint(deskFor(c, a))
  frame(9)
  assert.ok(a.figure.posture > 0 && a.figure.posture < 1)
  near(a.root.position, start)
  frame(27)
  assert.ok(a.figure.standing)
  assert.ok(Math.hypot(a.root.position.x - start.x, a.root.position.z - start.z) > 0.2)
  let pressed = false
  for (let i = 0; i < 420; i++) {
    frame()
    if (a.figure.keying > 0) {
      assert.ok(a.figure.seated)
      near(a.root.position, start)
      pressed = true
    }
  }
  assert.ok(pressed && a.figure.seated && !a.figure.keying)
  assert.ok(phases.includes('坐下') && phases.includes('走路') && phases.includes('打字'))
  assert.equal(phases.at(-1), '')
  assert.ok(!activity.includes('工作中'))
  assert.equal(JSON.stringify(c), before)
})

test('M9 real work interrupts the preview and pause, review, old tasks and reduced motion suppress typing', (t) => {
  const { c, motion, frame, phases } = office(t)
  motion.rehearse(c)
  frame(48)
  const [id, a] = [...motion.actors].find(([, a]) => a.target === 'preview')
  const task = busyTask(id)
  c.tasks.push(task)
  frame()
  assert.equal(phases.at(-1), '')
  assert.equal(a.figure.keying, 0)
  frame(110)
  assert.ok(a.figure.seated && a.figure.keying > 0.99)
  near(a.root.position, seatPoint(deskFor(c, a)))
  task.state = 'paused'
  frame()
  assert.equal(a.figure.keying, 0)
  task.state = 'review'
  frame()
  assert.equal(a.figure.keying, 0)
  task.state = 'doing'
  frame(2, true)
  assert.equal(a.figure.keying, 0)
  delete task.work
  frame(2)
  assert.equal(a.figure.keying, 0)
})

test('M9 a real meeting interrupts a trip and returns employees to their own desks', (t) => {
  const { c, motion, frame } = office(t)
  assert.ok(motion.visit(c, 'chat').names)
  frame(38)
  const members = Object.fromEntries(roles.map((role, i) => [role, c.staff[i]]))
  c.projects = [{ stage: 'meeting', members }]
  motion.sync(c)
  frame(460)
  const all = [...motion.actors.values()]
  for (const [n, a] of all.entries()) {
    assert.equal(a.meetingSeat, n)
    near(a.root.position, meetingSeats[n])
    assert.ok(a.figure.seated && !a.trip && !a.figure.keying && a.activity === '开会中')
  }
  c.projects = []
  motion.sync(c)
  frame(530)
  for (const a of all) near(a.root.position, seatPoint(deskFor(c, a)))
})

test('M10 rotating and moving a desk keeps the employee, swivel chair and keyboard aligned', (t) => {
  const { c, motion, studio } = office(t)
  const a = motion.actors.get(c.staff[0].id)
  c.layout = { expanded: true, areas: [], walls: [] }
  const desk = deskFor(c, a)
  desk.x = -4.5
  desk.z = 8.5
  for (let turn = 0; turn < 4; turn++) {
    desk.rotation = turn
    assert.equal(designError(c, c), '')
    motion.sync(c, true)
    const group = furniture(studio, desk)
    group.rotation.y = yaw(desk)
    group.position.set(desk.x, 0, desk.z)
    group.updateMatrixWorld()
    const chair = group.getObjectByName('swivel'),
      keys = group.getObjectByName('keyboard')
    near(a.root.position, seatPoint(desk))
    near(chair.getWorldPosition(chair.position.clone()), a.root.position)
    near(keys.getWorldPosition(keys.position.clone()), offset(desk, 0, 0.164))
    assert.ok(Math.abs(a.root.rotation.y - yaw(desk)) < 1e-6)
    assert.ok(a.figure.seated)
  }
  for (const kind of Object.keys(decor))
    assert.ok(furniture(studio, { kind, id: 'D1' }).children.length)
})

test('M10 a restored four-person floor grows past six and routes through the new doorway', (t) => {
  const { c, motion, frame } = office(t)
  const saved = backup(c)
  const old = restore(saved, [])
  assert.equal(old.layout, undefined)
  Object.assign(c, sampleLayout(c))
  const fifth = hire(c, 5, 'D5')
  hire(c, 6, 'D6')
  const seventh = hire(c, 7)
  assert.equal(designError(c, c), '')
  motion.sync(c)
  assert.equal(motion.actors.size, 7)
  for (const [id, a] of motion.actors) {
    assert.ok(a.figure && a.figure.seated)
    near(a.root.position, seatPoint(deskFor(c, a)))
    if (id !== fifth) c.tasks.push(busyTask(id))
  }
  assert.ok(motion.visit(c, 'coffee').names)
  const visitor = motion.actors.get(fifth)
  assert.ok(visitor.path.some((p) => Math.abs(p.z - 6) < 0.21 && Math.abs(p.x + 3.5) < 0.76))
  frame(51)
  c.tasks.push(busyTask(fifth))
  frame(168)
  near(visitor.root.position, seatPoint(deskFor(c, visitor)))
  assert.ok(visitor.figure.keying > 0.9 && motion.actors.get(seventh).figure.keying > 0.9)
  c.tasks = []
  const restored = restore(backup(c), [])
  assert.equal(restored.layout.expanded, true)
  assert.equal(restored.staff.length, 7)
  assert.deepEqual(restored.items, c.items)
  assert.deepEqual(c.items.slice(0, 4), old.items)
})

test('M10 changing layout cancels the preview and cannot leave an actor moving on an obsolete path', (t) => {
  const { c, motion, frame } = office(t)
  motion.rehearse(c)
  frame(40)
  c.items.push(newItem(c.items, 'plant'))
  motion.sync(c, true)
  assert.equal(motion.playing, false)
  for (const a of motion.actors.values()) {
    assert.deepEqual(a.path, [])
    near(a.root.position, seatPoint(deskFor(c, a)))
  }
  const gone = c.staff.pop()
  motion.sync(c)
  assert.ok(!motion.actors.has(gone.id))
})
test('M10 a browser without WebGL retains the same editable and expandable floor', async (t) => {
  const { run } = await import('./browser-fixture.mjs')
  const { click, company, all } = await run(t)
  assert.equal(all('.showroom').length, 0)
  const before = company()
  await click('布置', 'nav button')
  await click('扩建南区 +84 m²')
  await click('添加工位')
  const desk = company().items.at(-1)
  assert.equal(desk.kind, 'desk')
  assert.ok(desk.z > 5.5)
  await click('撤销')
  await click('撤销')
  assert.deepEqual(company().items, before.items)
  assert.equal(company().layout, undefined)
})

test('M10 creating furnished studios and undoing or redoing them takes one step across views', async (t) => {
  const { run } = await import('./browser-fixture.mjs')
  const { click, company } = await run(t)
  const original = company()
  await click('布置', 'nav button')
  await click('平面建造')
  await click('扩建并布置两间工作室')
  const expanded = company()
  assert.equal(expanded.layout.areas.length, 2)
  assert.equal(expanded.items.length, 12)
  assert.deepEqual(expanded.staff, original.staff)
  await click('3D 预览')
  await click('撤销')
  assert.deepEqual(company().items, original.items)
  assert.equal(company().layout, undefined)
  await click('重做')
  assert.deepEqual(company().items, expanded.items)
  assert.deepEqual(company().layout, expanded.layout)
})
