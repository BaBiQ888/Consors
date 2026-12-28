import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { load } from './load.mjs'
const base = 'frontend/modules/office/application/'
const stage = base + 'showroom/'
const { Performance, blinkAt, silence, script } = await load(stage + 'performance.ts')
const { MeetingSpeech } = await load(stage + 'meetingSpeech.ts')
const { articulation } = await load(stage + 'voice.ts')
const { bandsOf, profiles, bandSize } = await load(base + 'photo/profiles.ts')
const { EmployeeFigure } = await load(stage + 'actor.ts')
const { loadStudio } = await load(stage + 'geometry.ts')
const { StudioMotion } = await load(stage + 'motion.ts')
const { appearanceFor, validAppearance } = await load('shared/domain/office/appearance.ts')
const { makeCompany, backup, restore } = await load('shared/domain/office/model.ts')

test('M1 optional body choice survives a round trip without audio, expression state or an implicit migration', () => {
  const c = makeCompany('动作试装', true)
  const a = appearanceFor(0)
  for (const style of ['natural', 'classic']) {
    c.staff[0].appearance = { ...a, bodyStyle: style }
    const raw = backup(c)
    assert.equal(restore(raw, []).staff[0].appearance.bodyStyle, style)
    assert.doesNotMatch(raw, /"(expression|recording|mouthCue|blink|profiles)":/)
  }
  for (const bodyStyle of ['unknown', {}, true, undefined, 0])
    assert.equal(validAppearance({ ...a, bodyStyle }), false)
  assert.ok(validAppearance(a))
  assert.equal(validAppearance({ ...a, blink: 1 }), false)
})

test('M9 eyelids close faster than they open and performance state does not leak between actors or paused frames', () => {
  assert.equal(blinkAt(1.45, 0), 0)
  assert.ok(blinkAt(1.53, 0) > 0.99)
  assert.ok(blinkAt(1.62, 0) > 0.45)
  assert.equal(blinkAt(1.72, 0), 0)
  assert.notEqual(blinkAt(1.53, 0), blinkAt(1.53, 1))
  const a = new Performance(0),
    b = new Performance(1)
  for (let i = 0; i < 15; i++) {
    a.step(i / 30, 1 / 30, false, false, true, {
      expression: '惊讶',
      mouth: { open: 0.9, round: 0.8, wide: 0 },
    })
    b.step(i / 30, 1 / 30, false, true, false, {})
  }
  assert.ok(a.state.brow > 0.9 && b.state.brow < 0)
  assert.ok(a.state.open > 0.85 && a.state.round > 0.75 && !b.state.talk)
  const current = { ...a.state }
  assert.deepEqual(a.step(14 / 30, 0, false, false, true, {}), current)
  a.step(2, 0.02, true, true, true, { expression: '惊讶' })
  assert.ok(Object.values(a.state).every((n) => n === 0))
})

test('M9 text phrasing separates stops and rounded vowels, microphone-free audio analysis gates silence and varies by spectrum', () => {
  const line = script('怕，我一')
  assert.equal(line.sample(0).open < 0.4, true)
  assert.deepEqual(line.sample(0.29), silence)
  assert.ok(line.sample(0.65).round > 0.9)
  assert.ok(line.sample(0.86).wide > 0.9)
  assert.deepEqual(line.sample(line.duration), silence)
  const data = new Float32Array(1024),
    bins = new Uint8Array(512)
  bins[6] = 225
  assert.deepEqual(articulation(data, bins, 44), silence)
  for (let i = 0; i < data.length; i++) data[i] = 0.21 * Math.sin(i * 0.11)
  const low = articulation(data, bins, 44)
  bins.fill(0)
  bins[49] = 225
  const high = articulation(data, bins, 44)
  assert.ok(low.round > 0.8 && high.wide > 0.8 && low.open > high.open)
})

test('M9 fitted edge sampling interpolates in UV space and legacy resources without profiles have bounded contours', () => {
  const measured = profiles((i) => [(i % 23) / 23, 0.1 + (i % 7) / 16])
  assert.equal(measured.length, bandSize * 3)
  assert.ok(measured.every((n) => n >= 0 && n <= 1))
  const target = { x: 0, y: 0.1 }
  const fallback = bandsOf({
    points: new Float32Array(73 * 89 * 3),
    targets: Array(6).fill(target),
    fit: { mouth: 'laugh' },
  })
  assert.equal(fallback.length, measured.length)
  assert.ok(fallback.every(Number.isFinite))
})

test('M9 natural limbs fit extreme clothing, ground contact, posture, keyboard and disposal without affecting classic actors', (t) => {
  const studio = loadStudio()
  t.after(() => studio.dispose())
  for (const [i, top] of ['shirt', 'knit', 'jacket', 'hoodie'].entries()) {
    const a = {
      ...appearanceFor(i),
      bodyStyle: 'natural',
      top,
      height: i % 2 ? 90 : 110,
      head: i % 2 ? 110 : 90,
      build: i % 2 ? 115 : 85,
      bottom: i % 2 ? 'skirt' : 'pants',
    }
    const f = new EmployeeFigure(studio, i, a)
    assert.ok(f.naturalBody && f.faceScale < 0.5)
    const limb = f.limbs[0]
    let freed = 0
    limb.shin.geometry.addEventListener('dispose', () => freed++)
    f.pose(0, 0, 0, false, false, true)
    f.root.updateMatrixWorld()
    const y = f.faceAnchor.matrixWorld.elements[13]
    assert.ok(y > 1.97 && y < 2.7)
    for (let frame = 0; frame < 90; frame++) {
      f.pose(1 / 30, frame / 30, frame < 21 ? 0.032 : 0, frame >= 21, frame > 49, false)
      f.root.updateMatrixWorld()
      f.root.traverse((n) => assert.ok(n.matrixWorld.elements.every(Number.isFinite)))
      for (const l of f.limbs) {
        assert.ok(l.sole.position.y >= -1e-7)
        if (frame > 21) assert.equal(l.sole.position.y, 0)
        if (frame > 72) {
          assert.ok(l.hand.position.y >= 1.05 && l.hand.position.y < 1.16)
          assert.ok(l.hand.position.z > 0.62 && l.hand.position.z < 0.71)
        }
      }
    }
    assert.ok(f.seated && f.keying > 0.95)
    const next = new EmployeeFigure(studio, i, { ...a, bodyStyle: 'classic' }, f)
    assert.equal(next.posture, 1)
    // Classic figurines frame their own, slightly smaller head.
    assert.ok(!next.naturalBody && next.faceScale > 0.8 && next.faceScale <= 1)
    f.dispose()
    next.dispose()
    assert.equal(freed, 1)
  }
})

test('M9 a live project animates the actual poster after arrival and never replays history or speaks for the CEO', () => {
  const cue = new MeetingSpeech(),
    room = {
      id: 'project',
      stage: 'meeting',
      posts: [{ by: 'editor', text: '原有发言' }],
      members: { editor: { id: 'alpha' }, lead: { id: 'beta' } },
    }
  const c = { projects: [room] }
  const next = () => cue.step(0.04, 'project/project', ['alpha', 'beta'], () => true, false)
  cue.sync(c, true)
  assert.equal(next(), undefined)
  room.posts.push({ by: 'lead', text: '大家好' })
  cue.sync(c, false)
  assert.equal(
    cue.step(0.1, 'project/project', ['alpha', 'beta'], () => false, false),
    undefined,
  )
  assert.equal(next().by, 'beta')
  assert.ok(next().mouth.open > 0)
  room.posts.push({ by: 'CEO', text: '好的' })
  cue.sync(c, false)
  assert.equal(next(), undefined)
})

test('M16 actual agenda speaker animates while others listen, including a shared template and an interruption', (t) => {
  const c = makeCompany('议题镜头', true)
  const studio = loadStudio()
  const m = new StudioMotion(
    studio,
    () => {},
    () => {},
  )
  const [first, second] = c.staff
  second.look = first.look
  m.sync(c)
  const issue = { posts: [] }
  c.m16 = { meetings: [{ id: 'call', members: [first, second], issues: [issue] }] }
  m.sync(c)
  const a = m.actors.get(first.id).figure,
    b = m.actors.get(second.id).figure
  t.after(() => {
    m.actors.forEach((actor) => actor.figure.dispose())
    studio.dispose()
  })
  const advance = (from, end) => {
    for (let i = from; i < end; i++) m.step(c, i / 30, 1 / 30, false)
  }
  advance(0, 235)
  assert.equal(a.faceAnchor.geometry, b.faceAnchor.geometry)
  assert.notEqual(a.faceAnchor.morphTargetInfluences, b.faceAnchor.morphTargetInfluences)
  issue.posts.push({ by: second.id, text: '大家好' })
  m.sync(c)
  advance(235, 240)
  assert.ok(a.faceAnchor.morphTargetInfluences[3] === 0)
  assert.ok(b.faceAnchor.morphTargetInfluences[3] > 0.3)
  issue.resolution = { note: '结束' }
  m.sync(c)
  advance(240, 260)
  assert.ok(b.faceAnchor.morphTargetInfluences[3] < 0.001)
})

test('M111 media policy permits local object URLs without granting external audio or network access', async () => {
  const page = await readFile('Consors.html', 'utf8')
  const desktop = JSON.parse(await readFile('desktop/tauri.conf.json', 'utf8'))
  for (const source of [page.split('</head>')[0], desktop.app.security.csp]) {
    assert.match(source, /media-src blob:;/)
    assert.match(source, /default-src 'none'/)
  }
  assert.ok(page.includes("connect-src 'none'"))
})
