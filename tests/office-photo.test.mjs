import { test } from 'node:test'
import assert from 'node:assert/strict'
import { load } from './load.mjs'
import { photoModels } from '../scripts/photo-models.mjs'

const folder = 'frontend/modules/office/application/photo/'
const { dimensions, prepare } = await load(folder + 'image.ts')
const { fit, compose } = await load(folder + 'fit.ts')
const { appearanceFor, validAppearance } = await load('shared/domain/office/appearance.ts')
const { backup, restore, makeCompany } = await load('shared/domain/office/model.ts')
const { changeAppearance } = await load('frontend/app/application/formCommands.ts')
const { revise } = await load('shared/domain/office/face.ts')

// Artificial coordinates in the 192px crop. No image or personal data.
function scan(smile = false) {
  const mesh = new Float32Array(468 * 3)
  function point(id, x, y, z = 0) {
    mesh.set([x, y, z], 3 * id)
  }
  function pair(i, j, half, y) {
    point(i, 96 - half, y)
    point(j, 96 + half, y)
  }
  point(10, 96, 23)
  pair(50, 280, 35, 94)
  pair(101, 330, 30, 87)
  point(151, 96, 44)
  point(152, 96, smile ? 156 : 140)
  pair(234, 454, 54, 81)
  pair(172, 397, smile ? 42 : 48, 122)
  pair(136, 365, smile ? 35 : 41, 134)
  pair(33, 263, smile ? 40 : 36, 70)
  pair(133, 362, 14, 71)
  pair(159, 386, 25, smile ? 64 : 68)
  pair(145, 374, 25, 74)
  pair(107, 336, 10, 60)
  pair(105, 334, 24, smile ? 51 : 59)
  pair(70, 300, 43, 57)
  pair(98, 327, smile ? 17 : 14, 92)
  point(168, 96, 65)
  point(1, 96, 88, -13)
  point(2, 96, 96)
  pair(61, 291, smile ? 28 : 22, 110)
  point(0, 96, 105)
  point(13, 96, 110)
  point(14, 96, smile ? 122 : 111)
  point(17, 96, 125)
  return {
    mesh,
    pixel: (_, y) => (y < 20 ? [70, 50, 20] : smile ? [204, 151, 111] : [131, 80, 58]),
  }
}

test('M1 photo proposals use editable fields and never carry pixels or measurements into a backup', () => {
  const base = { ...appearanceFor(3), sculpt: { eyeL: { x: 64 }, earR: { tilt: 25 } } }
  const previous = structuredClone(base)
  const proposal = fit(scan(true))
  const chosen = compose(base, proposal, 140, false, true)
  assert.ok(validAppearance(chosen))
  assert.deepEqual(base, previous)
  for (const k of [
    'hair',
    'hairColor',
    'fringe',
    'glasses',
    'headwear',
    'earrings',
    'top',
    'topColor',
    'bottom',
    'build',
    'height',
    'head',
  ])
    assert.equal(chosen[k], base[k])
  assert.equal(chosen.sculpt.earR.tilt, 25)
  assert.equal(chosen.sculpt.mouth.width, 70)
  const noHair = compose(appearanceFor(3), proposal, 0, true, false)
  assert.equal(noHair.sculpt, undefined)
  assert.equal(noHair.glasses, 'none')
  assert.equal(noHair.hairColor, proposal.hairColor)
  const company = makeCompany('形象工作室', true)
  chosen.sculpt = revise(chosen.sculpt, 'eye', 'left', { size: 38 })
  changeAppearance(company, company.staff[0].id, chosen)
  const file = backup(company)
  assert.doesNotMatch(
    JSON.stringify(file),
    /data:image|\.jpg|\.png|landmarks|"mesh"|"preview"|"pixels"/,
  )
  assert.deepEqual(restore(file, []).staff[0].appearance, chosen)
})

test('M1 photo input rejects malformed and excessive files before decoding and reads EXIF-prefixed JPEG and WebP headers', async () => {
  const png = new ArrayBuffer(32)
  const v = new DataView(png)
  v.setUint32(0, 0x89504e47)
  v.setUint32(4, 0x0d0a1a0a)
  v.setUint32(12, 0x49484452)
  v.setUint32(16, 7000)
  v.setUint32(20, 6000)
  assert.deepEqual(dimensions(png), [7000, 6000])
  const signal = new AbortController().signal
  await assert.rejects(prepare(new File([png], 'large.png'), signal), /分辨率/)
  await assert.rejects(prepare(new File(['<svg/>'], 'fake.jpg'), signal), /无法读取/)
  await assert.rejects(prepare({ size: 11000000 }, signal), /超过/)
  const jpeg = Uint8Array.from([
    255,
    216,
    255,
    225,
    0,
    6,
    69,
    120,
    105,
    102,
    255,
    194,
    0,
    17,
    8,
    2,
    0,
    3,
    0,
    ...Array(12).fill(0),
  ])
  assert.deepEqual(dimensions(jpeg.buffer), [768, 512])
  jpeg[5] = 0
  assert.throws(() => dimensions(jpeg.buffer))
  const webp = new ArrayBuffer(30)
  const view = new DataView(webp)
  view.setUint32(0, 0x52494646)
  view.setUint32(8, 0x57454250)
  view.setUint32(12, 0x56503858)
  view.setUint16(24, 799, true)
  view.setUint16(27, 599, true)
  assert.deepEqual(dimensions(webp), [800, 600])
  view.setUint8(20, 2)
  assert.throws(() => dimensions(webp))
})

test('M9 on-device inference matches LiteRT reference values and rejects a blank frame', async () => {
  const { predict } = await load(folder + 'inference.ts')
  const { detect } = await load(folder + 'detect.ts')
  const models = await photoModels()
  const expected = [
    [
      [0.1131323, -0.18002245, 26.25877],
      [-4.727851, -4.177824, -4.357488],
    ],
    [[94.83069, 121.85499, -10.394868], [-8.862813]],
  ]
  for (const [i, model] of models.entries()) {
    const input = Float32Array.from(
      { length: [128, 192][i] ** 2 * 3 },
      (_, j) => ((j * 131 + 179) % 853) / 853,
    )
    const tensors = predict(model, input)
    assert.deepEqual(
      tensors.map((t) => t.length),
      i === 0 ? [14336, 896] : [1404, 1],
    )
    tensors.forEach((t, k) =>
      expected[i][k].forEach((ref, j) => assert.ok(Math.abs(t[j] - ref) < 0.001)),
    )
  }
  assert.throws(
    () => detect({ width: 400, height: 400, data: new Uint8ClampedArray(400 * 400 * 4) }, models),
    /没有检测/,
  )
})

test('M9 contour, expression, independently measured eyes and colours respond to different observations', () => {
  const a = fit(scan(true)),
    b = fit(scan(false))
  assert.equal(a.mouth, 'laugh')
  assert.equal(b.mouth, 'calm')
  assert.equal(a.face, 'oval')
  assert.equal(b.face, 'square')
  assert.ok(a.width < b.width)
  assert.notEqual(a.skin, b.skin)
  assert.notEqual(a.sculpt.browL.shape, b.sculpt.browL.shape)
  assert.notEqual(a.sculpt.nose.width, b.sculpt.nose.width)
  const changed = scan(true)
  changed.mesh[159 * 3 + 1] += 5
  const eyes = fit(changed).sculpt
  assert.ok(eyes.eyeL.height < eyes.eyeR.height)
  for (const result of [a, b])
    for (const strength of [0, 50, 100, 140])
      assert.ok(validAppearance(compose(appearanceFor(0), result, strength, true, false)))
})
