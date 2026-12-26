import { test } from 'node:test'
import assert from 'node:assert/strict'
import { load } from './load.mjs'
import { speech } from '../backend/dist/modules/speech/controller.js'
import { syllable, transcribe } from '../backend/dist/modules/speech/mandarin.js'
import { encode, SpeechService } from '../backend/dist/modules/speech/service.js'
import { exposeDurations, tokenIds } from '../backend/dist/modules/speech/kokoro.js'

const path = 'frontend/modules/office/application/showroom/'
const { alignment, phrases, voiceFor } = await load(path + 'phonemes.ts')
const { MeetingSpeech } = await load(path + 'meetingSpeech.ts')
const { Performance } = await load(path + 'performance.ts')
const { appearanceFor, validAppearance } = await load('shared/domain/office/appearance.ts')

test('M1 voice selection is optional, bounded and saved separately for each appearance', () => {
  const old = appearanceFor(0)
  assert.ok(validAppearance(old))
  assert.equal(Object.hasOwn(old, 'voice'), false)
  for (let voice = 0; voice < 8; voice++) {
    const next = JSON.parse(JSON.stringify({ ...old, voice }))
    assert.ok(validAppearance(next))
    assert.equal(voiceFor(3, next.voice), voice)
  }
  assert.notEqual(voiceFor(1), voiceFor(2))
  for (const voice of [-1, 0.4, 8, null, '3', true, undefined])
    assert.equal(validAppearance({ ...old, voice }), false)
})
test('M9 Mandarin transcription positions tones and aspirants, retains punctuation and separates phrases', () => {
  assert.deepEqual(['bei3', 'jing1', 'qiu2', 'yu3', 'shi4', 'chuan1', 'nv3', 'ma5'].map(syllable), [
    'pei↓',
    'ʨi→ŋ',
    'ʨʰjou↗',
    'y↓',
    'ʂɨ↘',
    'ꭧʰwa→n',
    'ny↓',
    'ma',
  ])
  assert.equal(
    transcribe('明天。', () => ['ming2', 'tian1']),
    'mi↗ŋtʰjɛ→n.',
  )
  const s = '明天我们准备开会，讨论今年需要完成的事情。我们十点到会议室。'
  const parts = phrases(s)
  assert.equal(parts.join(''), s)
  assert.ok(parts.length >= 2 && parts.every((p) => p.length <= 36))
})
test('M9 alignment uses exact sample boundaries, closure, anticipation and a separate pose per speaker', () => {
  const track = alignment(['', 'p', 'ʰ', 'a', '↘', 'i', 'u', ''], [1, 1, 1, 2, 2, 2, 2, 1], 7200)
  assert.equal(track.at(599).label, '停顿')
  assert.equal(track.at(600).symbol, 'pʰ')
  assert.equal(track.at(1799).pose.open, 0)
  assert.equal(track.at(1800).label, '开口')
  assert.ok(track.at(4199).pose.wide > 0.8)
  assert.equal(track.at(4200).label, '展唇')
  assert.equal(track.at(5400).label, '撮唇')
  assert.equal(track.at(6600).label, '停顿')
  assert.equal(track.at(7200).pose.open, 0)
  const p = new Performance(1)
  const step = (n) =>
    p.step(n / 24000, 0.033, false, false, true, { aligned: true, mouth: track.at(n).pose })
  assert.equal(step(2000).open, 0.97)
  assert.equal(step(900).open, 0)
  assert.throws(() => alignment(['', 'a', ''], [1, 1, 1], 1801))
  assert.throws(() => alignment(['', 'a', ''], [1, 0, 2], 1800))
})
const result = () => ({ samples: new Float32Array(1800), phones: ['', 'a', ''], ticks: [1, 1, 1] })
test('M9 voice gateway validates shape, clamps PCM and refuses an unknown model or a drifting clock', async () => {
  const abort = new AbortController()
  const engine = new SpeechService(async () => async () => result())
  const req = (v) => speech(v, abort.signal, engine)
  for (const v of [
    { voice: 8, text: '测试' },
    { voice: 0, text: '谢'.repeat(49) },
    { voice: 0, text: '测试', url: 'extra' },
    { voice: 3, text: ' ' },
    {},
  ])
    assert.throws(() => req(v))
  const answer = await req({ voice: 3, text: '测试' })
  assert.equal(answer.rate, 24000)
  assert.equal(Buffer.from(answer.pcm, 'base64').length, 3600)
  const data = result()
  data.samples[0] = 2
  assert.equal(Buffer.from(encode(data).pcm, 'base64').readInt16LE(0), 32767)
  assert.throws(() => encode({ ...result(), ticks: [1, 1, 2] }))
  assert.throws(() => exposeDurations(Buffer.alloc(20)))
})
test('M9 local inference is serialized, capped, cancellable and recovers after a missing model', async () => {
  let finish,
    attempt = 0,
    calls = 0
  const block = new Promise((r) => {
    finish = r
  })
  const service = new SpeechService(async () => {
    if (++attempt === 1) throw Error('private path')
    return async () => {
      calls++
      await block
      return result()
    }
  })
  const a = new AbortController(),
    b = new AbortController()
  await assert.rejects(service.render('一句', 0, a.signal), /本机语音模型/)
  const first = service.render('一句', 0, a.signal)
  const cancelled = service.render('二句', 0, b.signal)
  const next = service.render('三句', 0, a.signal),
    last = service.render('四句', 0, a.signal)
  await assert.rejects(service.render('五句', 0, a.signal), /繁忙/)
  b.abort()
  finish()
  await assert.rejects(cancelled, { name: 'AbortError' })
  await Promise.all([first, next, last])
  assert.equal(calls, 3)
  assert.equal(attempt, 2)
})
test('M16 new contributions queue in order, wait for the speaker, respect saved voices, mute, CEO and room changes', () => {
  const heard = []
  let live, prepared
  const audio = {
    read: () => ({ enabled: true }),
    session: 0,
    stop() {
      live = undefined
    },
    prepare(text) {
      prepared = text
    },
    speak(name, text, voice) {
      heard.push([name, text, voice])
      return (live = { sample: () => ({ open: 0.4 }), caption: () => text })
    },
    caption: (p) => p === live,
  }
  const speech = new MeetingSpeech(audio)
  const issue = { posts: [{ by: 'x', text: '历史' }] }
  const c = {
    staff: [
      { id: 'x', name: '小可', look: 0, appearance: { voice: 6 } },
      { id: 'y', name: '小鹿', look: 1 },
    ],
    m16: { meetings: [{ id: 'one', issues: [issue] }] },
  }
  const step = (ready = true) => speech.step(0.1, 'agenda/one', ['x', 'y'], () => ready, false)
  speech.sync(c, true)
  assert.equal(step(), undefined)
  issue.posts.push({ by: 'x', text: '提案' }, { by: 'y', text: '回应' })
  speech.sync(c, false)
  assert.equal(step(false), undefined)
  assert.equal(heard.length, 0)
  assert.equal(step().by, 'x')
  assert.equal(prepared, '回应')
  assert.deepEqual(heard, [['小可', '提案', 6]])
  live = undefined
  step()
  assert.equal(step().by, 'y')
  assert.deepEqual(heard.at(-1), ['小鹿', '回应', 1])
  issue.posts.push({ by: 'CEO', mode: 'ceo', text: '暂停' })
  speech.sync(c, false)
  assert.equal(step(), undefined)
  assert.equal(live, undefined)
  issue.posts.push({ by: 'x', text: '不要重播' })
  speech.sync(c, false)
  audio.session++
  step()
  assert.equal(heard.length, 2)
  speech.sync(c, true)
  assert.equal(step(), undefined)
})

test('M9 every Mandarin onset and final maps to model tokens including san in the time of day', () => {
  const input =
    'ba pa ma fa da ta na la ga ka ha ji qi xi zhi chi shi ri zi ci si san a ai an ang ao e ei en eng er ê i ia ian iang iao ie in ing iong iu o ong ou u ua uai uan uang ui un uo ueng ü üe üan ün m n ng'.split(
      ' ',
    )
  for (const py of input) {
    const line = syllable(py + '1')
    assert.ok(line, py)
    const ids = tokenIds([...line])
    assert.ok(
      ids.every((id) => id > 0n),
      py,
    )
  }
  assert.deepEqual(Array.from(tokenIds([...syllable('san1')])), [61n, 43n, 171n, 56n])
  assert.throws(() => tokenIds(['%']))
})
