import { pendingWork, readyForReview } from './office-work.mjs'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { load } from './load.mjs'
const m = await load('shared/domain/office/model.ts')
test('templates are independent, each seat is valid and one person gets one seat', () => {
  const a = m.makeCompany('工作室', true),
    b = m.makeCompany('新公司', false)
  assert.equal(b.staff.length, 0)
  assert.equal(a.staff.length, 4)
  assert.equal(new Set(a.staff.map((p) => p.seat)).size, 4)
  for (const i of a.items) assert.ok(m.allowed(a.items, i), i.id)
  assert.notEqual(a.id, b.id)
  assert.notEqual(a.items, b.items)
  assert.notEqual(a.tasks, b.tasks)
})
test('reports to CEO or a colleague, never directly or indirectly to self', () => {
  const c = m.makeCompany('c', true),
    [s, p, e, d] = c.staff
  assert.ok(m.canManage(c, e.id, p.id))
  assert.ok(m.canManage(c, e.id, ''))
  assert.ok(!m.canManage(c, p.id, e.id))
  assert.ok(!m.canManage(c, e.id, e.id))
  d.boss = e.id
  assert.ok(!m.canManage(c, p.id, d.id))
  s.boss = d.id
  assert.ok(!m.canManage(c, p.id, s.id))
})
test('adding desks, moving furniture, collisions and bounds', () => {
  const { items } = m.makeCompany('c', true),
    a = items[0],
    b = items[1]
  assert.ok(!m.allowed(items, { ...a, x: b.x, z: b.z }))
  assert.ok(!m.allowed(items, { ...a, x: -4, z: -3.5 }))
  assert.ok(!m.allowed(items, { ...a, z: 15 }))
  assert.ok(m.allowed(items, { ...a, x: -1.75 }))
  for (const kind of ['desk', 'plant', 'lamp', 'stool']) {
    const placed = m.newItem(items, kind)
    assert.ok(m.allowed(items, placed))
    items.push(placed)
  }
  assert.equal(new Set(items.map((i) => i.id)).size, items.length)
})
test('every default employee can reach the kitchenette without crossing furniture', () => {
  const c = m.makeCompany('c', true)
  for (const d of c.items) {
    const path = m.route(c.items, { x: d.x, z: d.z - 0.61 }, { x: 1, z: -3.46 })
    assert.ok(path.length > 1)
    for (const p of path)
      for (const f of c.items.map(m.footprint))
        assert.ok(Math.abs(p.x - f.x) >= f.w / 2 || Math.abs(p.z - f.z) >= f.d / 2)
  }
})
test('legacy tasks are read-only and cannot block work, fabricate a receipt or log progress', () => {
  const c = m.makeCompany('c', true)
  const owner = c.staff[2].id
  for (const state of ['doing', 'paused', 'review', 'done']) {
    m.addTask(c, owner, '原记录', 10)
    c.tasks[0].state = state
  }
  const saved = m.restore(m.backup(c), [])
  const original = structuredClone(saved)
  m.advance(saved, 90000)
  for (const t of saved.tasks) {
    for (const action of ['resume', 'pause', 'accept', 'revise', 'cancel'])
      assert.throws(() => m.transition(saved, t, action, 91000), /仅供查看/)
    assert.equal(m.progress(t, 90000), 0)
  }
  assert.deepEqual(saved, original)
  m.addTask(saved, owner, '撰写正文', 92000)
  pendingWork(saved.tasks[0])
  assert.throws(() => m.addTask(saved, owner, '并行', 93000))
  assert.throws(() => m.addTask(saved, 'unknown', 'bad', 94000))
  assert.deepEqual(m.restore(m.backup(saved), []).tasks.slice(1), original.tasks)
})
test('only a delivered task can be accepted, exactly once', () => {
  const c = m.makeCompany('c', true)
  m.addTask(c, c.staff[1].id, '交付', 0)
  const t = c.tasks[0]
  pendingWork(t)
  m.advance(c, 100000)
  assert.equal(t.state, 'doing')
  assert.throws(() => m.transition(c, t, 'accept', 101000))
  readyForReview(t)
  m.transition(c, t, 'accept', 102000)
  assert.equal(t.state, 'done')
  assert.equal(t.work.step, '已归档')
  assert.throws(() => m.transition(c, t, 'accept', 103000))
  assert.throws(() => m.transition(c, t, 'cancel', 103000))
})
test('pet play areas remain clear after hiring and moving furniture', () => {
  const c = m.makeCompany('c', true)
  for (const pad of m.petPads)
    assert.ok(!m.allowed(c.items, { id: 'test', kind: 'desk', x: pad.x, z: pad.z }))
  const extra = m.newItem(c.items, 'desk')
  for (const pad of m.petPads)
    assert.ok(Math.abs(extra.x - pad.x) > 1.4 || Math.abs(extra.z - pad.z) > 1.1)
})
test('backup preserves work and never replaces an existing company', () => {
  const team = m.makeCompany('小满工作室', true)
  m.addTask(team, team.staff[0].id, '准备资料', 100)
  const copy = m.restore(m.backup(team), [team])
  assert.notEqual(copy.id, team.id)
  assert.notEqual(copy.name, team.name)
  assert.deepEqual(copy.tasks, team.tasks)
  assert.deepEqual(copy.items, team.items)
  assert.deepEqual(copy.staff, team.staff)
  assert.throws(() => m.restore('{}', []))
  team.items[0].x = 100
  assert.throws(() => m.restore(m.backup(team), []))
})
test('malformed imported relationships and object IDs are rejected', () => {
  const team = m.makeCompany('小满工作室', true)
  team.staff[0].boss = team.staff[0].id
  assert.throws(() => m.restore(m.backup(team), []))
  team.staff[0].boss = ''
  team.staff[0].id = '"oops#'
  assert.throws(() => m.restore(m.backup(team), []))
})
