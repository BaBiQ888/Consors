import { test } from 'node:test'
import assert from 'node:assert/strict'
import { load } from './load.mjs'
const [m, l, { visits }] = await Promise.all(
  ['shared/domain/office/model.ts', 'shared/domain/office/layout.ts', 'shared/domain/office/rooms.ts'].map((file) => load(file)),
)
function expanded() {
  const c = m.makeCompany('测试部门', true)
  Object.assign(c, l.sampleLayout(c))
  return c
}
const wall = { id: 'w1', x: -6.5, z: 6, axis: 'x', length: 13, door: false, style: 'oak' }
const close = (a, b) => Math.hypot(a.x - b.x, a.z - b.z) < 0.001

test('M10 optional expansion leaves existing records, furniture and department membership alone', () => {
  const c = m.makeCompany('老存档', true)
  const before = structuredClone(c)
  assert.equal(m.restore(m.backup(c), []).layout, undefined)
  const design = l.sampleLayout(c)
  assert.deepEqual(c, before)
  assert.equal(l.designError(design, c), '')
  assert.deepEqual(design.items.slice(0, 4), before.items)
  assert.equal(design.items.length, 12)
  const copy = m.restore(m.backup({ ...c, ...design }), [])
  assert.deepEqual(copy.layout, design.layout)
  assert.deepEqual(copy.items, design.items)
  assert.deepEqual(copy.staff, c.staff)
  assert.equal(l.areaAt(copy.layout, copy.items[4]).dept, '内容部')
  assert.equal(l.areaAt(copy.layout, copy.items[8]).dept, '设计部')
  assert.match(
    l.layoutError({ ...design, layout: { expanded: false, areas: [], walls: [] } }, c.depts),
    /移走/,
  )
})
test('M10 both new desks reach the conference table and every activity through their own door', () => {
  const c = expanded()
  for (const i of [4, 8]) {
    const a = c.items[i],
      start = l.seatPoint(a),
      door = l.areaWalls(l.areaAt(c.layout, a))[0]
    for (const spot of [l.doorway, ...Object.values(visits).flatMap((v) => v.spots)]) {
      const path = l.route(c.items, start, spot, false, c.layout)
      assert.ok(path.length > 1 && close(path.at(-1), spot))
      assert.ok(
        path.some(
          (p) => Math.abs(p.z - door.z) < 0.1 && Math.abs(p.x - door.x - door.length / 2) < 0.75,
        ),
      )
      for (const p of path)
        for (const w of l.allWalls(c.layout).flatMap(l.segments))
          assert.ok(Math.abs(p.x - w.x) >= w.w / 2 + 0.16 || Math.abs(p.z - w.z) >= w.d / 2 + 0.16)
    }
  }
})
test('M10 solid walls block people and pets, openings restore reachability, closing the last exit fails', () => {
  const c = m.makeCompany('边界', true)
  const layout = (c.layout = { expanded: true, walls: [wall], areas: [] })
  const end = { x: 0, z: 8 }
  for (const pet of [false, true])
    assert.equal(l.route(c.items, { x: 0, z: 1.2 }, end, pet, layout).length, 0)
  c.items.push({ id: 'D5', kind: 'desk', x: 0, z: 9 })
  assert.match(l.layoutError(c, c.depts), /D5.*通道/)
  layout.walls = [{ ...wall, door: true }]
  assert.equal(l.layoutError(c, c.depts), '')
  for (const pet of [false, true]) {
    const path = l.route(c.items, { x: 0, z: 1.2 }, l.seatPoint(c.items[4]), pet, layout)
    assert.ok(path.some((p) => Math.abs(p.x) < 0.7 && Math.abs(p.z - 6) < 0.1))
  }
  const collision = l.freshItem(c.items, 'lamp', { x: 0, z: 6 })
  assert.match(l.designError(l.updatePart(c, collision), c), /门口|通道/)
})
test('M10 door on a rotated partition, T joints and overlapping segments use one geometry', () => {
  const p = { expanded: true, areas: [], walls: [wall] }
  const c = { items: [], layout: p }
  const second = { ...wall, id: 'w2', axis: 'z', length: 4, x: 1 }
  p.walls.push(second)
  assert.equal(l.layoutError(c, []), '')
  p.walls[1] = { ...second, x: 1, z: 5.75 }
  assert.match(l.layoutError(c, []), /交叉/)
  p.walls[1] = { ...wall, id: 'w2', x: 0, length: 2 }
  assert.match(l.layoutError(c, []), /重叠/)
  const drawn = l.drawPart(wall, { x: 2, z: 10 }, { x: 2.25, z: 6 })
  assert.deepEqual(drawn, { ...wall, x: 2, z: 6, axis: 'z', length: 4 })
  const parts = l.segments({ ...drawn, door: true })
  assert.equal(parts.length, 2)
  assert.equal(parts[1].z - parts[0].z - parts[0].d, 1.5)
})
test('M10 rotation changes furniture clearance, chair and mailbox position, and survives restore', () => {
  const c = m.makeCompany('测试', true)
  assert.equal(l.allowed(c.items, { ...c.items[0], rotation: 1 }), false)
  const desk = c.items[1]
  const turned = { ...desk, rotation: 1 }
  assert.equal(l.footprint(turned).w, 2.2)
  assert.ok(close(l.seatPoint(turned), { x: desk.x + 0.61, z: desk.z }))
  assert.ok(close(l.offset(turned, 1.23, 0.23), { x: desk.x - 0.23, z: desk.z + 1.23 }))
  assert.equal(l.allowed(c.items, turned), true)
  c.items[1] = turned
  assert.equal(m.restore(m.backup(c), []).items[1].rotation, 1)
  assert.match(l.designError(l.updatePart(c, desk, true), c), /更换工位/)
})
test('M10 new seats prefer assigned floors, and deleting the room keeps the desks', () => {
  const c = expanded()
  const area = c.layout.areas[1]
  c.items = c.items.slice(0, 8)
  const desk = l.newItem(c.items, 'desk', c.layout, area.dept)
  assert.equal(l.areaAt(c.layout, desk).id, area.id)
  c.items.push(desk)
  const next = l.updatePart(c, area, true)
  assert.equal(next.layout.areas.length, 1)
  assert.equal(next.items.at(-1).id, desk.id)
  assert.equal(l.designError(next, c), '')
})
test('M10 import rejects unknown styles, orphaned departments, bad doors, blocked aisles and duplicate IDs', () => {
  for (const tamper of [
    (c) => (c.layout.areas[0].tone = '__proto__'),
    (c) => (c.layout.areas[0].style = 'toString'),
    (c) => (c.layout.areas[0].door = 'surprise'),
    (c) => (c.layout.areas[0].dept = '不存在的部门'),
    (c) => (c.layout.areas[0].id = c.items[0].id),
    (c) => (c.layout.areas[0].x += 0.01),
    (c) => (c.layout.areas[1].x = -2),
    (c) => (c.layout.areas[0].w = -4),
    (c) => c.layout.walls.push({ ...wall, length: 1, door: true }),
    (c) => c.layout.walls.push({ ...wall, z: 5.5 }),
    (c) => (c.items[0].rotation = -1),
    (c) => (c.layout.expanded = false),
    (c) => (c.layout.areas = [null]),
    (c) => (c.layout.walls = [null]),
  ]) {
    const c = expanded()
    tamper(c)
    assert.throws(() => m.restore(m.backup(c), []), /存档格式/, String(tamper))
  }
})

test('A26 furniture cannot cover the meeting entrance before expansion, while old saves remain repairable', () => {
  for (const plan of [undefined, structuredClone(l.emptyLayout)]) {
    const c = m.makeCompany('原始楼层', true)
    c.layout = plan
    const before = m.backup(c)
    const stool = l.freshItem(c.items, 'stool', { x: -0.75, z: -3.25 })
    assert.ok(l.allowed(c.items, stool, plan))
    const blocked = l.updatePart(c, stool)
    assert.match(l.designError(blocked, c), /会议室门口/)
    assert.equal(m.backup(c), before)
    const legacy = m.restore(m.backup({ ...c, ...blocked }), [])
    assert.equal(l.designError(l.updatePart(legacy, stool, true), legacy), '')
  }
})

test('A27 one round trip keeps the room, partition, rotated desk and named occupant together', () => {
  const c = expanded()
  c.layout.walls.push({ ...wall, x: -1.5, z: 5.25, length: 3, door: true })
  c.items[1].rotation = 1
  c.staff[2].seat = 'D5'
  assert.equal(l.designError(c, c), '')
  const restored = m.restore(m.backup(c), [c])
  assert.deepEqual(restored.layout, c.layout)
  assert.deepEqual(restored.items, c.items)
  assert.deepEqual(restored.staff, c.staff)
  const assigned = restored.staff[2]
  const desk = restored.items.find((i) => i.id === assigned.seat)
  assert.equal(l.areaAt(restored.layout, desk).dept, assigned.dept)
  assert.ok(l.route(restored.items, l.seatPoint(desk), l.doorway, false, restored.layout).length)
})
