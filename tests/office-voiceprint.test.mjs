import { test } from 'node:test'
import assert from 'node:assert/strict'
import { load } from './load.mjs'
import { speech } from '../backend/dist/modules/speech/controller.js'
import { SpeechService } from '../backend/dist/modules/speech/service.js'
import { delivery } from '../backend/dist/modules/speech/delivery.js'
import { reference, spectrum, resample } from '../backend/dist/modules/speech/spectrum.js'
import { decodeTone } from '../backend/dist/modules/speech/openvoice.js'

const base = 'frontend/modules/office/application/'
const { appearanceFor, validAppearance } = await load('shared/domain/office/appearance.ts')
const { makeCompany, backup, restore } = await load('shared/domain/office/model.ts')
const { encodeReference } = await load(base + 'voiceImport.ts')
const { alignment } = await load(base + 'showroom/phonemes.ts')
const { Performance } = await load(base + 'showroom/performance.ts')
const { contour, acoustics, moodFor } = await load(base + 'showroom/prosody.ts')
const { MeetingSpeech } = await load(base + 'showroom/meetingSpeech.ts')
const id = 'abcd'.repeat(8)
test('M1 voiceprint is an optional opaque local reference and cannot be carried by a backup or injected via restore', () => {
  const c = makeCompany('声音样本', true)
  const look = { ...appearanceFor(0), voice: 2, voiceprint: id }
  c.staff[0].appearance = look
  assert.ok(validAppearance(look))
  for (const voiceprint of [id + '0', true, undefined, '-', {}, 'A'.repeat(32)])
    assert.equal(validAppearance({ ...look, voiceprint }), false)
  const raw = backup(c)
  assert.doesNotMatch(raw, /voiceprint|embedding/)
  const imported = JSON.parse(raw)
  imported.company.staff[0].appearance.voiceprint = id
  const restored = restore(JSON.stringify(imported), [])
  assert.equal(restored.staff[0].appearance.voice, 2)
  assert.equal(restored.staff[0].appearance.voiceprint, undefined)
  assert.equal(look.voiceprint, id)
})
const clip = (wave) => ({
  length: wave.length,
  sampleRate: 22050,
  numberOfChannels: 1,
  getChannelData: () => wave,
})
const pcm = () =>
  encodeReference(
    clip(
      Float32Array.from(
        { length: 88200 },
        (_, i) => Math.sin(i * 0.043) * (0.4 + 0.26 * Math.cos(i * 0.003)),
      ),
    ),
  )
test('M9 bounded reference rejects quiet, invalid, short or overloaded audio and uses a periodic Hann FFT', () => {
  for (const n of [0, 1])
    assert.throws(() => encodeReference(clip(new Float32Array(88200).fill(n))))
  assert.throws(() => encodeReference(clip(new Float32Array(88199))))
  assert.throws(() => reference('bad'))
  assert.throws(() => reference(Buffer.alloc(176400).toString('base64')))
  assert.equal(reference(pcm()).length, 88200)
  const { frames, features } = spectrum(new Float32Array(1024).fill(1))
  assert.equal(frames, 4)
  assert.equal(features.length, 513 * 4)
  assert.equal(features[0], 512)
  assert.equal(features[1], 256)
  assert.ok(features[2] < 0.002)
  assert.deepEqual([...resample(Float32Array.of(0, 1, 0), 1, 2, 4)], [0, 0.5, 1, 0.5])
})
test('M9 conversion requires consent to extract, checks finite features and keeps the decoder sample count', async () => {
  const block = Buffer.alloc(1024)
  block.writeFloatLE(0.09)
  const embedding = block.toString('base64')
  for (const n of [NaN, Infinity, 500]) {
    block.writeFloatLE(n)
    assert.throws(() => decodeTone(block.toString('base64')))
  }
  const signal = new AbortController().signal
  let speed,
    conversions = 0
  const service = new SpeechService(
    async () => async (_, v, rate) => {
      speed = rate
      return { samples: new Float32Array(1800), phones: ['', 'a', ''], ticks: [1, 1, 1] }
    },
    async () => ({
      extract: async () => embedding,
      convert: async (samples, vector) => {
        assert.deepEqual(vector, decodeTone(embedding))
        conversions++
        return samples.fill(0.25)
      },
    }),
  )
  const req = (x) => speech(x, signal, service)
  const data = { op: 'extract', consent: true, pcm: pcm() }
  for (const bad of [
    { ...data, consent: 1 },
    { ...data, consent: false },
    { ...data, url: 'x' },
    { text: '测试', voice: 2, embedding: 'x' },
  ])
    assert.throws(() => req(bad))
  assert.deepEqual(await req(data), { embedding })
  const text = '谢谢大家！'
  const base = await req({ text, voice: 2 })
  assert.equal(conversions, 0)
  const result = await req({ text, voice: 2, embedding })
  assert.equal(speed, delivery(text).speed)
  assert.equal(result.mood, '欣喜')
  assert.equal(conversions, 1)
  assert.equal(result.pcm.length, base.pcm.length)
  assert.notEqual(result.pcm, base.pcm)
})
test('M9 prosody matches content, accounts for negation and maps pitch contours back to samples', () => {
  for (const [text, mood] of [
    ['欢迎大家', '欣喜'],
    ['没问题。', '陈述'],
    ['请注意风险', '提醒'],
    ['辛苦了', '安抚'],
    ['预算够吗？', '询问'],
    ['重点是交付', '强调'],
  ]) {
    assert.equal(delivery(text).mood, mood)
    const samples = Float32Array.from({ length: 48000 }, (_, i) => (i / 48000) * 0.5)
    const offset = contour(samples, mood)
    assert.equal(offset(0), 0)
    assert.equal(offset(48000), 48000)
    assert.ok(offset(11000) < offset(12000))
    if (mood === '询问') assert.ok(Math.abs(samples[offset(12000)] - 0.125) < 0.00002)
  }
  assert.equal(moodFor('__proto__'), '陈述')
})
test('M9 actual PCM gates silence, refines a release, locks sealed lips and drives independent facial and body cues', () => {
  const wave = new Float32Array(24000)
  wave.fill(0.24, 6240, 13680)
  const track = alignment(['', 'p', 'a', ''], [6, 4, 20, 10], wave.length, {
    wave,
    mood: '欣喜',
    offset: (x) => x,
  })
  assert.equal(track.sequence[2].start, 6240)
  assert.equal(track.at(6220).pose.open, 0)
  assert.ok(track.at(7200).pose.open > 0.8)
  assert.equal(track.at(16000).pose.open, 0)
  assert.equal(track.at(24000).pose.open, 0)
  const actor = new Performance(1)
  const mouth = track.at(7200).pose
  const happy = { ...actor.step(0.3, 0.3, false, false, true, { mouth, aligned: true }) }
  assert.ok(happy.reach > 0 && happy.spread > 0 && happy.smile > 0.7)
  assert.equal(happy.open, mouth.open)
  const serious = acoustics(wave, '提醒').frame(7200).cue
  const next = actor.step(0.6, 0.3, false, false, true, {
    mouth: { ...mouth, cue: serious },
    aligned: true,
  })
  assert.ok(next.smile < 0 && next.brow < 0 && next.spread < happy.spread)
  assert.ok(
    actor.step(0.9, 0.3, false, false, true, {
      expression: '微笑',
      mouth: { ...mouth, cue: serious },
    }).smile > 0.8,
  )
})
test('M16 meeting speech and prefetch separate two employees sharing a base voice', () => {
  const events = []
  const audio = {
    read: () => ({ enabled: true }),
    session: 1,
    stop() {},
    caption: () => true,
    speak(name, text, voice, key) {
      events.push(['speak', voice, key])
      return { caption: () => text, sample: () => ({ open: 0.3 }) }
    },
    prepare(text, voice, key) {
      events.push(['next', voice, key])
    },
  }
  const room = new MeetingSpeech(audio)
  const staff = [
    { id: 'a', appearance: { voice: 1, voiceprint: id } },
    { id: 'b', appearance: { voice: 1 } },
  ]
  room.demo({ staff }, ['a', 'b'])
  assert.equal(room.step(0.1, 'demo', ['a', 'b'], () => true, false).by, 'a')
  assert.deepEqual(events, [
    ['speak', 1, id],
    ['next', 1, undefined],
  ])
})
