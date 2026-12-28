import assert from 'node:assert/strict'
import { test } from 'node:test'
import { load } from './load.mjs'
import { run, wait } from './browser-fixture.mjs'

const { makeCompany, backup, restore } = await load('shared/domain/office/model.ts')
const { validAppearance, appearanceFor, variants } = await load(
  'shared/domain/office/appearance.ts',
)
const { applyOfficeCommand, changeAppearance } = await load(
  'frontend/app/application/formCommands.ts',
)
const path = 'frontend/modules/office/application/showroom/'
const { loadStudio } = await load(path + 'geometry.ts')
const { EmployeeFigure } = await load(path + 'actor.ts')
const { StudioMotion } = await load(path + 'motion.ts')
// The underside of the sole rests on the floor, whatever its shape.
function tread(sole) {
  sole.geometry.computeBoundingBox()
  return sole.position.y + sole.geometry.boundingBox.min.y * sole.scale.y
}

test('M1 old staff keep their look, custom profiles survive export and reject malformed values', () => {
  const c = makeCompany('造型工作室', true)
  assert.equal(restore(backup(c), []).staff[0].appearance, undefined)
  for (let look = 0; look < 6; look++) assert.ok(validAppearance(appearanceFor(look)))
  const a = { ...appearanceFor(5), hair: 'long', skin: '#ad7744', width: 85, height: 110 }
  const person = c.staff[0]
  changeAppearance(c, person.id, a)
  assert.deepEqual(restore(backup(c), []).staff[0].appearance, a)
  a.width = 106
  assert.equal(person.appearance.width, 85)
  for (const invalid of [
    null,
    {},
    [],
    { ...a, skin: '#abc' },
    { ...a, asset: 'external' },
    { ...a, height: 89 },
    { ...a, build: 100.5 },
    { ...a, eyes: 'constructor' },
    { ...a, accent: 77 },
    { ...a, shoes: undefined },
  ]) {
    person.appearance = invalid
    assert.throws(() => restore(backup(c), []), /存档/)
  }
})

test('M1 edits preserve identity, unrelated form changes and project locks, presets clear custom choices', () => {
  const c = makeCompany('小组', true)
  const person = c.staff[0],
    original = structuredClone(person)
  const value = appearanceFor(0)
  changeAppearance(c, person.id, value)
  assert.deepEqual(person, { ...original, appearance: value })
  const command = { modal: 'edit', employee: person.id, look: 0, val: (key) => person[key] ?? '' }
  applyOfficeCommand(c, command)
  assert.deepEqual(c.staff[0].appearance, value)
  applyOfficeCommand(c, { ...command, appearance: null })
  assert.equal(c.staff[0].appearance, undefined)
  const before = structuredClone(c)
  assert.throws(
    () => applyOfficeCommand(c, { ...command, modal: 'hire', appearance: { ...value, head: -1 } }),
    /外观/,
  )
  assert.deepEqual(c, before)
  c.duty = { ledger: { teams: [{ id: 'active', members: [person.id] }] } }
  assert.throws(() => changeAppearance(c, person.id, value), /协作/)
  assert.equal(c.staff[0].appearance, undefined)
})

test('M1 hire, preview fallback, undo, redo, cancel, edit and refresh use one employee record', async (t) => {
  const { click, all, d, company, val, fill, state } = await run(t)
  await click('员工', 'nav button')
  await click('招聘员工')
  val('name', '小栗')
  val('role', '主编')
  await click('自定义形象', 'form button')
  await wait()
  assert.ok(d.querySelector('.fitting-flat svg'))
  const option = (name) => click(name, '.fitting button')
  await option('发型')
  await option('长发')
  await option('撤销')
  await option('重做')
  await option('体型')
  await fill('.fitting input[aria-label="身高"]', '106')
  await option('应用形象')
  assert.equal(company().staff.length, 4)
  await click('确认入职')
  const person = company().staff.at(-1)
  assert.equal(person.name, '小栗')
  assert.equal(person.appearance.hair, 'long')
  assert.equal(person.appearance.height, 106)
  await click('档案', '.staff-views button')
  await click('自定义形象')
  await option('方脸')
  await option('取消')
  assert.equal(company().staff.at(-1).appearance.face, 'round')
  await click('自定义形象')
  await option('鹅蛋脸')
  await option('保存形象')
  assert.deepEqual(company().staff.at(-1), {
    ...person,
    appearance: { ...person.appearance, face: 'oval' },
  })
  await click('编辑档案')
  await click('自定义形象', 'form button')
  await option('五官')
  await option('笑眼')
  await option('应用形象')
  await click('保存档案')
  assert.equal(company().staff.at(-1).appearance.eyes, 'happy')
  const restored = await run(t, state())
  assert.deepEqual(restored.company().staff.at(-1), company().staff.at(-1))
  await click('档案', '.staff-views button')
  await click('编辑档案')
  all('.looks button')[0].click()
  await wait()
  await click('保存档案')
  assert.equal(company().staff.at(-1).appearance, undefined)
})

test('M9 custom geometry is finite, isolated and released with each figure, soles and typing targets stay fixed', (t) => {
  const studio = loadStudio()
  t.after(() => studio.dispose())
  // A default figure keeps its own head while custom figures come and go.
  const reference = new EmployeeFigure(studio, 2)
  const original = reference.faceAnchor.geometry
  const rgb = original.attributes.color.array.slice()
  for (let i = 0; i < 6; i++) {
    const a = appearanceFor(i)
    for (const [field, options] of Object.entries(variants)) a[field] = options[i % options.length]
    Object.assign(
      a,
      i % 2
        ? { height: 110, build: 115, head: 110, width: 115 }
        : { height: 90, build: 85, head: 90, width: 85 },
    )
    const figure = new EmployeeFigure(studio, i, a)
    const head = figure.root.getObjectByName('custom-head')
    const body = figure.root.getObjectByName('custom-body')
    let releases = 0
    for (const part of [head, body]) {
      assert.notEqual(part.geometry, original)
      for (const key of ['position', 'color', 'normal'])
        assert.ok(part.geometry.attributes[key].array.every(Number.isFinite))
      part.geometry.addEventListener('dispose', () => releases++)
    }
    figure.pose(0, 0, 0, false, false, true)
    assert.ok(figure.standing)
    for (const { sole } of figure.limbs) assert.ok(Math.abs(tread(sole)) < 1e-6)
    for (let n = 0; n < 48; n++) figure.pose(1 / 30, n / 30, 0, true, true, false)
    assert.ok(figure.seated && figure.keying > 0.98)
    for (const { hand, sole } of figure.limbs) {
      assert.ok(Math.abs(hand.position.y - 1.073) < 0.068)
      assert.ok(Math.abs(hand.position.z - 0.783) < 0.041)
      assert.ok(Math.abs(tread(sole)) < 1e-6)
    }
    figure.dispose()
    assert.equal(releases, 2)
  }
  assert.deepEqual(original.attributes.color.array, rgb)
  reference.dispose()
})

test('M9 appearance changes mid-walk retain the route, keyboard and meeting seats without work', (t) => {
  const studio = loadStudio()
  const motion = new StudioMotion(
    studio,
    () => {},
    () => {},
  )
  t.after(() => {
    for (const a of motion.actors.values()) a.figure.dispose()
    studio.dispose()
  })
  const c = makeCompany('试装', true)
  for (const person of c.staff) person.appearance = appearanceFor(person.look)
  motion.sync(c)
  assert.ok(motion.rehearse(c).path.length > 1)
  let time = 0
  function frame() {
    motion.step(c, (time += 1 / 30), 1 / 30, false)
  }
  const [id, actor] = [...motion.actors].find(([, a]) => a.target === 'preview')
  for (let i = 0; i < 36; i++) frame()
  const old = actor.figure,
    position = actor.root.position.clone(),
    route = structuredClone(actor.path)
  const bystander = [...motion.actors.values()].find((a) => a !== actor)
  const other = bystander.figure
  c.staff.find((s) => s.id === id).appearance = {
    ...appearanceFor(4),
    height: 110,
    topColor: '#123456',
    bottom: 'skirt',
  }
  motion.sync(c)
  assert.notEqual(actor.figure, old)
  assert.equal(bystander.figure, other)
  assert.deepEqual(actor.root.position, position)
  assert.equal(actor.figure.standing, true)
  assert.deepEqual(actor.path, route)
  const before = JSON.stringify(c)
  let typed = false
  for (let n = 0; n < 450; n++) {
    frame()
    if (actor.figure.keying > 0.7) typed = true
  }
  assert.ok(typed)
  assert.equal(motion.previewMeeting(c), undefined)
  const seated = new Set()
  for (let n = 0; n < 900; n++) {
    frame()
    for (const [id, a] of motion.actors)
      if (a.target === 'meeting' && a.figure.seated && !a.path.length) seated.add(id)
  }
  assert.equal(seated.size, c.staff.length)
  for (const a of motion.actors.values()) assert.ok(!a.target && a.figure.seated)
  assert.equal(JSON.stringify(c), before)
})
