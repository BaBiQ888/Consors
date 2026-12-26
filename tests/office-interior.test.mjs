import assert from 'node:assert/strict'
import { test } from 'node:test'
import { load } from './load.mjs'
import { busyTask } from './office-work.mjs'

const office = 'shared/domain/office/',
  app = 'frontend/modules/office/application/showroom/'
const { makeCompany, backup, restore } = await load(office + 'model.ts')
const { designError, emptyLayout, seatPoint } = await load(office + 'layout.ts')
const { furnish, fittings, suites, conversation, sixSeats, size } = await load(
  office + 'fittings.ts',
)
const { spots, resizeFloor, place, amenity, entrance, localToWorld, relative } = await load(
  office + 'floor.ts',
)
const { seating } = await load(office + 'seating.ts')
const { loadStudio } = await load(app + 'geometry.ts')
const { interior } = await load(app + 'world.ts')
const { StudioMotion } = await load(app + 'motion.ts')
const { managerStation, onManagerDesk } = await load('frontend/modules/office/application/manager.ts')
const { toDesk, meetingChair } = await load(app + 'routes.ts')
const { roles } = await load('shared/domain/collaboration/project.ts')
const company = () => makeCompany('室内布局验证', true)
const near = (a, b) => assert.ok(Math.hypot(a.x - b.x, a.z - b.z) < 0.002, JSON.stringify([a, b]))
function move(c, f, x, z, rotation) {
  c.layout = place(c.layout, { ...amenity(f, c.layout), x, z, rotation })
  assert.equal(designError(c, c), '')
}
function scene(t, c) {
  const studio = loadStudio()
  t.after(() => studio.dispose())
  const world = interior(studio),
    phases = []
  const motion = new StudioMotion(
    studio,
    () => {},
    (text) => phases.push(text),
  )
  let seconds = 0
  function sync() {
    world.arrange(c.layout)
    world.root.updateMatrixWorld(true)
    motion.sync(c)
  }
  sync()
  return {
    motion,
    world,
    phases,
    sync,
    actors: [...motion.actors.values()],
    frame(n = 1) {
      for (let i = 0; i < n; i++) motion.step(c, (seconds += 1 / 30), 1 / 30, false)
    },
  }
}
function tea() {
  return fittings('tea').map((q) =>
    q.kind === 'coffee' ? { ...q, x: 2.31 } : q.kind === 'fridge' ? { ...q, x: -0.56 } : q,
  )
}
test('M9 总经理使用独立转椅，跟随房间和家具旋转，无椅时避开家具与汇报点', () => {
  const room = resizeFloor(emptyLayout, 'east', 1)
  const desk = { id: 'a', kind: 'executive', x: 0, z: 0, rotation: 1 }
  const chair = { id: 'b', kind: 'swivel', x: 1.05, z: 0, rotation: 1 }
  const other = { ...chair, id: 'c', x: -2, z: -1 }
  for (const rotation of [0, 1, 2, 3]) {
    const layout = place(room, { ...amenity('ceo', room), rotation })
    const seated = furnish(layout, 'ceo', [desk, other, chair])
    const position = managerStation(seated)
    assert.equal(position.seated, true)
    near(position, localToWorld('ceo', chair, seated))
    assert.equal(position.yaw, -(rotation + 1) * Math.PI / 2)
    assert.ok(onManagerDesk(localToWorld('ceo', desk, seated), seated))
    assert.ok(!onManagerDesk(position, seated))
    const standing = furnish(layout, 'ceo', [desk])
    const spot = managerStation(standing)
    assert.equal(spot.seated, false)
    assert.ok(!onManagerDesk(spot, standing))
    const [visitor] = spots('brief', standing)
    assert.ok(Math.hypot(spot.x - visitor.x, spot.z - visitor.z) >= 1.1)
  }
})
test('M10 all editable suites round trip, legacy defaults and independent resets preserve the floor', () => {
  const c = company(),
    original = backup(c)
  assert.equal(restore(original, []).layout?.interiors, undefined)
  c.layout = resizeFloor(emptyLayout, 'north', 1)
  for (const f of suites) {
    const next = fittings(f).map((q) => ({ ...q, id: 'test' + q.id }))
    c.layout = furnish(c.layout, f, next)
    assert.equal(designError(c, c), '', f)
  }
  assert.deepEqual(restore(backup(c), []).layout, c.layout)
  for (const f of suites) c.layout = furnish(c.layout, f, fittings(f))
  assert.deepEqual(c.layout, resizeFloor(emptyLayout, 'north', 1))
})
test('M10 malformed pieces, overlaps, unreachable seats, blocked door and appliance facing a wall are rejected', () => {
  const c = company(),
    chair = conversation[1]
  const file = (interiors) => ({ ...c, layout: { ...emptyLayout, interiors } })
  for (const interiors of [
    null,
    [],
    { garden: [] },
    { tea: [chair] },
    { meeting: null },
    { meeting: [null] },
    { meeting: [chair, chair] },
    { meeting: [{ ...chair, rotation: 1.2 }] },
    { meeting: [{ ...chair, x: '1' }] },
    { meeting: [{ ...chair, kind: 'unknown' }] },
    { meeting: [{ ...chair, x: 8 }] },
    { meeting: [{ ...chair, id: '?' }] },
    { meeting: [chair, { ...chair, id: 'other' }] },
    { meeting: [{ ...chair, x: 2.28, z: 0 }] },
    { tea: tea().map((q) => (q.kind === 'coffee' ? { ...q, rotation: 2 } : q)) },
    { meeting: [chair, { id: 'wall', kind: 'conference', rotation: 1, x: 0, z: 0 }] },
  ])
    assert.throws(() => restore(backup(file(interiors)), []), JSON.stringify(interiors))
  assert.match(
    designError(
      file({ meeting: [chair, { id: 'wall', kind: 'conference', rotation: 1, x: 0, z: 0 }] }),
      c,
    ),
    /无法从门口/,
  )
  assert.equal(designError(file({ meeting: sixSeats }), c), '')
})
test('M10 indoor edit history, cancellation, multi-room apply, undo and redo use the actual app', async (t) => {
  const { run } = await import('./browser-fixture.mjs')
  const { click, fill, company, render, btn } = await run(t)
  const before = company()
  await click('布置', 'nav button')
  await click('布置内部家具')
  await click('换成围坐布局')
  await click('取消', '.interior-editor button')
  assert.deepEqual(company(), before)
  await click('布置内部家具')
  await click('换成围坐布局')
  await click('内部家具向右')
  await click('旋转 90°', '.interior-editor button')
  await click('撤销内部调整')
  await click('重做内部调整')
  await click('撤销内部调整')
  await fill('[aria-label="选择内部家具"]', 'p2')
  await click('删除', '.interior-editor button')
  await click('添加会议椅')
  await click('撤销内部调整')
  await fill('[aria-label="选择设施内部"]', 'tea')
  await click('对调咖啡机和冰箱')
  assert.equal(btn('应用布置').disabled, false)
  await click('应用布置')
  const saved = company()
  assert.equal(saved.layout.interiors.meeting.length, 8)
  assert.equal(saved.layout.interiors.meeting[0].x, -0.4)
  assert.equal(saved.layout.interiors.tea[0].x, 2.314)
  assert.deepEqual(saved.staff, before.staff)
  render(100)
  await click('撤销')
  assert.deepEqual(company().layout, before.layout)
  await click('重做')
  assert.deepEqual(company().layout, saved.layout)
})
test('M9 actual project members enter via the door, walk around the rotated table and sit on the rendered chairs in all orientations', (t) => {
  const c = company()
  c.layout = furnish(
    resizeFloor(resizeFloor(emptyLayout, 'north', 1), 'east', 1),
    'meeting',
    conversation,
  )
  const { motion, world, actors, sync, frame } = scene(t, c)
  for (let turn = 0; turn < 4; turn++) {
    move(c, 'meeting', 9, -6.75, turn)
    c.projects = [
      { stage: 'meeting', members: Object.fromEntries(roles.map((r, i) => [r, c.staff[i]])) },
    ]
    sync()
    frame()
    const table = size(conversation[0])
    for (const a of actors) {
      assert.ok(
        a.path.some(
          (p) => Math.hypot(p.x - entrance(c.layout).x, p.z - entrance(c.layout).z) < 0.001,
        ),
      )
      for (const p of a.path) {
        const r = relative('meeting', p, c.layout)
        assert.ok(Math.abs(r.x - table.x) > table.w / 2 || Math.abs(r.z - table.z) > table.d / 2)
      }
    }
    frame(540)
    for (const [i, a] of actors.entries()) {
      const root = world.units.get('meeting').getObjectByName('chair' + (i + 1))
      near(a.root.position, root.getWorldPosition(root.position.clone()))
      assert.ok(a.figure.seated && !a.figure.keying)
      assert.ok(
        Math.abs(Math.sin((a.root.rotation.y - meetingChair(i, c.layout).face) / 2)) < 0.005,
      )
      assert.equal(a.activity, '开会中')
    }
    c.projects = []
    motion.sync(c)
    frame(740)
    for (const a of actors) near(a.root.position, seatPoint(c.items.find((d) => d.id === a.seat)))
  }
})
test('M9 interruptions reverse the local route, missing chairs create separate standing places and real work cancels a preview', (t) => {
  const c = company()
  c.layout = furnish(
    emptyLayout,
    'meeting',
    conversation.filter((q) => q.id !== 'p2'),
  )
  const { motion, actors, frame, phases } = scene(t, c),
    before = backup(c)
  const graph = seating(c.layout)
  assert.equal(graph.count, 3)
  for (const p of graph.seats[0].path.filter((_, i) => i % 6 === 0)) {
    const path = toDesk(c, localToWorld('meeting', p, c.layout), c.items[0])
    assert.ok(
      path.some((q) => Math.hypot(q.x - entrance(c.layout).x, q.z - entrance(c.layout).z) < 0.001),
    )
  }
  motion.previewMeeting(c)
  frame(221)
  assert.ok(actors.slice(0, 3).every((a) => a.figure.seated))
  assert.ok(actors[3].figure.standing)
  assert.equal(new Set(actors.map((a) => a.root.position.toArray().join())).size, 4)
  assert.equal(backup(c), before)
  c.tasks.push(busyTask(c.staff[1].id))
  frame()
  assert.equal(phases.at(-1), '')
  frame(440)
  for (const a of actors) near(a.root.position, seatPoint(c.items.find((d) => d.id === a.seat)))
})
test('M9 coffee and breaks follow the actual new counter in a rotated pantry, removal disables the activity', (t) => {
  const c = company()
  c.layout = furnish(resizeFloor(emptyLayout, 'west', 1), 'tea', tea())
  move(c, 'tea', -10, 0, 1)
  const { world, motion, actors, sync, frame } = scene(t, c)
  for (const name of ['coffee', 'sink', 'prep', 'pendant', 'rack', 'fridge']) {
    const m = world.units.get('tea').getObjectByName(name)
    assert.ok(m.geometry.attributes.position.count > 20)
    near(
      m.getWorldPosition(m.position.clone()),
      localToWorld(
        'tea',
        tea().find((q) => q.kind === name),
        c.layout,
      ),
    )
  }
  assert.ok(motion.visit(c, 'coffee').names)
  frame(420)
  near(actors[0].root.position, spots('coffee', c.layout)[0])
  assert.ok(motion.visit(c, 'chat').names)
  for (let tick = 0; tick < 720 && !actors[0].trip?.until; tick++) frame()
  assert.ok(actors[0].trip?.until)
  for (const [i, p] of spots('chat', c.layout).entries())
    near(motion.actors.get(actors[0].trip.ids[i]).root.position, p)
  c.layout = furnish(
    c.layout,
    'tea',
    tea().filter((q) => q.kind !== 'coffee'),
  )
  sync()
  assert.match(motion.visit(c, 'coffee').error, /咖啡机/)
  assert.equal(world.units.get('tea').getObjectByName('coffee'), undefined)
  assert.ok(motion.visit(c, 'chat').names)
})
test('M16 new agenda gathers actual members only, opening old minutes never starts a meeting or reserves staff', async (t) => {
  const { convene } = await load('shared/domain/collaboration/meetings.ts')
  const { sampleText } = await load('shared/domain/platform/work.ts')
  const c = company()
  c.layout = furnish(emptyLayout, 'meeting', sixSeats)
  const { actors, sync, frame } = scene(t, c)
  convene(c, {
    title: '测试',
    sourceName: '模拟材料',
    source: sampleText,
    topics: ['进度'],
    members: [c.staff[3].id, c.staff[1].id],
    limit: 0,
    rounds: 1,
  })
  const before = backup(c)
  sync()
  frame(250)
  assert.deepEqual(
    actors.map((a) => a.meetingSeat),
    [-1, 1, -1, 0],
  )
  const second = scene(t, c)
  second.frame()
  assert.ok(second.actors.every((a) => a.meetingSeat === -1))
  frame(700)
  assert.ok(actors.every((a) => a.meetingSeat === -1))
  assert.equal(backup(c), before)
})
test('M9 reading uses the shifted sofa seat and leaves via the approach when a meeting interrupts', async (t) => {
  const { sofaVisit } = await load(office + 'layout.ts')
  const c = company()
  c.layout = furnish(
    emptyLayout,
    'lounge',
    fittings('lounge').map((q) => (q.kind === 'sofa' ? { ...q, x: -0.06 } : q)),
  )
  assert.equal(designError(c, c), '')
  const sofa = sofaVisit(c.items, c.layout)
  assert.ok(sofa)
  const { motion, actors, frame } = scene(t, c)
  assert.ok(motion.visit(c, 'read').names)
  frame(180)
  assert.ok(actors[0].figure.seated)
  near(actors[0].root.position, sofa.steps.at(-1))
  c.projects = [
    { stage: 'meeting', members: Object.fromEntries(roles.map((r, i) => [r, c.staff[i]])) },
  ]
  frame()
  near(actors[0].path[0], sofa.steps[0])
  frame(330)
  near(actors[0].root.position, meetingChair(0, c.layout))
})
