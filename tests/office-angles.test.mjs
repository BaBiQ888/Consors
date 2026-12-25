import { test } from 'node:test'
import assert from 'node:assert/strict'
import { load } from './load.mjs'
const path = 'frontend/modules/office/application/'
const { classify, measure, fuse, withContour } = await load(path + 'photo/views.ts')
const { dimensions, neutral, reviseContour } = await load('shared/domain/office/contour.ts')
const { makeCompany, backup, restore } = await load('shared/domain/office/model.ts')
const { appearanceFor, validAppearance } = await load('shared/domain/office/appearance.ts')
const { changeAppearance } = await load('frontend/app/application/formCommands.ts')
const { loadStudio } = await load(path + 'showroom/geometry.ts')
const { StudioMotion } = await load(path + 'showroom/motion.ts')

test('M1 profile edits survive restore, reject incomplete and invalid shapes, and carry no source data', () => {
  const company = makeCompany('侧影', true)
  const a = { ...appearanceFor(2), sculpt: { mouth: { shape: 23 } } }
  const edited = withContour(a, { ...neutral, bridge: 40, chin: 80 }, 140, true)
  assert.equal(edited.contour.bridge, 56)
  assert.equal(edited.contour.chin, 100)
  assert.deepEqual(edited.sculpt, a.sculpt)
  assert.equal(reviseContour({ ...neutral, tip: 34 }, { tip: 0 }), undefined)
  assert.deepEqual(withContour(edited, undefined, 100, false), a)
  company.staff[1].appearance = a
  changeAppearance(company, company.staff[0].id, edited)
  const file = backup(company)
  const restored = restore(file, [])
  assert.deepEqual(restored.staff[0].appearance, edited)
  assert.deepEqual(restored.staff[1].appearance, a)
  assert.doesNotMatch(JSON.stringify(file), /data:image|"(mesh|previews|quality|measurements|yaw)"/)
  for (const c of [
    null,
    [],
    { ...neutral, bridge: -101 },
    { ...neutral, chin: 1.5 },
    { ...neutral, refined: 1 },
    { ...neutral, lip: Infinity },
    { ...neutral, filename: 'photo.png' },
    { jaw: 32 },
  ]) {
    const invalid = { ...a, contour: c }
    assert.equal(validAppearance(invalid), false)
    assert.throws(() => changeAppearance(company, company.staff[0].id, invalid), /外观/)
    const data = structuredClone(company)
    data.staff[0].appearance = invalid
    assert.throws(() => restore(backup(data), []), /存档/)
  }
})

// Rotate the same synthetic head, changing only selected anatomical offsets.
function observation(yaw, nose = 14, chin = -13, scale = 1) {
  const mesh = new Float32Array(468 * 3)
  function point(id, x, y, depth) {
    mesh.set(
      [
        96 + scale * (x * Math.cos(yaw) + depth * Math.sin(yaw)),
        24 + scale * y,
        scale * (x * Math.sin(yaw) - depth * Math.cos(yaw)),
      ],
      id * 3,
    )
  }
  point(234, -50, 57, -50)
  point(454, 50, 57, -50)
  point(172, -40, 104, -42)
  point(397, 40, 104, -42)
  point(50, -28, 68, -11)
  point(280, 28, 68, -11)
  point(10, 0, 0, 0)
  point(152, 0, 130, -20)
  point(168, 0, 40, 0)
  point(197, 0, 52, 6)
  point(4, 0, 71, nose)
  point(2, 0, 80, 0)
  point(0, 0, 90, -2)
  point(199, 0, 121, chin)
  return { mesh, yaw, pixel: () => [191, 143, 105], confidence: 1 }
}
test('M9 yaw correction keeps scaled mirrored observations consistent and responds to side depth', () => {
  assert.deepEqual([0, -0.49, 0.55, -1.1, 1.13].map(classify), [
    'front',
    'left',
    'right',
    'profileLeft',
    'profileRight',
  ])
  const a = measure(observation(-0.52))
  const b = measure(observation(1.06, 14, -13, 0.8))
  for (const key of dimensions)
    assert.ok(Math.abs(a.measurements[key] - b.measurements[key]) <= 1, key)
  const changed = measure(observation(-0.52, 17, -11))
  assert.ok(changed.measurements.tip > a.measurements.tip)
  assert.ok(changed.measurements.chin > a.measurements.chin)
  assert.equal(changed.measurements.jaw, a.measurements.jaw)
})
test('M9 combining viewpoints is independent of order, balances directions and weights reliable profiles', () => {
  const left = measure(observation(-0.5)),
    right = measure(observation(0.5, 16)),
    profileRight = measure(observation(1.06, 17))
  const a = fuse({ left, right, profileRight })
  assert.deepEqual(a, fuse({ profileRight, right, left }))
  assert.ok(a.tip > fuse({ left, right }).tip)
  assert.ok(a.tip > fuse({ left, right, profileRight: { ...profileRight, quality: 0.1 } }).tip)
  assert.equal(fuse({ front: { angle: 'front' } }), undefined)
  assert.deepEqual(fuse({ left }), left.measurements)
})

test('M9 contour extremes stay bounded, leave skin isolated when dragging eyes, and restore without drift', (t) => {
  const studio = loadStudio(new Set())
  t.after(() => studio.dispose())
  const original = {
    ...appearanceFor(0),
    face: 'oval',
    hair: 'long',
    fringe: 'split',
    mouth: 'laugh',
    nose: 'button',
    contour: { ...neutral, refined: true, tip: 53, chin: 48 },
    sculpt: { nose: { width: 20 }, mouth: { width: 60, shape: 34 } },
  }
  const { head, body, sculpt } = studio.costume(original)
  t.after(() => {
    head.geometry.dispose()
    body.geometry.dispose()
  })
  const { position, normal } = head.geometry.attributes
  const baseline = position.array.slice()
  const normals = normal.array.slice()
  const eye = { ...original.sculpt, eyeL: { size: 100, width: 100, x: -100, tilt: -100 } }
  sculpt(eye)
  // The first 4994 vertices are the twice-subdivided Blender face. An
  // incorrect range would move the skin, sometimes beyond the skull.
  assert.deepEqual(position.array.slice(0, 4994 * 3), baseline.slice(0, 4994 * 3))
  assert.notDeepEqual(position.array, baseline)
  for (const limit of [-100, 100]) {
    const contour = { refined: true, ...Object.fromEntries(dimensions.map((k) => [k, limit])) }
    sculpt(eye, contour)
    assert.ok(normal.array.every(Number.isFinite))
    assert.ok(position.array.every(Number.isFinite))
    for (let i = 0; i < 4994; i++)
      assert.ok(Math.hypot(position.getX(i), position.getY(i), position.getZ(i)) < 0.65)
  }
  for (const key of dimensions) {
    sculpt(original.sculpt, { ...original.contour, [key]: -76 })
    assert.notDeepEqual(position.array, baseline, key)
  }
  sculpt(original.sculpt)
  assert.deepEqual(position.array, baseline)
  assert.deepEqual(normal.array, normals)
})

test('M9 edits made during walking preserve meeting seats and the return to work', (t) => {
  const studio = loadStudio(),
    motion = new StudioMotion(
      studio,
      () => {},
      () => {},
    )
  t.after(() => {
    for (const a of motion.actors.values()) a.figure.dispose()
    studio.dispose()
  })
  const company = makeCompany('轮廓试装', true)
  motion.sync(company)
  motion.previewMeeting(company)
  const reached = new Set()
  for (let i = 0; i < 900; i++) {
    if (i === 9) {
      for (const s of company.staff)
        s.appearance = {
          ...appearanceFor(s.look),
          contour: { ...neutral, refined: true, bridge: 43, chin: 37, lip: 31 },
        }
      motion.sync(company)
    }
    motion.step(company, i / 30, 1 / 30, false)
    for (const [id, a] of motion.actors)
      if (a.target === 'meeting' && a.figure.seated && !a.path.length) reached.add(id)
  }
  assert.equal(reached.size, company.staff.length)
  assert.equal(company.tasks.length, 0)
  for (const a of motion.actors.values()) assert.ok(a.figure.seated && !a.target)
})
