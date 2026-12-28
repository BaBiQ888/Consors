import assert from 'node:assert/strict'
import { test } from 'node:test'
import { load } from './load.mjs'
import { run, wait } from './browser-fixture.mjs'
import { OrthographicCamera, Vector3 } from 'three'
const { features, axes, revise } = await load('shared/domain/office/face.ts')
const { appearanceFor, validAppearance } = await load('shared/domain/office/appearance.ts')
const { makeCompany, backup, restore } = await load('shared/domain/office/model.ts')
const { changeAppearance } = await load('frontend/app/application/formCommands.ts')
const base = 'frontend/modules/office/application/showroom/'
const { loadStudio } = await load(base + 'geometry.ts')
const { EmployeeFigure } = await load(base + 'actor.ts')
const { faceHandle } = await load(base + 'facePicking.ts')
const { StudioMotion } = await load(base + 'motion.ts')
// The underside of the sole rests on the floor, whatever its shape.
function tread(sole) {
  sole.geometry.computeBoundingBox()
  return sole.position.y + sole.geometry.boundingBox.min.y * sole.scale.y
}

test('M1 linked edits change only the selected axes and neutral values remove saved adjustments', () => {
  const both = revise(undefined, 'eye', 'both', { size: 51.9 })
  assert.deepEqual(both, { eyeL: { size: 52 }, eyeR: { size: 52 } })
  const one = revise(both, 'eye', 'right', { size: -42, shape: 133 })
  const next = revise(one, 'eye', 'both', { x: 33 })
  assert.deepEqual(next, { eyeL: { size: 52, x: 33 }, eyeR: { size: -42, shape: 100, x: 33 } })
  assert.equal(one.eyeL.x, undefined)
  const nose = revise(next, 'nose', 'right', { tilt: -10 })
  assert.deepEqual(revise(nose, 'eye', 'both'), { nose: { tilt: -10 } })
  assert.equal(revise(revise(nose, 'eye', 'both'), 'nose', 'both', { tilt: 0 }), undefined)
})

test('M1 first-stage and fine faces round trip without sharing draft objects, invalid edits cannot enter a save', () => {
  const c = makeCompany('人物设计', true)
  const legacy = appearanceFor(1)
  const tuned = {
    ...appearanceFor(2),
    sculpt: { earR: { y: -39 }, eyeL: { x: 34 }, mouth: { shape: 42 } },
  }
  c.staff[0].appearance = legacy
  changeAppearance(c, c.staff[1].id, tuned)
  const restored = restore(backup(c), [])
  assert.deepEqual(restored.staff[0].appearance, legacy)
  assert.deepEqual(restored.staff[1].appearance, tuned)
  tuned.sculpt.eyeL.x = 9
  assert.equal(c.staff[1].appearance.sculpt.eyeL.x, 34)
  const before = structuredClone(c)
  for (const sculpt of [
    null,
    [],
    { unknown: {} },
    { nose: null },
    { eyeR: [] },
    { nose: { url: 'x' } },
    { eyeR: { width: '1' } },
    { earL: { x: -101 } },
    { browR: { tilt: 0.5 } },
    { mouth: { size: Infinity } },
    { earR: { shape: NaN } },
    JSON.parse('{"__proto__":{}}'),
  ]) {
    const a = { ...legacy, sculpt }
    assert.equal(validAppearance(a), false)
    assert.throws(() => changeAppearance(c, c.staff[1].id, a), /外观/)
    const invalid = structuredClone(c)
    invalid.staff[0].appearance = a
    assert.throws(() => restore(backup(invalid), []), /存档/)
  }
  assert.deepEqual(c, before)
})

test('M1 recruiting and profile editing keep portrait, side selection, comparison, undo, reset and reload in sync', async (t) => {
  const { click, d, company, fill, state, val } = await run(t)
  const tap = (name) => click(name, '.fitting button')
  const adjust = (label, n) => fill('.sculpt-slider input[aria-label="' + label + '"]', String(n))
  const portrait = () => d.querySelector('.fitting-flat svg').outerHTML
  await click('员工', 'nav button')
  await click('招聘员工')
  val('name', '小棠')
  val('role', '编辑')
  await click('自定义形象', 'form button')
  await tap('精细捏脸')
  await wait()
  const original = portrait()
  await adjust('眼睛整体大小', 44)
  await tap('画面右侧')
  await adjust('眼睛宽度', -25)
  await tap('左右联动')
  assert.match(d.querySelector('.sculpt-scroll').textContent, /两侧数值不同/)
  assert.equal(d.querySelector('[aria-label="眼睛宽度"]').value, '0')
  await adjust('眼睛上下位置', 13)
  await tap('嘴巴')
  await adjust('嘴巴嘴角弧度', -50)
  const result = portrait()
  assert.notEqual(original, result)
  await tap('对比原貌')
  assert.equal(portrait(), original)
  await tap('正在看原貌')
  assert.equal(portrait(), result)
  await tap('局部归零')
  assert.notEqual(portrait(), result)
  await tap('撤销')
  assert.equal(portrait(), result)
  await tap('全部归零')
  assert.equal(portrait(), original)
  await tap('撤销')
  await tap('移开遮挡')
  await tap('应用形象')
  assert.equal(company().staff.length, 4)
  await click('确认入职')
  const person = company().staff.at(-1)
  assert.deepEqual(person.appearance.sculpt, {
    eyeL: { size: 44, y: 13 },
    eyeR: { size: 44, width: -25, y: 13 },
    mouth: { shape: -50 },
  })
  // Moving accessories aside while sculpting never leaks into the saved look.
  const start = appearanceFor(person.look)
  for (const key of ['hair', 'fringe', 'glasses', 'headwear'])
    assert.equal(person.appearance[key], start[key])
  await click('档案', '.staff-views button')
  await click('自定义形象')
  await tap('五官')
  await tap('精细捏脸')
  await tap('全部归零')
  await tap('取消')
  assert.deepEqual(company().staff.at(-1), person)
  const next = await run(t, state())
  assert.deepEqual(next.company().staff.at(-1), person)
})

test('M9 each axis moves its own mesh, reset is lossless and no vertices leak across employees', (t) => {
  const studio = loadStudio(new Set())
  const a = appearanceFor(0)
  const figure = new EmployeeFigure(studio, 0, a),
    other = new EmployeeFigure(studio, 0, a)
  t.after(() => {
    figure.dispose()
    other.dispose()
    studio.dispose()
  })
  const geo = figure.faceAnchor.geometry
  const { position, normal, color } = geo.attributes
  const original = position.array.slice(),
    normals = normal.array.slice(),
    paint = color.array.slice()
  for (const feature of features)
    for (const axis of axes) {
      const sculpt = revise(undefined, feature, 'left', { [axis]: 76 })
      figure.sculpt(sculpt)
      assert.equal(geo, figure.faceAnchor.geometry)
      assert.ok(
        position.array.some((v, i) => Math.abs(v - original[i]) > 0.00001),
        feature + ' ' + axis,
      )
      if (feature !== 'mouth' && feature !== 'nose') {
        for (let i = 0; i < position.count; i++)
          if (original[3 * i] > 0) assert.equal(position.getX(i), original[3 * i])
      }
      figure.sculpt()
      assert.deepEqual(position.array, original)
      assert.deepEqual(normal.array, normals)
    }
  assert.deepEqual(color.array, paint)
  assert.deepEqual(other.faceAnchor.geometry.attributes.position.array, original)
})

test('M9 all presets at slider limits keep finite positions, normals, seated typing and soles', (t) => {
  const studio = loadStudio(new Set())
  t.after(() => studio.dispose())
  for (let i = 0; i < 6; i++) {
    const a = appearanceFor(i)
    Object.assign(a, {
      face: ['oval', 'round', 'square'][i % 3],
      eyes: ['happy', 'round', 'oval'][i % 3],
      brows: ['arc', 'flat', 'tilt'][i % 3],
      mouth: ['laugh', 'smile', 'calm'][i % 3],
      nose: ['dot', 'soft', 'button'][i % 3],
      earrings: 'pearl',
    })
    for (const feature of features)
      a.sculpt = revise(
        a.sculpt,
        feature,
        'both',
        Object.fromEntries(axes.map((k) => [k, i % 2 ? 100 : -100])),
      )
    const figure = new EmployeeFigure(studio, i, a)
    const { position, normal } = figure.faceAnchor.geometry.attributes
    assert.ok(position.array.every(Number.isFinite))
    assert.ok(normal.array.every(Number.isFinite))
    for (let j = 0; j < normal.count; j++)
      assert.ok(Math.abs(Math.hypot(normal.getX(j), normal.getY(j), normal.getZ(j)) - 1) < 0.001)
    for (let n = 0; n < 40; n++) figure.pose(1 / 30, n / 30, 0, true, true, false)
    assert.ok(figure.seated && figure.keying > 0.98)
    for (const { sole, hand } of figure.limbs) {
      assert.ok(Math.abs(tread(sole)) < 1e-6)
      assert.ok(Math.abs(hand.position.y - 1.073) < 0.068)
    }
    figure.dispose()
  }
})

test('M9 picking projects from the moving head, accounts for scale and rotation, and ignores the back', () => {
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 20)
  camera.position.z = 6
  camera.updateMatrixWorld()
  const studio = loadStudio(new Set())
  const figure = new EmployeeFigure(studio, 1, { ...appearanceFor(1), width: 115 })
  const head = figure.faceAnchor
  head.position.set(0.12, -0.1, 0.2)
  head.rotation.set(0.1, 0.37, -0.1)
  head.updateMatrixWorld()
  function project(x, y) {
    const p = new Vector3(x, y, 0.452).applyMatrix4(head.matrixWorld).project(camera)
    return [(p.x + 1) * 200, (1 - p.y) * 200]
  }
  const [x, y] = project(-0.169, -0.043)
  const hit = faceHandle(head, camera, undefined, 400, 400, x, y)
  assert.equal(hit.feature, 'eye')
  assert.equal(hit.sign, -1)
  const [dx, dy] = project(-0.169 - 0.051 / 2, -0.043 + 0.043 / 4)
  const delta = hit.move(dx - x, dy - y)
  assert.equal(Math.round(delta.x), 50)
  assert.equal(Math.round(delta.y), 25)
  head.rotation.y = Math.PI
  head.updateMatrixWorld()
  assert.equal(faceHandle(head, camera, undefined, 400, 400, x, y), undefined)
  figure.dispose()
  studio.dispose()
})

test('M9 custom faces reach meeting seats and return to work without creating tasks', (t) => {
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
  const c = makeCompany('试妆', true)
  for (const s of c.staff)
    s.appearance = {
      ...appearanceFor(s.look),
      sculpt: { eyeR: { width: 57 }, mouth: { shape: 66 } },
    }
  motion.sync(c)
  const before = JSON.stringify(c)
  motion.previewMeeting(c)
  const atTable = new Set()
  for (let n = 0; n < 900; n++) {
    motion.step(c, n / 30, 1 / 30, false)
    for (const [id, a] of motion.actors)
      if (a.target === 'meeting' && a.figure.seated && !a.path.length) atTable.add(id)
  }
  assert.equal(atTable.size, c.staff.length)
  assert.equal(JSON.stringify(c), before)
  for (const actor of motion.actors.values()) assert.ok(actor.figure.seated && !actor.target)
})
