import { test } from 'node:test'
import assert from 'node:assert/strict'
import { load } from './load.mjs'

const app = 'frontend/modules/office/application/'
const { reconstruct } = await load(app + 'photo/reconstruct.ts')
const { compose } = await load(app + 'photo/fit.ts')
const { readSurface, commitSurface } = await load(app + 'photo/surfaceStore.ts')
const { columns, rows, textureWidth, textureHeight } = await load(app + 'photo/surface.ts')
const { EmployeeFigure } = await load(app + 'showroom/actor.ts')
const { loadStudio } = await load(app + 'showroom/geometry.ts')
const { makeCompany, restore, backup } = await load('shared/domain/office/model.ts')
const { appearanceFor, validAppearance } = await load('shared/domain/office/appearance.ts')
const { neutral } = await load('shared/domain/office/contour.ts')
const fit = {
  eyes: 'oval',
  brows: 'arc',
  mouth: 'smile',
  face: 'oval',
  width: 100,
  nose: 'soft',
  skin: '#c4815d',
  iris: '#342813',
  hair: 'long',
  hairColor: '#241812',
  fringe: 'split',
}

// Parametric test surface, without an image, a face model or a saved portrait.
function synth(depth = 20, thick = true) {
  const mesh = new Float32Array(468 * 3)
  const pos = (id, x, y, z = 0) => mesh.set([96 + x, y, z], 3 * id)
  const pairs = [
    [109, 338],
    [67, 297],
    [103, 332],
    [54, 284],
    [21, 251],
    [162, 389],
    [127, 356],
    [234, 454],
    [93, 323],
    [132, 361],
    [58, 288],
    [172, 397],
    [136, 365],
    [150, 379],
    [149, 378],
    [176, 400],
    [148, 377],
  ]
  pairs.forEach(([l, r], i) => {
    const x = 55 * Math.sin(((i + 1) * Math.PI) / 18),
      y = 24 + i * 7.7
    pos(l, -x, y, 44)
    pos(r, x, y, 44)
  })
  pos(10, 0, 20)
  pos(152, 0, 156, 11)
  pos(1, 0, 88, -depth)
  pos(33, -34, 66)
  pos(263, 34, 66)
  pos(133, -12, 66)
  pos(362, 12, 66)
  pos(105, -23, 54)
  pos(334, 23, 54)
  pos(13, 0, 118)
  pos(14, 0, 122)
  const pixel = (x, y) =>
    y < 18 || Math.abs(x - 96) > (thick ? 51 : 92)
      ? [32, 24, 16]
      : [160 + Math.round(x / 6), 132, 95]
  return reconstruct({ mesh, pixel, yaw: 0, confidence: 1 }, fit)
}

test('M1 only a strict local key is valid, export and import cannot attach a private surface', () => {
  const c = makeCompany('形象样例', true)
  const portrait = '0123456789abcdef'.repeat(2)
  const a = { ...appearanceFor(0), portrait }
  c.staff[0].appearance = a
  assert.ok(validAppearance(a))
  for (const bad of [
    null,
    {},
    portrait + '0',
    'data:image/png;base64,a',
    '/tmp/local',
    portrait.toUpperCase(),
    undefined,
  ])
    assert.equal(validAppearance({ ...a, portrait: bad }), false)
  assert.equal(validAppearance({ ...a, pixels: [] }), false)
  assert.equal(compose(a, fit, 100, true, false).portrait, undefined)
  const file = backup(c)
  assert.ok(!file.includes(portrait))
  assert.equal(c.staff[0].appearance.portrait, portrait)
  const copy = JSON.parse(file)
  copy.company.staff[0].appearance.portrait = portrait
  assert.deepEqual(restore(JSON.stringify(copy), []).staff[0].appearance, appearanceFor(0))
})

test('M1 unavailable local storage keeps existing parameters and blocks publication of an unsaved reference', async () => {
  const asset = synth()
  assert.equal(await readSurface(asset.id), undefined)
  let called = false
  await assert.rejects(
    commitSurface(undefined, asset.id, asset, () => {
      called = true
      return true
    }),
  )
  assert.equal(called, false)
  assert.equal(await commitSurface(asset.id, asset.id, undefined, () => true), true)
})

test('M9 face depth, scalp coverage and albedo depend on the measured subject, without retaining input', () => {
  const a = synth(),
    b = synth(5, false)
  assert.notEqual(a.id, b.id)
  assert.equal(a.points.length, columns * rows * 3)
  assert.ok(a.points.every((n) => Number.isFinite(n) && Math.abs(n) < 1))
  assert.equal(a.pixels.length, textureHeight * textureWidth * 4)
  assert.ok(a.targets[5].z > b.targets[5].z + 0.07)
  assert.ok(a.locks.volume > b.locks.volume)
  const center = textureWidth * textureHeight * 2 + textureWidth * 2
  assert.ok(a.pixels[center - 272] < a.pixels[center + 272])
  assert.equal(a.pixels[center + 3], 255)
  for (const key of ['mesh', 'pixel', 'image', 'confidence', 'yaw']) assert.ok(!(key in a))
})

test('M9 photo heads allow local edits on the animated rig, return to rest and release maps and attachments', (t) => {
  const studio = loadStudio(new Set())
  t.after(() => studio.dispose())
  const surface = synth()
  const value = {
    ...appearanceFor(1),
    ...fit,
    portrait: surface.id,
    headwear: 'bow',
    earrings: 'pearl',
  }
  const figure = new EmployeeFigure(studio, 1, value, undefined, surface)
  const head = figure.faceAnchor
  const face = head.getObjectByName('portrait-skin'),
    hair = head.getObjectByName('portrait-hair')
  assert.ok(hair.geometry.getIndex().count > 2000)
  assert.equal(face.material.map.image.data, surface.pixels)
  assert.equal(head.geometry.drawRange.count, 0)
  const p = face.geometry.attributes.position
  const before = p.array.slice()
  figure.sculpt({ eyeL: { size: 73, tilt: 40 }, mouth: { y: 45 } })
  assert.notDeepEqual(p.array, before)
  figure.sculpt(undefined, { ...neutral, tip: 72, chin: -82, length: 60, jaw: 100 })
  assert.notDeepEqual(p.array, before)
  assert.ok(p.array.every(Number.isFinite))
  figure.sculpt()
  assert.deepEqual(p.array, before)
  figure.pose(0.06, 0.4, 1, false, false, true)
  assert.ok(figure.standing)
  figure.pose(0.06, 0.6, 0, true, true, true)
  assert.ok(figure.seated)
  assert.equal(face.parent, head)
  let released = 0
  for (const obj of [face.geometry, face.material.map, hair.geometry, hair.material.map])
    obj.addEventListener('dispose', () => released++)
  figure.dispose()
  assert.equal(released, 4)
  assert.equal(head.userData.targets, undefined)
})

test('M9 missing or mismatched surfaces render the original model', async (t) => {
  const studio = loadStudio(new Set())
  t.after(() => studio.dispose())
  const a = { ...appearanceFor(3), portrait: 'd'.repeat(32) }
  for (const draft of [synth(), undefined]) {
    const figure = new EmployeeFigure(studio, 1, a, undefined, draft)
    await Promise.resolve()
    assert.notEqual(figure.faceAnchor.geometry.drawRange.count, 0)
    assert.equal(figure.faceAnchor.getObjectByName('portrait-skin'), undefined)
    figure.dispose()
  }
})
