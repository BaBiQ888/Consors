import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setImmediate as tick } from 'node:timers/promises'
import { call, fixture, people, replies, settings } from './work-order-fixture.mjs'

const source = '内测通知：周五开馆。\n最终确认：限额 28 人。'
const date = { part: '日期', to: 'he', text: '请核对开馆日。' }
const seats = { part: '名额', to: 'yan', text: '请确认预约上限。' }
const alternative = '建议请已查过日期的同事复核确认行。'

function order(id, count = 2, limit = 8) {
  const employees = people.slice(0, count)
  return {
    op: 'submit',
    id,
    approved: true,
    owner: 'lin',
    engine: 'model',
    goal: '请核对开放日通知。',
    source,
    limit,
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

// Exercise the actual tool catalogue, codec, scheduling, session and ledger
// boundaries. Only the provider response is controlled by the test.
function controlled(t, choose, calls = 24) {
  const seen = []
  const f = fixture(t, async (_, { body, signal }) => {
    const request = JSON.parse(body)
    const input = JSON.parse(request.messages.at(-1).content)
    const tools = request.tools.map((e) => e.function.name)
    const received = input.history.find((e) => e.type === 'received')
    const accepted = input.history.some((e) => e.type === 'answer' && e.decision === 'accept')
    const view = { ...input, tools, received, accepted }
    seen.push(view)
    return choose(view, signal)
  })
  f.ledger({ action: 'limit', target: '', calls, usd: null })
  return { ...f, seen }
}

const invite = (requests, base = 0, reason = '需要确认开放日安排。') =>
  call('invite_work', { base, requests, reason })
const respond = ({ version }, decision = 'accept', text = '可以核对。') =>
  call('respond_invite', { version, decision, text })
const finish = (text) => call('finish', { text })
const help = (text) => call('help', { text })
const done = (tasks) => tasks[0]?.phase === 'done'
const blocked = (tasks) => tasks[0]?.phase === 'help'

test('M82 并发邀请按另案改派，重启只接续争议项，保留已完成回信和同一会话', async (t) => {
  const first = Promise.withResolvers()
  const second = Promise.withResolvers()
  const f = controlled(
    t,
    async ({ history, received, accepted, workState }) => {
      if (received) {
        if (!accepted) {
          if (received.version === 1 && received.part === seats.part) {
            await second.promise
            return respond(received, 'counter', alternative)
          }
          await first.promise
          return respond(received)
        }
        const evidence = history.find((e) => e.name === 'read_source')
        if (!evidence) return call('read_source')
        const line = evidence.text
          .split('\n')
          .find((s) => s.includes(received.part === date.part ? '开馆' : '限额'))
        return line ? finish(line) : help('缺少通知原句。')
      }
      if (!history.length) return call('inspect_team')
      if (!workState.invitations?.version) {
        const members = JSON.parse(history.at(-1).text)
        const ready = members.filter((m) => m.available)
        const requests = [date, seats].filter((r) => ready.some((m) => m.id === r.to))
        return requests.length === 2 ? invite(requests) : help('未找到两位可核对的同事。')
      }
      const answers = history.filter((e) => e.type === 'reply')
      const issue = answers.find((e) => e.decision === 'counter')
      const checked = answers.find((e) => e.part === date.part && e.outcome === 'done')
      if (checked && issue?.text.includes(alternative))
        return invite(
          [{ part: issue.part, to: checked.peer, text: '请另查最终确认行。' }],
          workState.invitations.version,
          '采纳建议，仅复核名额。',
        )
      if (answers.length === 2 && answers.every((e) => e.outcome === 'done'))
        return finish(answers.map((e) => e.text).join('\n'))
      return help('分项未明确，请确认。')
    },
    11,
  )

  const job = order('notice', 3, 11)
  let release
  try {
    await f.request(job)
    await f.read((tasks) => tasks.filter((q) => q.phase === 'thinking').length === 2)
    assert.equal(f.seen[0].tools.includes('inspect_team'), true)
    assert.equal(f.seen[1].tools.includes('invite_work'), true)
    first.resolve()
    const partial = await f.read((tasks) => replies(tasks[0]).length === 1)
    assert.equal(partial.tasks[0].phase, 'waiting')
    assert.equal(replies(partial.tasks[0])[0].part, date.part)
    assert.equal(partial.tasks.find((q) => q.owner === 'yan').phase, 'thinking')
    release = f.gate('he')
    second.resolve()
    const mid = await f.read((tasks) => tasks.length === 4)
    const [parent, original, disputed, replacement] = mid.tasks
    assert.equal(parent.phase, 'waiting')
    assert.equal(original.phase, 'done')
    assert.equal(disputed.result, alternative)
    assert.equal(replacement.phase, 'queued')
    assert.equal(replacement.owner, original.owner)
    assert.equal(replacement.history[0].version, 2)
    assert.equal(replacement.history[0].part, seats.part)
    const status = (await f.request({ op: 'workStatus' })).items
    assert.equal(status.find((row) => row.id === disputed.id).state, 'history')
    assert.equal(status.find((row) => row.id === original.id).state, 'done')
    f.close()
  } finally {
    first.resolve()
    second.resolve()
    await release?.()
  }
  f.open()
  const { tasks, sessions } = await f.read(done)
  const [parent, original, disputed, replacement] = tasks
  assert.equal(tasks.length, 4)
  assert.equal(sessions.length, 3)
  assert.equal(original.session, replacement.session)
  assert.equal(sessions.find((s) => s.owner === 'he').turns, 6)
  assert.equal(disputed.attempts, 1)
  assert.equal(parent.attempts, 4)
  assert.match(parent.result, /周五开馆/)
  assert.match(parent.result, /限额 28 人/)
  assert.deepEqual(
    replies(parent).map((e) => [e.version, e.peer, e.decision, e.outcome]),
    [
      [1, 'he', 'accept', 'done'],
      [1, 'yan', 'counter', 'help'],
      [2, 'he', 'accept', 'done'],
    ],
  )
  for (const child of tasks.slice(1)) {
    const received = child.history[0]
    const answer = child.history.find((e) => e.type === 'answer')
    const reply = replies(parent).find(
      (e) => e.peer === child.owner && e.version === received.version,
    )
    const sent = parent.history.find(
      (e) => e.type === 'sent' && e.peer === child.owner && e.version === received.version,
    )
    assert.equal(received.peer, parent.owner)
    assert.equal(sent.call, received.call)
    assert.equal(answer.call, sent.call)
    assert.equal(reply.call, sent.call)
    assert.equal(reply.part, received.part)
  }
  const offers = f.seen.filter((v) => v.received && !v.accepted)
  assert.equal(offers.length, 3)
  for (const view of offers) {
    assert.deepEqual([...view.tools].sort(), ['help', 'respond_invite'])
    assert.doesNotMatch(JSON.stringify(view), /内测通知|限额 28 人/)
    assert.ok(
      !JSON.stringify(view).includes(view.received.part === date.part ? seats.text : date.text),
    )
  }
  const last = f.seen.at(-1)
  assert.equal(last.workState.invitations.done, 2)
  assert.equal(last.workState.invitations.blocked, 0)
  assert.ok(!JSON.stringify(last).includes(alternative))
  assert.equal(last.history.filter((e) => e.type === 'reply').length, 2)
  assert.deepEqual((await f.request(job)).tasks, tasks)
  assert.equal(f.seen.length, 11)
  assert.equal(f.ledger().totals.used, 11)
})

function declined(t, force) {
  return controlled(t, ({ received, history }) => {
    if (received) return respond(received, 'decline', '授权范围不包括核对该日期。')
    if (!history.length) return invite([date])
    if (history.some((e) => e.type === 'reply' && e.decision === 'decline'))
      return force ? finish('未经核对的日期') : help('请补发授权或更换核对人。')
    return help('未收到有效回信。')
  })
}

test('M82 同事拒绝后可主动升级求助，不会自动换人或重派', async (t) => {
  const f = declined(t, false)
  await f.request(order('decline'))
  const { tasks } = await f.read(blocked)
  assert.equal(tasks.length, 2)
  assert.equal(tasks[0].result, '请补发授权或更换核对人。')
  assert.equal(replies(tasks[0])[0].decision, 'decline')
  assert.equal(tasks[1].phase, 'help')
  assert.equal(f.ledger().totals.used, 3)
})

test('M82 未解决邀请阻止负责人强行交稿，未核实的正文不保存', async (t) => {
  const f = declined(t, true)
  await f.request(order('premature'))
  const { tasks } = await f.read(blocked)
  assert.match(tasks[0].result, /日期.*无法交稿/)
  assert.doesNotMatch(JSON.stringify(tasks), /未经核对的日期/)
  assert.equal(tasks[0].deliveryVersion, undefined)
  assert.equal(f.ledger().totals.used, 3)
})

test('M82 接受前的纯文本不能充当交付，也不能获得本单原文', async (t) => {
  const f = controlled(t, ({ received, history }) => {
    if (!received) return history.length ? help('缺少有效结果。') : invite([date])
    return Response.json({
      choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: '虚假核对结论' } }],
      usage: { prompt_tokens: 7, completion_tokens: 4 },
    })
  })
  await f.request(order('without-answer'))
  const { tasks } = await f.read(blocked)
  assert.equal(tasks[1].phase, 'help')
  assert.equal(
    tasks[1].history.some((e) => e.type === 'answer'),
    false,
  )
  assert.equal(replies(tasks[0])[0].outcome, 'help')
  assert.doesNotMatch(JSON.stringify(tasks), /虚假核对结论/)
  assert.doesNotMatch(JSON.stringify(f.seen[1]), /内测通知/)
})

test('M82 接受后撤权中止在途模型，迟到结果不唤醒负责人，核账不重发', async (t) => {
  const late = Promise.withResolvers()
  let signal
  const f = controlled(t, (view, active) => {
    if (!view.received) return invite([date])
    if (!view.accepted) return respond(view.received)
    signal = active
    return late.promise
  })
  try {
    await f.request(order('withdraw'))
    await f.read((tasks) => tasks[1]?.phase === 'thinking' && !!signal)
    await f.request({ op: 'restrict', people: [], permits: [] })
    assert.equal(signal.aborted, true)
  } finally {
    late.resolve(finish('失效的迟到回信'))
  }
  await tick()
  f.close()
  f.open()
  const { tasks } = await f.request()
  assert.equal(tasks[0].phase, 'stopped')
  assert.equal(tasks[1].phase, 'uncertain')
  assert.equal(tasks[1].usage.unknown, 1)
  assert.equal(replies(tasks[0]).length, 0)
  assert.doesNotMatch(JSON.stringify(tasks), /失效的迟到回信/)
  const end = await f.request({
    op: 'resolve',
    id: tasks[1].id,
    call: tasks[1].pending.id,
    approved: true,
  })
  assert.equal(end.tasks[1].phase, 'stopped')
  assert.equal(f.seen.length, 3)
  assert.equal(f.ledger().totals.used, 3)
})

test('M82 两项目同时邀请同一人，决策串行，材料、回执和项目额度分别核对', async (t) => {
  const pending = Promise.withResolvers()
  const f = controlled(
    t,
    async ({ history, received, accepted }) => {
      if (received) {
        if (!accepted) {
          await pending.promise
          return respond(received)
        }
        const read = history.find((e) => e.name === 'read_source')
        return read ? finish(read.text) : call('read_source')
      }
      const answer = history.find((e) => e.type === 'reply')
      return answer ? finish(answer.text) : invite([date])
    },
    10,
  )
  const project = (id, source, calls) => {
    f.ledger({ action: 'limit', target: id, calls, usd: null })
    return {
      ...order('notice-' + id, 2, 5),
      source,
      origin: { kind: 'chat', id, version: 'f'.repeat(64) },
    }
  }
  const north = project('north', '北馆周二开放。', 4)
  const south = project('south', '南馆周四开放。', 5)
  try {
    await Promise.all([f.request(north), f.request(south)])
    const queued = await f.read(
      (tasks) =>
        tasks.filter((q) => q.phase === 'waiting').length === 2 &&
        tasks.some((q) => q.owner === 'he' && q.phase === 'thinking'),
    )
    assert.equal(queued.tasks.filter((q) => q.owner === 'he' && q.phase === 'queued').length, 1)
    assert.equal(f.seen.filter((v) => v.received).length, 1)
  } finally {
    pending.resolve()
  }
  const { tasks, sessions } = await f.read(
    (tasks) =>
      tasks.find((q) => q.id === north.id)?.phase === 'help' &&
      tasks.find((q) => q.id === south.id)?.phase === 'done',
  )
  assert.equal(tasks.length, 4)
  assert.equal(sessions.length, 2)
  assert.equal(sessions.find((s) => s.owner === 'he').turns, 6)
  const peers = tasks.filter((q) => q.owner === 'he')
  assert.equal(peers[0].session, peers[1].session)
  assert.notEqual(peers[0].history[0].call, peers[1].history[0].call)
  for (const job of [north, south]) {
    const child = peers.find((q) => q.root === job.id)
    const [reply] = replies(tasks.find((q) => q.id === job.id))
    assert.equal(child.result, '〔第 1 行〕' + job.source)
    assert.equal(reply.text, child.result)
    assert.equal(reply.call, child.history[0].call)
  }
  for (const view of f.seen) {
    const body = JSON.stringify(view)
    assert.ok(!body.includes(north.source) || !body.includes(south.source))
  }
  const ledger = f.ledger()
  assert.equal(ledger.jobs.filter((j) => j.target === 'north').length, 4)
  assert.equal(ledger.jobs.filter((j) => j.target === 'south').length, 5)
  assert.equal(ledger.totals.used, 9)
  assert.equal(f.seen.length, 9)
})

test('M82 受邀人接单后可发起独立邀请，循环请求被拒后依据错误观察换人', async (t) => {
  const f = controlled(t, ({ received, accepted, history }) => {
    if (received && !accepted) return respond(received)
    const answer = history.find((e) => e.type === 'reply')
    if (answer) return finish(answer.text)
    if (!received) return invite([date])
    if (received.peer === 'he') return finish('查验完毕。')
    const rejected = history.some((e) => e.type === 'error' && e.name === 'invite_work')
    return invite([{ part: '交叉复核', text: '请独立复核通知。', to: rejected ? 'yan' : 'lin' }])
  })
  await f.request(order('chain', 3, 8))
  const { tasks } = await f.read(done)
  assert.equal(tasks.length, 3)
  const [root, peer, reviewer] = tasks
  assert.equal(reviewer.owner, 'yan')
  assert.equal(reviewer.parent, peer.id)
  assert.equal(peer.history.filter((e) => e.type === 'error').length, 1)
  assert.equal(peer.history.filter((e) => e.type === 'sent').length, 1)
  assert.equal(replies(peer)[0].peer, 'yan')
  assert.equal(replies(root)[0].peer, 'he')
  assert.equal(replies(peer)[0].version, 1)
  assert.equal(replies(root)[0].version, 1)
  assert.notEqual(replies(peer)[0].call, replies(root)[0].call)
  assert.equal(root.result, '查验完毕。')
  assert.equal(f.ledger().totals.used, 8)
})
