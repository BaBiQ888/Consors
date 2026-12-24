import assert from 'node:assert/strict'
import { test } from 'node:test'
import { load } from './load.mjs'
import { busyTask } from './office-work.mjs'
const path = 'frontend/modules/office/application/showroom/'
const { loadStudio } = await load(path + 'geometry.ts')
const { StudioMotion } = await load(path + 'motion.ts')
const { seats, stops, pathTo } = await load(path + 'routes.ts')
const { makeCompany } = await load('shared/domain/office/model.ts')
const { roles } = await load('shared/domain/collaboration/project.ts')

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
  const person = c.staff[2],
    a = motion.actors.get(person.id)
  let time = 0
  function frame(n = 1, still = false) {
    for (let i = 0; i < n; i++) motion.step(c, (time += 1 / 30), 1 / 30, still)
  }
  return { c, studio, motion, person, a, phases, activity, frame }
}

test('M9 the Blender room decodes offline and releases all shared meshes', (t) => {
  const { studio } = office(t)
  const room = studio.part('room')
  const { position, normal, color } = room.geometry.attributes
  assert.ok(position.count > 10000)
  assert.equal(position.count, normal.count)
  assert.equal(color.count, normal.count)
  assert.ok(position.array.every(Number.isFinite))
  for (let i = 0; i < 6; i++) {
    assert.ok(studio.part('head' + i).geometry.index.count > 100)
    assert.ok(studio.part('chair' + i).geometry.index.count > 100)
  }
  let disposed = false
  room.geometry.addEventListener('dispose', () => {
    disposed = true
  })
  t.after(() => assert.equal(disposed, true))
})

test('M9 rehearsal stands before walking, sits before typing and leaves orders intact', (t) => {
  const { c, a, motion, phases, activity, frame } = office(t)
  const before = JSON.stringify(c)
  assert.equal(motion.rehearse(c), undefined)
  frame(8)
  assert.ok(a.posture > 0 && a.posture < 1)
  assert.equal(a.root.position.x, seats[0].x)
  frame(33)
  assert.ok(a.standing && a.root.position.x < seats[0].x)
  let pressed = false
  for (let i = 0; i < 300; i++) {
    frame()
    if (a.keying > 0) {
      assert.ok(a.seated)
      assert.equal(a.root.position.x, seats[0].x)
      pressed = true
    }
  }
  assert.ok(pressed && a.seated && !a.keying)
  assert.ok(phases.includes('坐下') && phases.includes('走路') && phases.includes('打字'))
  assert.equal(phases.at(-1), '')
  assert.ok(!activity.includes('工作中'))
  assert.equal(JSON.stringify(c), before)
})

test('M9 real work interrupts the preview and pause, review, old tasks and reduced motion suppress typing', (t) => {
  const { c, a, person, motion, frame, phases } = office(t)
  motion.rehearse(c)
  frame(48)
  const task = busyTask(person.id)
  c.tasks.push(task)
  frame()
  assert.equal(phases.at(-1), '')
  assert.equal(a.keying, 0)
  frame(90)
  assert.ok(a.seated && a.keying > 0.99)
  assert.ok(motion.rehearse(c))
  task.state = 'paused'
  frame()
  assert.equal(a.keying, 0)
  task.state = 'review'
  frame()
  assert.equal(a.keying, 0)
  task.state = 'doing'
  frame(2, true)
  assert.equal(a.keying, 0)
  delete task.work
  frame(2)
  assert.equal(a.keying, 0)
})

test('M9 all visits use the showroom aisles and interruptions return along the same open edge', () => {
  for (const seat of seats)
    for (const stop of Object.values(stops).flat()) {
      const route = pathTo(seat, stop)
      assert.equal(route.at(-1), stop)
      assert.deepEqual(pathTo(stop, seat), [seat, ...route.slice(0, -1)].reverse())
      let previous = seat
      for (const node of route) {
        const mid = { x: (previous.x + node.x) / 2, z: (previous.z + node.z) / 2 }
        assert.equal(pathTo(mid, seat, node)[0], previous)
        assert.ok(!(mid.x > 3.62 && mid.x < 7.93 && mid.z < -2.62 && mid.z > -4.35))
        assert.ok(!(mid.x > 1.93 && mid.x < 4.74 && mid.z < -7.38 && mid.z > -9.06))
        previous = node
      }
    }
})

test('M9 a live four person meeting redirects an outing and releases the seats afterwards', (t) => {
  const { c, motion, frame } = office(t)
  assert.ok(motion.visit(c, 'chat').names)
  frame(34)
  const members = Object.fromEntries(roles.map((role, i) => [role, c.staff[i]]))
  c.projects = [{ stage: 'meeting', members }]
  motion.sync(c)
  frame(620)
  const people = [...motion.actors.values()]
  assert.deepEqual(people.map((a) => a.seat).sort(), [1, 2, 4, 6])
  assert.ok(people.every((a) => a.seated && !a.trip && !a.keying && a.activity === '开会中'))
  c.projects = []
  motion.sync(c)
  frame(640)
  assert.deepEqual(people.map((a) => a.seat).sort(), [0, 1, 2, 3])
  assert.ok(people.every((a) => a.seated && !a.target))
})

test('M9 the six-seat room keeps an individual seat for each employee during meetings', (t) => {
  const { c, motion, frame } = office(t)
  for (const look of [4, 5]) {
    const seat = 'desk' + look
    c.items.push({ ...c.items.find((i) => i.kind === 'desk'), id: seat })
    c.staff.push({ ...c.staff[0], id: 'staff' + look, seat, look })
  }
  motion.sync(c)
  frame()
  const people = [...motion.actors.values()]
  assert.deepEqual(people.map((a) => a.seat).sort(), [0, 1, 2, 3, 4, 5])
  const members = Object.fromEntries(roles.map((role, i) => [role, c.staff[i + 2]]))
  c.projects = [{ stage: 'meeting', members }]
  motion.sync(c)
  frame(640)
  assert.equal(new Set(people.map((a) => a.seat)).size, 6)
  assert.deepEqual(
    people
      .slice(2)
      .map((a) => a.seat)
      .sort(),
    [1, 2, 4, 6],
  )
  assert.ok(people.every((a) => a.seated))
})

test('M9 a browser without WebGL 2 retains the current company and usable floor controls', async (t) => {
  const { run } = await import('./browser-fixture.mjs')
  const { d, click, company, all, render } = await run(t)
  const before = company()
  await click('小满样板间')
  render(460)
  assert.match(d.body.textContent, /此设备暂不支持 WebGL 2/)
  assert.equal(all('.showroom').length, 0)
  assert.equal(all('.pin').length, before.staff.length)
  assert.deepEqual(company(), before)
  await click('楼层导览')
  await click('工位区')
  assert.match(d.querySelector('.floor-switch').textContent, /工位区/)
})
