import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setTimeout as wait } from 'node:timers/promises'
import { syllable } from '../backend/dist/modules/speech/mandarin.js'
import { Recognition } from '../backend/dist/modules/speech/recognition.js'
import { speech } from '../backend/dist/modules/speech/controller.js'
import { load } from './load.mjs'
const app = 'frontend/modules/office/application/'
const { SpeechGate, block, resemblesPlayback } = await load(app + 'conversation/gate.ts')
const { takeFloor, focus, releaseFloor, directionFor } = await load(app + 'conversation/focus.ts')
const { Performance } = await load(app + 'showroom/performance.ts')
const { MeetingSpeech } = await load(app + 'showroom/meetingSpeech.ts')
const pcm = Buffer.alloc(block * 8).toString('base64')
const packet = { op: 'listen', stream: 'a'.repeat(32), pcm, part: 0, final: false }
const signal = new AbortController().signal
const engine = async () => () => {
  let count = 0
  return (samples, final) => {
    count += samples.length
    return String(count) + (final ? '。' : '')
  }
}
test('M9 live packets are bounded, ordered and isolated, and a released utterance cannot resume', async () => {
  let loads = 0
  const recognizer = new Recognition(async () => {
    loads++
    return engine()
  })
  const send = (payload) => speech(payload, signal, undefined, recognizer)
  assert.throws(() => send({ op: 'prepareListening', extra: 1 }))
  const warm = () => send({ op: 'prepareListening' })
  assert.deepEqual(await Promise.all([warm(), warm()]), [{ ready: true }, { ready: true }])
  assert.equal(loads, 1)
  for (const patch of [
    { part: 0.5 },
    { part: -1 },
    { part: 128 },
    { stream: 'bad' },
    { final: 1 },
    { name: 'extra' },
    { pcm: 'A'.repeat(21849) },
  ])
    assert.throws(() => send({ ...packet, ...patch }))
  await assert.rejects(send({ ...packet, pcm: 'abc' }))
  assert.equal((await send(packet)).text, '4096')
  const b = { ...packet, stream: 'b'.repeat(32) }
  assert.equal((await send(b)).text, '4096')
  assert.deepEqual(await send({ ...packet, part: 1, final: true }), {
    text: '8192。',
    part: 1,
    final: true,
  })
  await assert.rejects(send({ ...packet, part: 2 }))
  await send({ op: 'release', stream: b.stream })
  await assert.rejects(send({ ...b, part: 1 }))
  await send(packet)
  await assert.rejects(send({ ...packet, part: 2 }), /不连续/)
  await assert.rejects(send({ ...packet, part: 1 }))
})
test('M9 recognizer caps active channels and discards aborted, expired and broken loads', async () => {
  let loads = 0
  const r = new Recognition(async () => {
    if (++loads === 1) throw Error('path')
    return engine()
  }, 25)
  await assert.rejects(r.listen(packet, signal), /安装/)
  await assert.rejects(r.listen(packet, AbortSignal.abort()), { name: 'AbortError' })
  for (const k of 'abcd') await r.listen({ ...packet, stream: k.repeat(32) }, signal)
  await assert.rejects(r.listen({ ...packet, stream: 'e'.repeat(32) }, signal), /繁忙/)
  await wait(50)
  await assert.rejects(r.listen({ ...packet, part: 1 }, signal))
  assert.equal((await r.listen({ ...packet, final: true }, signal)).text, '4096。')
  assert.equal(loads, 2)
})
test('M9 speech gate preserves onset, suppresses isolated noise, ends once after a pause and bounds continuous speech', () => {
  let starts = 0,
    limits = 0
  const chunks = []
  const g = new SpeechGate({
    begin: () => starts++,
    push: (wave, final) => chunks.push([wave.length, final]),
    limit: () => limits++,
  })
  const quiet = new Float32Array(block),
    loud = Float32Array.from(quiet, (_, i) => 0.18 * Math.sin(i * 0.082))
  const feed = (n, frame, speaking = false) => {
    for (let i = 0; i < n; i++) g.accept(frame, speaking)
  }
  feed(8, quiet)
  feed(1, loud)
  feed(10, quiet)
  assert.equal(starts, 0)
  feed(2, loud, true)
  assert.equal(starts, 0)
  feed(3, loud, true)
  feed(9, quiet)
  assert.equal(starts, 1)
  assert.equal(chunks[0][0], 5 * block)
  assert.ok(!chunks.some(([, last]) => last))
  feed(1, quiet)
  g.finish()
  assert.equal(chunks.filter(([, last]) => last).length, 1)
  feed(366, loud)
  assert.equal(limits, 1)
  assert.equal(g.active, false)
  assert.ok(resemblesPlayback('你好欢迎你', '你好，欢迎你。'))
  assert.ok(!resemblesPlayback('等一下我有新问题', '现在讨论下一步。'))
})
test('M9 listening moves the head without speaking, private playback belongs to one actor and closing the old call cannot end a new call', () => {
  let closed = 0
  const active = {
    company: 'c',
    person: 'p',
    listeners: ['p'],
    hearing: true,
    thinking: false,
    level: 0.7,
    stop() {
      closed++
    },
  }
  takeFloor(active)
  assert.equal(directionFor('other', 'p'), undefined)
  assert.equal(directionFor('c', 'x'), undefined)
  const actor = new Performance(0)
  const a = actor.step(0.6, 0.3, false, false, false, directionFor('c', 'p'))
  assert.ok(a.nod > 0.07 && a.brow > 0 && a.talk === 0 && a.open === 0)
  const next = {
    ...active,
    hearing: false,
    reply: { caption: () => '你好', sample: () => ({ open: 0.68, round: 0.1, wide: 0.2 }) },
  }
  takeFloor(next)
  assert.equal(closed, 1)
  releaseFloor(active)
  assert.equal(focus(), next)
  assert.equal(directionFor('c', 'p').mouth.open, 0.68)
  releaseFloor(next)
  assert.equal(directionFor('c', 'p'), undefined)
})
test('M16 interruption invalidates both audible and queued posts, fresh replies still play', () => {
  const audio = {
    session: 0,
    read: () => ({ enabled: true }),
    caption: () => true,
    stop() {},
    prepare() {},
    speak(name, line) {
      heard.push(line)
      return { caption: () => line, sample: () => ({ open: 0.4 }) }
    },
  }
  const heard = [],
    m = new MeetingSpeech(audio)
  const issue = { posts: [] }
  const c = {
    staff: [{ id: 'a', name: '甲', look: 0 }],
    m16: { meetings: [{ id: 'room', issues: [issue] }] },
  }
  const step = () => m.step(0.02, 'agenda/room', ['a'], () => true, false)
  m.sync(c, true)
  issue.posts.push({ by: 'a', text: '第一条' }, { by: 'a', text: '旧预取' })
  m.sync(c, false)
  step()
  audio.session++
  assert.equal(step(), undefined)
  issue.posts.push({ by: '', mode: 'ceo', text: '暂停' }, { by: 'a', text: '新答复' })
  m.sync(c, false)
  step()
  assert.deepEqual(heard, ['第一条', '新答复'])
})
test('M3 interjection while waiting preserves the issued ticket and does not authorize a second response', async () => {
  const m = await load('shared/domain/office/model.ts'),
    p = await load('shared/domain/collaboration/project.ts'),
    q = await load('frontend/modules/collaboration/application/team.ts')
  const c = m.makeCompany('受控语音测试', true)
  const room = (
    await q.prepare(
      c,
      {
        title: p.sampleTitle,
        goal: p.sampleGoal,
        due: '明天',
        limit: 2,
        ids: Object.fromEntries(p.roles.map((k, i) => [k, c.staff[i].id])),
        authorized: true,
        source: { id: m.uid(), name: '资料', text: p.sampleMaterial },
      },
      signal,
    )
  )(c)
  const request = p.askModel(
    room,
    10,
    { target: 'all', message: '今天有空吗', challenge: false },
    'mock',
  )
  p.interjectProject(room, 11, '补充意见')
  assert.equal(room.posts.at(-1).by, 'CEO')
  assert.equal(room.reply.id, request.id)
  assert.equal(room.round, 0)
  assert.throws(() => p.interjectProject(room, 12, '太'.repeat(261)))
  assert.equal(p.recordReply(c, room, request.id, 13, '好的', { input: 1, output: 2 }), true)
  assert.equal(room.round, 1)
})
test('M9 standalone wen, wei and you retain their vowel and tone tokens in spoken replies', () => {
  assert.deepEqual(['wen4', 'wei4', 'you3'].map(syllable), ['wə↘n', 'wei↘', 'jou↓'])
})
