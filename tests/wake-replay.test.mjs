import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { setImmediate as flush } from 'node:timers/promises'
import { call, fixture, people, settings } from './work-order-fixture.mjs'

function order(id, count = 1) {
  const employees = people.slice(0, count)
  return {
    op: 'submit',
    id,
    approved: true,
    owner: 'lin',
    engine: 'model',
    goal: '根据最终确认的开放日拟通知。',
    source: '日期待定。',
    limit: 8,
    employees,
    grants: [],
    routes: employees.map(({ id }) => ({
      owner: id,
      model: settings.model,
      alias: settings.model,
      destination: new URL(settings.endpoint).origin,
    })),
  }
}

const wait = (reason = '请提供最终开放日。') =>
  call('wait_for_event', { reason, timeoutSeconds: 30 })
const finish = (text) => call('finish', { text })
const listening = ([job]) => job?.phase === 'listening'
const evidence = (text) => ({ text, eventId: randomUUID() })
const command = ({ id, wake: { version, revision } }, mode, extra) =>
  ({ op: 'wake', mode, id, version, revision, approved: true, ...extra })

// Use the real directory, scheduler, SQLite store and budget ledger. The
// controlled model chooses its next tool from the observations it receives.
function draft({ observation }) {
  if (!observation) return wait()
  const day = observation.text.match(/周[一二三四五六日]/)?.[0]
  return day ? finish(day + '欢迎来馆。') : call('help', { text: '需确认开放日。' })
}

function office(t, choose = draft) {
  const seen = []
  const f = fixture(t, (_, { body }) => {
    const req = JSON.parse(body)
    const input = JSON.parse(req.messages.at(-1).content)
    const tools = req.tools.map((e) => e.function.name)
    const observation = input.history.findLast((e) => e.type === 'wake')
    const view = { ...input, tools, observation }
    seen.push(view)
    return choose(view)
  })
  f.ledger({ action: 'limit', target: '', calls: 12, usd: null })
  return { ...f, seen }
}

test('M84 静默期间同一证据重复投递只入队一次，重启后恢复原会话，只结算一个新回合', async (t) => {
  const f = office(t)
  await f.request(order('storm'))
  const first = await f.read(listening)
  const [job] = first.tasks
  assert.ok(f.seen[0].tools.includes('wait_for_event'))
  assert.equal(job.wake.kind, 'evidence')
  assert.equal(job.wake.expires - job.wake.since, 30000)
  assert.equal(first.wakeStats.waiting, 1)
  await f.request(command(job, 'quiet'))
  const [silent] = (await f.request()).tasks
  assert.equal(silent.wake.quiet, true)
  await assert.rejects(f.request(command(job, 'resume')))
  const send = command(silent, 'evidence', evidence('北馆周三开放。'))
  const acks = await Promise.all(Array.from({ length: 24 }, () => f.request(send)))
  assert.equal(acks.filter((ack) => ack.duplicate === false).length, 1)
  assert.equal(acks.filter((ack) => ack.duplicate === true).length, 23)
  for (const ack of acks) {
    assert.equal(ack.accepted, true)
    assert.equal(ack.version, job.wake.version)
    assert.equal(ack.mode, 'evidence')
    assert.equal(ack.tasks, undefined)
  }
  await flush()
  const queued = await f.request()
  assert.equal(queued.tasks[0].phase, 'queued')
  assert.equal(queued.wakeStats.quiet, 1)
  assert.ok(queued.tasks[0].wake.receivedAt >= job.wake.since)
  assert.ok(!JSON.stringify(queued).includes(send.text))
  assert.equal(f.ledger().totals.used, 1)
  f.close()
  f.open()
  await flush()
  const restored = await f.request()
  assert.deepEqual(restored.tasks[0].wake, queued.tasks[0].wake)
  assert.equal((await f.request(send)).duplicate, true)
  await assert.rejects(f.request({ ...send, text: '改为周四。' }))
  await assert.rejects(f.request(command(restored.tasks[0], 'evidence', evidence('另一份通知。'))))
  assert.equal((await f.request({ ifRevision: restored.revision })).unchanged, true)
  assert.equal(f.seen.length, 1)
  // Stop between admission and lane acquisition. Startup must recover the
  // pending claim automatically, even without any further user command.
  const release = f.gate('lin')
  try {
    await f.request(command(restored.tasks[0], 'resume'))
    await flush()
    const [ready] = (await f.request()).tasks
    assert.equal(ready.phase, 'queued')
    assert.equal(ready.wake.quiet, false)
    f.close()
  } finally {
    await release()
  }
  f.open()
  const { tasks: [done], sessions, wakeStats, revision } = await f.read(([job]) => job.phase === 'done')
  assert.equal((await f.request(send)).duplicate, true)
  assert.equal((await f.request({ ifRevision: revision })).unchanged, true)
  assert.equal(done.result, '周三欢迎来馆。')
  assert.ok(!JSON.stringify(done).includes(send.text))
  assert.ok(!JSON.stringify(done).includes(send.eventId))
  assert.equal(done.wake, undefined)
  assert.equal(done.lastWake.kind, 'evidence')
  assert.equal(wakeStats.lastDelayMs, done.lastWake.delayMs)
  assert.equal(wakeStats.queued, 0)
  assert.equal(wakeStats.quiet, 0)
  assert.equal(sessions.length, 1)
  assert.equal(sessions[0].id, job.session)
  assert.equal(sessions[0].turns, 2)
  assert.equal(f.seen.length, 2)
  assert.equal(f.seen[1].workState.last, 'wake')
  const input = JSON.stringify(f.seen[1])
  assert.ok(!input.includes(send.eventId) && !input.includes(send.version))
  assert.equal(f.ledger().totals.used, 2)
  assert.deepEqual(done.usage, { input: 14, output: 8, unknown: 0 })
})

test('M84 同人另一单可继续工作，新订阅拒绝上一版的乱序证据与控制指令', async (t) => {
  const f = office(t, ({ observation }) => {
    if (!observation) return wait()
    if (observation.text.includes('待复核')) return wait('请补充复核结论。')
    return draft({ observation })
  })
  await f.request(order('north'))
  const [north] = (await f.read(listening)).tasks
  await f.request(order('south'))
  const [, south] = (await f.read((jobs) => jobs.length === 2 && jobs.every((j) => j.wake))).tasks
  assert.equal(south.session, north.session)
  const old = command(north, 'evidence', evidence('北馆周二待复核。'))
  await assert.rejects(f.request({ ...old, id: south.id }))
  await f.request(old)
  const [next] = (await f.read(([job]) => job.phase === 'listening' && job.attempts === 2)).tasks
  assert.notEqual(next.wake.version, old.version)
  assert.equal(next.wake.reason, '请补充复核结论。')
  await assert.rejects(f.request(old))
  await assert.rejects(f.request({ ...old, ...evidence('北馆周五开放。') }))
  await assert.rejects(f.request(command(next, 'evidence', { eventId: old.eventId, text: old.text })))
  await assert.rejects(f.request(command(north, 'cancel')))
  await f.request(command(next, 'evidence', evidence('北馆周二开放。')))
  await f.request(command(south, 'evidence', evidence('南馆周四开放。')))
  const end = await f.read((jobs) => jobs.every((job) => job.phase === 'done'))
  assert.deepEqual(end.tasks.map((job) => job.result), ['周二欢迎来馆。', '周四欢迎来馆。'])
  assert.ok(f.seen.every(({ history }) => {
    const text = JSON.stringify(history)
    return !text.includes('周五') && !(text.includes('北馆') && text.includes('南馆'))
  }))
  assert.equal(end.sessions.length, 1)
  assert.equal(f.seen.length, 5)
  assert.equal(f.ledger().totals.used, 5)
})

test('M84 唤醒拒绝越权、跨空间及无效证据，排队时撤权在重启后仍有效', async (t) => {
  const f = office(t)
  await f.request(order('withdraw'))
  const before = await f.read(listening)
  const send = command(before.tasks[0], 'evidence', evidence('暂定周六。'))
  for (const patch of [
    { approved: false },
    { company: 'other' },
    { client: 'b'.repeat(48) },
    { revision: send.revision + 1 },
    { version: randomUUID() },
    { text: ' ' },
    { text: '长'.repeat(1201) },
  ]) await assert.rejects(f.request({ ...send, ...patch }))
  assert.equal((await f.request({ ifRevision: before.revision })).unchanged, true)
  const release = f.gate('lin')
  try {
    await f.request(send)
    await flush()
    assert.equal((await f.request()).tasks[0].phase, 'queued')
    await f.request({ op: 'restrict', people: [], permits: [] })
  } finally {
    await release()
  }
  f.close()
  f.open()
  await flush()
  const { tasks: [job] } = await f.request()
  assert.equal(job.phase, 'stopped')
  assert.equal(job.wake, undefined)
  assert.equal(f.seen.length, 1)
  assert.equal(f.ledger().totals.used, 1)
})

test('M84 受邀同事接手后等待证据，人工取消子项会停止整棵任务树', async (t) => {
  const f = office(t, ({ history }) => {
    const offer = history.find((e) => e.type === 'received')
    if (!offer)
      return call('invite_work', {
        base: 0,
        reason: '需要核实开放日。',
        requests: [{ part: '日期', to: 'he', text: '请核实日期。' }],
      })
    if (history.some((e) => e.type === 'answer')) return wait()
    return call('respond_invite', { version: offer.version, decision: 'accept', text: '我来核实。' })
  })
  await f.request(order('cancel', 2))
  const [parent, peer] = (await f.read((jobs) => jobs[1]?.phase === 'listening')).tasks
  assert.equal(parent.phase, 'waiting')
  assert.equal(peer.parent, parent.id)
  const ack = await f.request(command(peer, 'cancel'))
  assert.equal(ack.accepted, true)
  f.close()
  f.open()
  await flush()
  await assert.rejects(f.request(command(peer, 'evidence', evidence('迟到的日期。'))))
  const end = await f.request()
  assert.deepEqual(end.tasks.map((job) => job.phase), ['stopped', 'stopped'])
  assert.ok(end.tasks.every((job) => !job.wake))
  assert.equal(end.wakeStats.waiting, 0)
  assert.equal(f.ledger().totals.used, 3)
})

test('M84 静默收件后停机跨过截止时间，恢复只求助一次，过期恢复请求不执行', async (t) => {
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  const f = office(t)
  await f.request(order('expired'))
  const [job] = (await f.read(listening)).tasks
  await f.request(command(job, 'quiet'))
  const [silent] = (await f.request()).tasks
  await f.request(command(silent, 'evidence', evidence('过期安排不可用。')))
  const [queued] = (await f.request()).tasks
  f.close()
  now = queued.wake.expires
  f.open()
  await assert.rejects(f.request(command(queued, 'resume')))
  await f.read(([task]) => task.phase === 'help')
  f.close()
  f.open()
  await flush()
  const { tasks: [expired], wakeStats } = await f.request()
  assert.equal(expired.phase, 'help')
  assert.equal(expired.wake, undefined)
  assert.equal(expired.history.filter((e) => e.type === 'help').length, 1)
  assert.doesNotMatch(JSON.stringify(expired), /过期安排不可用/)
  assert.equal(wakeStats.queued, 0)
  assert.equal(f.seen.length, 1)
  assert.equal(f.ledger().totals.used, 1)
})

test('M84 领取后中断，迟到的模型结果与再次重启都不能重发或再次计费', async (t) => {
  const pending = Promise.withResolvers()
  const f = office(t, ({ observation }) => observation ? pending.promise : wait())
  try {
    await f.request(order('interrupted'))
    const [job] = (await f.read(listening)).tasks
    await f.request(command(job, 'evidence', evidence('周一开放。')))
    await f.read(([job]) => job.phase === 'thinking' && f.seen.length === 2)
    f.close()
    f.open()
  } finally {
    pending.resolve(finish('迟到的模型结论。'))
  }
  await flush()
  const [uncertain] = (await f.request()).tasks
  assert.equal(uncertain.phase, 'uncertain')
  assert.equal(uncertain.usage.unknown, 1)
  assert.equal(uncertain.wake, undefined)
  f.close()
  f.open()
  await flush()
  const [again] = (await f.request()).tasks
  assert.equal(again.phase, 'uncertain')
  assert.equal(again.pending.id, uncertain.pending.id)
  assert.deepEqual(again.usage, uncertain.usage)
  assert.doesNotMatch(JSON.stringify(again), /迟到的模型结论/)
  assert.equal(f.seen.length, 2)
  assert.equal(f.ledger().totals.used, 2)
})
