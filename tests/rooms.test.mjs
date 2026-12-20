import { busyTask } from './office-work.mjs'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Group } from 'three'
import { load } from './load.mjs'
const [model, life, { visits, barriers }] = await Promise.all(
  ['shared/domain/office/model.ts', 'frontend/modules/office/application/life.ts', 'shared/domain/office/rooms.ts'].map((name) => load(name)),
)
function team() {
  const c = model.makeCompany('测试公司', true)
  const actors = new Map(
    c.staff.map((e, i) => {
      const root = new Group()
      root.position.set(c.items[i].x, 0, c.items[i].z - 0.61)
      return [e.id, { root, target: '', path: [] }]
    }),
  )
  return { c, actors, people: [...actors.values()] }
}
test('M9 all default seats can reach and leave every activity spot through the correct doorways', () => {
  const { c, people } = team()
  const blocked = [...model.fixed, ...Object.values(barriers), ...c.items.map(model.footprint)]
  const close = (a, b) => Math.hypot(a.x - b.x, a.z - b.z) < 0.001
  for (const a of people)
    for (const v of Object.values(visits))
      for (const spot of v.spots) {
        const path = model.route(c.items, a.root.position, spot)
        assert.ok(path.length > 0 && close(path.at(-1), spot), v.text)
        const back = model.route(c.items, spot, a.root.position)
        assert.ok(close(back.at(-1), path[0]))
        for (const p of path)
          for (const o of blocked) {
            assert.ok(Math.abs(o.x - p.x) >= o.w / 2 || Math.abs(o.z - p.z) >= o.d / 2)
          }
        if (spot.x > 7) {
          assert.ok(path.some((p) => p.x > 7 && p.x < 7.5 && p.z > 0.1 && p.z < 2.5))
          if (v.room === 'ceo')
            assert.ok(path.some((p) => p.z < 0 && p.z > -0.5 && p.x > 7 && p.x < 8.9))
          if (v.room === 'wash')
            assert.ok(path.some((p) => p.z > 1 && p.z < 2.8 && p.x >= 9 && p.x < 9.5))
        }
      }
})
test('M9 a blocked second tea seat or too few idle people leave the pair at their desks', () => {
  const { c, actors, people } = team()
  const stool = { id: 'custom', kind: 'stool', x: 2.4, z: -3.2 }
  assert.ok(model.allowed(c.items, stool))
  c.items.push(stool)
  assert.match(life.startVisit(c, actors, 'chat', 0, '').error, /通道/)
  assert.ok(people.every((a) => !a.trip && !a.target && !a.path.length))
  c.items.pop()
  c.tasks = c.staff.slice(0, 2).map((e) => busyTask(e.id))
  assert.match(life.startVisit(c, actors, 'chat', 0, c.staff[2].id).error, /两位/)
  assert.equal(life.startVisit(c, actors, 'chat', 0, '').names, '阿言、阿禾')
  assert.match(life.startVisit(c, actors, 'coffee', 0, '').error, /茶水间有人/)
})
test('M9 waiting for a partner does not consume chat time, a new task or departure ends both visits', () => {
  const { c, actors, people } = team()
  const saved = model.backup(c)
  life.startVisit(c, actors, 'chat', 0, '')
  const trip = people[0].trip
  assert.equal(people[1].trip, trip)
  life.walk(people[1].root, people[1].path, 30)
  assert.equal(life.finished(trip, actors, c, 40), false)
  assert.equal(trip.until, 0)
  life.walk(people[0].root, people[0].path, 30)
  assert.equal(life.finished(trip, actors, c, 50), false)
  assert.equal(life.finished(trip, actors, c, 62), false)
  assert.equal(life.speech(trip, c, 62), undefined)
  assert.equal(life.finished(trip, actors, c, 63), true)
  assert.equal(model.backup(c), saved)
  c.tasks.push(busyTask(c.staff[1].id))
  assert.ok(life.finished(trip, actors, c, 52))
  c.tasks.pop()
  actors.delete(c.staff[0].id)
  assert.ok(life.finished(trip, actors, c, 52))
})
test('M9 pets stay in the original floor, come back for visitors, react to clicks and reset cleanly', () => {
  const { c } = team()
  for (let i = 0; i < 2; i++) {
    const root = new Group()
    const pet = life.companion(i, root)
    const pad = model.petPads[i]
    const distance = () => Math.hypot(root.position.x - pad.x, root.position.z - pad.z)
    assert.ok(!pet.step(c.items, 30, 0.25, false).moving)
    for (let j = 0; j < 4; j++) {
      pet.step(c.items, 31 + j * 0.25, 0.25, true)
      assert.ok(root.position.x < 7)
    }
    assert.ok(distance() > 0.5)
    pet.play(32)
    const reaction = pet.step(c.items, 32, 0.25, true)
    assert.ok(reaction.happy && !reaction.moving)
    const visitor = { root: new Group(), path: [] }
    const spot = visits[pet.type].spots[0]
    visitor.root.position.set(spot.x, 0, spot.z)
    for (let j = 0; j < 30; j++) pet.step(c.items, 35 + j * 0.25, 0.25, true, visitor)
    assert.ok(distance() < 0.01)
    assert.ok(pet.step(c.items, 45.5, 0.25, true, visitor).happy)
    pet.play(46)
    pet.reset(47)
    assert.ok(!pet.step(c.items, 48, 0.25, true).happy)
    assert.ok(distance() < 0.01)
  }
})
test('M9 a coffee break can turn into a chat without losing the original visit on a failed invitation', () => {
  const { c, actors, people } = team()
  life.startVisit(c, actors, 'coffee', 0, '')
  life.walk(people[0].root, people[0].path, 30)
  const coffee = people[0].trip
  c.tasks = c.staff.slice(1).map((e) => busyTask(e.id))
  assert.match(life.startVisit(c, actors, 'chat', 1, '').error, /两位/)
  assert.equal(people[0].trip, coffee)
  c.tasks.pop()
  assert.equal(life.startVisit(c, actors, 'chat', 1, '').names, '小满、阿禾')
  assert.equal(people[0].trip.kind, 'chat')
  assert.equal(people[0].trip, people[3].trip)
  assert.equal(life.speech(people[0].trip, c, 1), undefined)
})
test('M9 an office briefing reflects only the reporting employee’s own task counts, after arrival', () => {
  const { c, actors, people } = team()
  c.tasks = ['done', 'review', 'review', 'failed', 'done'].map((state, i) => ({
    ...busyTask(c.staff[i === 4 ? 1 : 0].id, 'job' + i),
    state,
  }))
  c.tasks.push({ owner: c.staff[0].id, state: 'review' })
  const before = JSON.stringify(c)
  life.startVisit(c, actors, 'brief', 0, '')
  const trip = people[0].trip
  assert.equal(life.speech(trip, c, 1), undefined)
  life.walk(people[0].root, people[0].path, 35)
  life.finished(trip, actors, c, 5)
  const message = life.speech(trip, c, 6)
  assert.equal(message.speaker, c.staff[0].id)
  assert.match(message.line, /1 项已验收，2 项待验收/)
  assert.equal(life.speech(trip, c, 15), undefined)
  assert.equal(JSON.stringify(c), before)
})

test('A23 a meeting immediately takes priority over a shared tea break', async () => {
  const { c, actors, people } = team()
  const { startMeeting, roles } = await load('shared/domain/collaboration/project.ts')
  life.startVisit(c, actors, 'chat', 0, '')
  const trip = people[0].trip
  for (const person of people.slice(0, 2)) life.walk(person.root, person.path, 30)
  assert.equal(life.finished(trip, actors, c, 5), false)
  const ids = Object.fromEntries(roles.map((role, i) => [role, c.staff[i].id]))
  startMeeting(c, { ids, title: '周会', goal: '核对初稿', due: '明早', limit: 2 },
    'meeting', '周会.md', '- 周五交付。 〔第 1 行〕', Date.now())
  assert.ok(life.finished(trip, actors, c, 6))
  assert.match(life.startVisit(c, actors, 'brief', 0, '').error, /空闲/)
})
