import { test } from 'node:test'
import assert from 'node:assert/strict'
import { OrthographicCamera, Vector3 } from 'three'
import { load } from './load.mjs'

const floor = await load('shared/domain/office/floor.ts')
const layout = await load('shared/domain/office/layout.ts')
const { makeCompany, backup, restore } = await load('shared/domain/office/model.ts')
const { roles } = await load('shared/domain/collaboration/project.ts')
const app = 'frontend/modules/office/application/'
const { loadStudio } = await load(app + 'showroom/geometry.ts')
const { interior } = await load(app + 'showroom/world.ts')
const { StudioMotion } = await load(app + 'showroom/motion.ts')
const { meetingChair } = await load(app + 'showroom/routes.ts')
const { companion } = await load(app + 'life.ts')

function company(...sides) {
  const c = makeCompany('四向扩建测试', true)
  for (const side of sides) c.layout = floor.resizeFloor(c.layout ?? layout.emptyLayout, side, 1)
  return c
}
function move(c, f, x, z, rotation = 0) {
  const n = layout.updatePart(c, { ...floor.amenity(f, c.layout), x, z, rotation })
  assert.equal(layout.designError(n, c), '')
  Object.assign(c, n)
}
function setup(t, c) {
  const studio = loadStudio()
  t.after(() => studio.dispose())
  const scene = interior(studio)
  scene.arrange(c.layout)
  const motion = new StudioMotion(
    studio,
    () => {},
    () => {},
  )
  motion.sync(c)
  let now = 0
  return {
    studio,
    scene,
    motion,
    frames(n = 1) {
      for (let j = 0; j < n; j++) motion.step(c, (now += 1 / 30), 1 / 30, false)
    },
  }
}
function near(a, b, e = 0.001) {
  assert.ok(Math.hypot(a.x - b.x, a.z - b.z) < e, JSON.stringify([a, b]))
}

test('M9 总经理办公室和东翼常驻，扩建与搬迁后主办公区仍能看到完整房间', async (t) => {
  const studio = loadStudio()
  t.after(() => studio.dispose())
  const scene = interior(studio)
  const { positionCamera } = await load(app + 'office.ts')
  const camera = new OrthographicCamera(-9, 9, 8, -8, 0.1, 110)
  const moved = company('east', 'east')
  move(moved, 'ceo', 13, 0, 1)
  for (const c of [company(), company('east', 'south'), moved, company('south')]) {
    scene.arrange(c.layout)
    assert.ok(scene.wing.visible && scene.units.get('ceo').visible)
    const b = floor.bounds(c.layout)
    assert.equal(scene.wing.position.x, b.right - 7)
    const room = floor.footprintOf(floor.amenity('ceo', c.layout))
    near(scene.units.get('ceo').position, room)
    for (const [width, height] of [[1440, 830], [390, 844]]) {
      positionCamera(camera, width, height, 0.38, 1, 0, 0, 'all', c.layout, '@main', undefined, 0.505)
      const center = new Vector3(b.x, 0, b.z).project(camera)
      if (c === moved) assert.ok(Math.abs(center.x) < 0.001)
      else assert.ok(center.x < 0)
      for (const x of [room.x - room.w / 2, room.x + room.w / 2]) {
        for (const z of [room.z - room.d / 2, room.z + room.d / 2]) {
          const corner = new Vector3(x, 0, z).project(camera)
          assert.ok(Math.abs(corner.x) < 1 && Math.abs(corner.y) < 1)
        }
      }
    }
  }
})

test('M10 each side independently adds two strips, preserving seat locations and usable corners', () => {
  const start = company(),
    legacy = structuredClone(layout.emptyLayout)
  legacy.expanded = true
  assert.deepEqual(floor.resizeFloor(layout.emptyLayout, 'south', 1), legacy)
  for (const dir of floor.directions) {
    const c = company(dir, dir)
    assert.equal(floor.count(dir, c.layout), 2)
    assert.equal(floor.resizeFloor(c.layout, dir, 1), c.layout)
    assert.deepEqual(c.items, start.items)
    const spot = floor.stripView(dir, c.layout)
    const desk = layout.freshItem(c.items, 'desk', { x: spot.x, z: spot.z })
    const next = layout.updatePart(c, desk)
    assert.equal(layout.designError(next, c), '')
    assert.ok(
      layout.route(next.items, layout.seatPoint(desk), floor.entrance(c.layout), false, c.layout)
        .length,
    )
  }
  const c = company(...floor.directions, ...floor.directions)
  const b = floor.bounds(c.layout)
  assert.deepEqual([b.width, b.depth], [38, 35])
  for (const x of [b.left + 2, b.right - 2])
    for (const z of [b.top + 2, b.bottom - 2]) {
      c.items.push(layout.freshItem(c.items, 'desk', { x, z }))
    }
  assert.equal(layout.designError(c, c), '')
  assert.deepEqual(restore(backup(c), []).items, c.items)
})

test('M10 moving fixtures frees their former footprint, blocks collisions and refuses occupied shrink', () => {
  const c = company('north')
  const before = backup(c)
  const table = layout.freshItem(c.items, 'plant', { x: -4, z: -3.75 })
  assert.ok(!layout.allowed(c.items, table, c.layout))
  move(c, 'meeting', -4.25, -9.75)
  move(c, 'tea', 1.5, -10.75)
  assert.ok(layout.allowed(c.items, table, c.layout))
  assert.match(
    layout.designError({ ...c, layout: floor.resizeFloor(c.layout, 'north', -1) }, c),
    /边界/,
  )
  const overlap = layout.updatePart(c, { ...floor.amenity('tea', c.layout), x: 0.5, z: -9.5 })
  assert.match(layout.designError(overlap, c), /重叠/)
  const door = layout.freshItem(c.items, 'stool', floor.entrance(c.layout))
  door.x += 0.5
  assert.match(layout.designError(layout.updatePart(c, door), c), /门口/)
  const spot = layout.freshItem(c.items, 'stool', floor.spots('chat', c.layout)[1])
  assert.match(layout.designError(layout.updatePart(c, spot), c), /茶水间/)
  const copy = restore(backup(c), [])
  assert.deepEqual(copy.layout, c.layout)
  for (const f of ['tea', 'meeting'])
    Object.assign(c, layout.updatePart(c, floor.home(f, c.layout)))
  assert.equal(backup(c), before)
})
test('M10 all eleven fixtures accept independent moves, rotations, restore and return to their defaults', () => {
  for (const f of floor.fixtureKeys) {
    const c = company('east', 'east')
    move(c, f, 13, 0, 1)
    const copy = restore(backup(c), [])
    const a = floor.amenity(f, copy.layout)
    assert.deepEqual([a.x, a.z, a.rotation], [13, 0, 1])
    const r = floor.footprintOf(a)
    assert.equal(r.w, floor.fixtures[f].d)
    const reset = layout.updatePart(copy, floor.home(f, copy.layout))
    assert.equal(layout.designError(reset, copy), '')
    assert.equal(reset.layout.placements, undefined)
  }
})
test('M10 rejects malformed extents, unknown facilities and imported impossible orientations', () => {
  const c = company('north')
  for (const change of [
    { strips: { north: 3 } },
    { strips: { west: -1 } },
    { strips: { east: 0.5 } },
    { strips: { south: 1 } },
    { strips: { left: 1 } },
    { placements: { unknown: { x: 2, z: 3 } } },
    { placements: { tea: null } },
    { placements: { tea: { x: 0, z: -10, rotation: 4 } } },
    { placements: { meeting: { x: 27, z: 0 } } },
    { placements: { meeting: { x: 1, z: 1 } } },
    { placements: { tea: { x: '1', z: -9 } } },
  ])
    assert.throws(() => restore(backup({ ...c, layout: { ...c.layout, ...change } }), []))
})

test('M9 rotated meeting chairs coincide with the models, meeting route and camera after relocation', (t) => {
  const c = company('east', 'north')
  const { motion, scene, frames } = setup(t, c)
  for (let rot = 0; rot < 4; rot++) {
    move(c, 'meeting', 9, -6.75, rot)
    scene.arrange(c.layout)
    scene.root.updateMatrixWorld(true)
    motion.sync(c)
    const members = Object.fromEntries(roles.map((role, i) => [role, c.staff[i]]))
    c.projects = [{ stage: 'meeting', members }]
    frames()
    for (const a of motion.actors.values())
      assert.ok(
        a.path.some(
          (p) =>
            Math.hypot(p.x - floor.entrance(c.layout).x, p.z - floor.entrance(c.layout).z) < 0.001,
        ),
      )
    frames(550)
    near(floor.roomView('meeting', c.layout), floor.amenity('meeting', c.layout), 0.2)
    for (const [n, a] of [...motion.actors.values()].entries()) {
      const chair = scene.units.get('meeting').getObjectByName('chair' + (n + 1))
      const p = chair.getWorldPosition(chair.position.clone())
      near(p, meetingChair(n, c.layout))
      near(a.root.position, p)
      assert.ok(a.figure.seated && !a.figure.keying)
      assert.ok(
        Math.abs(Math.sin((a.root.rotation.y - meetingChair(n, c.layout).face) / 2)) < 0.001,
      )
    }
    c.projects = []
    frames(660)
    for (const a of motion.actors.values())
      near(a.root.position, layout.seatPoint(c.items.find((d) => d.id === a.seat)))
  }
})
test('M9 coffee and two-person breaks follow a rotated pantry and pets return to moved mats', (t) => {
  const c = company('west', 'north')
  move(c, 'tea', -11, -4, 3)
  move(c, 'dog', 1, -8, 2)
  const { motion, scene, frames, studio } = setup(t, c)
  assert.ok(motion.visit(c, 'chat').names)
  frames(320)
  const targets = floor.spots('chat', c.layout)
  const [a, b] = [...motion.actors.values()]
  assert.ok(a.trip?.until && a.trip === b.trip)
  near(a.root.position, targets[0], 0.32)
  near(b.root.position, targets[1], 0.32)
  near(floor.roomView('tea', c.layout), targets[0], 2)
  const root = studio.part('dog')
  const pet = companion(1, root)
  pet.reset(0, c.layout)
  near(root.position, floor.amenity('dog', c.layout))
  assert.equal(scene.wing.position.x, 0)
  assert.equal(layout.designError(c, c), '')
})

test('M10 offset pivots move exactly six metres without shifting the other axis', () => {
  const start = company('north')
  for (const f of ['meeting', 'tea']) {
    const a = floor.amenity(f, start.layout)
    const next = layout.translated(a, 0.01, -5.98)
    assert.equal(a.x, next.x)
    assert.equal(a.z - next.z, 6)
    Object.assign(start, layout.updatePart(start, next))
    assert.equal(layout.designError(start, start), '')
  }
})

test('M10 software layout supports directional expansion, fixture keys, undo and redo across views', async (t) => {
  const { run, wait } = await import('./browser-fixture.mjs')
  const { click, company, d, w, render } = await run(t)
  const before = company()
  await click('布置', 'nav button')
  await click('扩建北区')
  await click('扩建西区')
  const field = d.querySelector('[aria-label="选择家具"]')
  field.value = '@meeting'
  field.dispatchEvent(new w.Event('change', { bubbles: true }))
  await wait()
  w.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'ArrowLeft' }))
  await wait()
  near(floor.amenity('meeting', company().layout), { x: -4.35, z: -3.75 })
  await click('平面建造')
  await click('撤销')
  near(floor.amenity('meeting', company().layout), floor.home('meeting'))
  await click('重做')
  await click('3D 预览')
  render(600)
  near(floor.amenity('meeting', company().layout), { x: -4.35, z: -3.75 })
  await click('恢复原位')
  assert.equal(company().layout.placements, undefined)
  assert.deepEqual(company().items, before.items)
  assert.deepEqual(company().staff, before.staff)
  await click('收回北区')
  await click('收回西区')
  assert.deepEqual(company().layout, layout.emptyLayout)
})
