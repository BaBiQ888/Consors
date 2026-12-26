import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { setTimeout as delay } from 'node:timers/promises'
import { DatabaseSync } from 'node:sqlite'
import { load } from './load.mjs'
import { config } from '../backend/dist/http/gateway.js'
import { openDuty } from '../backend/dist/modules/workforce/application/duty.js'
import { execute } from '../backend/dist/generated/worker.js'
import { openEmployeeRepository } from '../backend/dist/modules/employees/application/recovery.js'
import { createSessions, spaceOf } from '../backend/dist/modules/employees/application/sessions.js'

const settings = config({ CONSORS_MODEL: 'test' })
const client = 'a'.repeat(48)
const reply = (content = '# 交付稿\n\n正文已经修改。') =>
  Response.json({
    choices: [{ message: { content } }],
    usage: { prompt_tokens: 2, completion_tokens: 3 },
  })
const ticket = (id, owner, engine = 'extract') => ({
  id,
  kind: 'private',
  target: id,
  engine,
  name: settings.model,
  role: '编辑',
  scope: { company: 'office', owner, task: id, source: 'doc' },
  prompt: '核对交付时间',
  source: { id: 'doc', name: '资料.md', text: '# 项目资料\n\n原文仅限任务' + id },
})
async function until(fn) {
  for (let i = 0; i < 400; i++) {
    const value = fn()
    if (value) return value
    await delay(5)
  }
  assert.fail('等待后台状态超时')
}
async function disk(t) {
  const dir = await mkdtemp(join(tmpdir(), 'duty-sessions-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  return join(dir, 'runs.sqlite')
}
function office(t, opts = {}, company = 'office') {
  const store = openEmployeeRepository(':memory:')
  const sessions = createSessions(store.sessionStore)
  const space = spaceOf(JSON.stringify([client, company]))
  function open() {
    return openDuty({
      path: ':memory:',
      settings,
      transport: () => reply(),
      prices: [1, 1],
      sessions,
      ...opts,
    })
  }
  let db = open()
  t.after(() => {
    db.close()
    sessions.close()
    store.close()
  })
  const request = (data = {}) => db.request({ action: 'sync', client, company, ...data })
  const job = (id) => request({ pending: [id] }).jobs.find((r) => r.id === id)
  return {
    request,
    job,
    sessions,
    space,
    member: (owner) => sessions.get(space, owner),
    submit: (job) => request({ action: 'submit', ticket: job }),
    limit: (calls) => request({ action: 'limit', target: '', calls, usd: null }),
    done: (id) => until(() => job(id)?.status === 'done' && job(id)),
    prefer(owner, preference) {
      if (!sessions.get(space, owner)) store.sessionStore.advance(space, owner, 'agent')
      const people = store.sessionStore.list(space)
      people.find((p) => p.owner === owner).preference = preference
      store.sessionStore.save(space, people)
    },
    restart(whileClosed) {
      db.close()
      whileClosed?.()
      db = open()
    },
  }
}

test('值班只领取四个阶段，跳过同人积压，停止和失败后继续，迟到结果不覆盖取消', async (t) => {
  const gates = new Map(['a0', 'b', 'c', 'd', 'e'].map((id) => [id, Promise.withResolvers()]))
  const starts = []
  let live = 0,
    peak = 0
  const q = office(t, {
    worker: async (j) => {
      starts.push(j.id)
      peak = Math.max(peak, ++live)
      try {
        if (j.id === 'a1') throw Error('模拟失败')
        await gates.get(j.id)?.promise
        return { output: { body: '完成' } }
      } finally {
        live--
      }
    },
  })
  for (let i = 0; i < 12; i++) q.submit(ticket('a' + i, 'a'))
  for (const id of ['b', 'c', 'd', 'e']) q.submit(ticket(id, id))
  await until(() => starts.length === 4)
  assert.deepEqual(starts, ['a0', 'b', 'c', 'd'])
  assert.equal(q.job('a1').status, 'queued')
  assert.equal(q.job('e').status, 'queued')
  q.request({ action: 'stop', id: 'b' })
  gates.get('b').resolve()
  await until(() => starts.includes('e'))
  for (const gate of gates.values()) gate.resolve()
  await q.done('a11')
  assert.equal(q.job('b').status, 'cancelled')
  assert.equal(q.job('b').result, undefined)
  assert.equal(q.job('a1').status, 'failed')
  assert.equal(q.member('a').turns, 12)
  assert.equal(peak, 4)
  assert.deepEqual(q.sessions.stats(), { active: 0, waiting: 0 })
})

test('私聊、会议与项目返工共用员工会话，同号员工跨客户端独立，原文和偏好不会串单', async (t) => {
  const sent = []
  const q = office(t, {
    transport(_, init) {
      sent.push(JSON.parse(init.body).messages)
      return reply()
    },
  })
  q.prefer('a', '工作偏好只用短句')
  const session = q.member('a')
  q.limit(3)
  q.submit({
    ...ticket('chat', 'a', 'model'),
    sessionPreference: '伪造偏好',
    preferenceDigest: 'fake',
  })
  q.submit({ ...ticket('meeting', 'a', 'model'), kind: 'reply' })
  q.submit({ ...ticket('edit', 'a', 'model'), kind: 'revision', feedback: { note: '调整正文' } })
  await q.done('edit')
  for (const [i, id] of ['chat', 'meeting', 'edit'].entries()) {
    const r = q.job(id)
    assert.equal(r.sessionId, session.id)
    assert.equal(r.sessionTurn, session.turns + i + 1)
    assert.match(sent[i][0].content, /工作偏好只用短句/)
    assert.doesNotMatch(JSON.stringify(sent[i]), /伪造偏好/)
    assert.match(sent[i].at(-1).content, new RegExp('原文仅限任务' + id))
  }
  assert.doesNotMatch(JSON.stringify(sent[1]), /原文仅限任务chat/)
  assert.doesNotMatch(JSON.stringify(q.member('a')), /原文仅限|交付稿|调整正文/)
  assert.doesNotMatch(JSON.stringify(q.request()), /工作偏好|preferenceDigest/)
  const other = (cmd) => q.request({ client: 'b'.repeat(48), ...cmd })
  other({ action: 'submit', ticket: ticket('chat', 'a') })
  const job = await until(() => other().jobs.find((r) => r.status === 'done'))
  assert.notEqual(job.sessionId, session.id)
  assert.equal(job.sessionTurn, 1)
})

test('跨入口占用四名员工时，第五人能先交稿，原单在释放后自动唤醒', async (t) => {
  const q = office(t)
  const gate = Promise.withResolvers()
  const busy = ['a', 'b', 'c', 'd']
  const holding = busy.map((owner) =>
    q.sessions.withLane({ space: q.space, owner }, () => gate.promise),
  )
  try {
    for (const owner of busy) q.submit(ticket('job-' + owner, owner))
    q.submit(ticket('free', 'e'))
    await q.done('free')
    for (const owner of busy) {
      assert.equal(q.job('job-' + owner).status, 'queued')
      assert.equal(q.member(owner), undefined)
    }
    assert.deepEqual(q.sessions.stats(), { active: 4, waiting: 0 })
  } finally {
    gate.resolve()
    await Promise.all(holding)
  }
  for (const owner of busy) assert.equal((await q.done('job-' + owner)).sessionTurn, 1)
})

test('等待外部员工时可取消，授权后偏好变更阻止发送且释放预算', async (t) => {
  let sent = 0
  const q = office(t, {
    transport() {
      sent++
      return reply()
    },
  })
  q.limit(3)
  q.prefer('a', '最初偏好')
  const gate = Promise.withResolvers()
  const outside = q.sessions.withLane({ space: q.space, owner: 'a' }, () => gate.promise)
  q.submit(ticket('cancel', 'a', 'model'))
  q.submit(ticket('stale', 'a', 'model'))
  q.submit(ticket('other', 'b', 'model'))
  await q.done('other')
  assert.ok(q.job('cancel').reserveUSD > q.job('other').reserveUSD)
  // The other entry owns the lane. Waiting work stays on disk, never claimed.
  assert.equal(q.sessions.stats().waiting, 0)
  assert.equal(q.job('cancel').status, 'queued')
  q.request({ action: 'stop', id: 'cancel' })
  assert.equal(q.job('stale').status, 'queued')
  q.prefer('a', '改过的偏好')
  gate.resolve()
  await outside
  await until(() => q.job('stale').status === 'failed')
  assert.match(q.job('stale').message, /偏好.*重新授权/)
  assert.equal(q.job('cancel').status, 'cancelled')
  assert.equal(q.request().totals.held, 0)
  assert.equal(sent, 1)
  assert.deepEqual(q.sessions.stats(), { active: 0, waiting: 0 })
})

test('旧授权缺少摘要，重启后不会自动附加后来确认的偏好', async (t) => {
  const path = await disk(t)
  let sent = 0
  const q = office(t, {
    path,
    transport() {
      sent++
      return reply()
    },
  })
  q.limit(2)
  q.submit(ticket('old', 'a', 'model'))
  q.submit(ticket('plain', 'b', 'model'))
  q.prefer('a', '后来确认')
  q.restart(() => {
    const db = new DatabaseSync(path)
    db.exec("UPDATE runs SET ticket=json_remove(ticket, '$.preferenceDigest')")
    db.close()
  })
  await q.done('plain')
  assert.equal(q.job('old').status, 'failed')
  assert.equal(sent, 1)
  assert.equal(q.request().totals.held, 0)
})

test('文章交接释放作者，等设计师空闲才进入封面会话，重启只补封面', async (t) => {
  const path = await disk(t)
  const busy = Promise.withResolvers()
  const delayedCover = Promise.withResolvers()
  let calls = 0,
    attempts = 0
  const q = office(t, {
    path,
    transport() {
      calls++
      return reply()
    },
    async worker(j, signal, options) {
      if (j.id === 'busy') await busy.promise
      if (options.written && ++attempts === 1) await delayedCover.promise
      return execute(j, signal, options)
    },
  })
  q.limit(1)
  q.submit(ticket('busy', 'designer'))
  q.submit({
    ...ticket('write', 'writer', 'model'),
    kind: 'article',
    target: 'doc',
    title: '交付稿',
    decision: { route: 'feature' },
    designer: { company: 'office', owner: 'designer', task: 'cover', source: 'write' },
  })
  q.submit(ticket('next', 'writer'))
  await q.done('next')
  assert.equal(q.job('write').status, 'queued')
  assert.equal(q.member('writer').turns, 2)
  assert.equal(q.member('designer').turns, 1)
  busy.resolve()
  await until(() => attempts === 1)
  q.restart()
  delayedCover.resolve()
  const r = await q.done('write')
  assert.equal(r.sessionId, q.member('writer').id)
  assert.equal(r.sessionTurn, 1)
  assert.equal(r.designerSessionId, q.member('designer').id)
  assert.equal(r.designerSessionTurn, 3)
  assert.equal(r.result.output.body, '交付稿')
  assert.equal(calls, 1)
  assert.equal(attempts, 2)
})

async function team() {
  const [{ makeCompany }, { sampleText }, { teamTicket }] = await Promise.all([
    load('shared/domain/office/model.ts'),
    load('shared/domain/platform/work.ts'),
    load('shared/domain/platform/backgroundTeams.ts'),
  ])
  const company = makeCompany('资料组', true)
  const [, lead, editor, designer] = company.staff
  const order = {
    lead: lead.id,
    pool: [editor.id, designer.id],
    goal: '核对行动与要点',
    engine: 'model',
    source: { id: 'notes', name: '选题.md', text: sampleText },
    authorized: true,
    allowSkills: false,
  }
  return {
    company,
    lead,
    editor,
    designer,
    submit: { action: 'team', operation: 'create', ticket: teamTicket(company, order) },
  }
}

test('M29 按规划、撰写、审核进入对应员工会话，排队重启和缓存回放不重复预留或计轮次', async (t) => {
  const { company, lead, editor, designer, submit } = await team()
  const path = await disk(t)
  const replies = [
    {
      steps: [
        { candidate: 1, task: '交稿', lines: [4], after: 0 },
        { candidate: 2, task: '封面', lines: [5], after: 0 },
      ],
    },
    { body: '周四交稿', lines: [4] },
    { body: '周四下午交封面', lines: [5] },
    { revise: 0, comment: '已核查', summary: '可交付' },
  ]
  const sent = []
  const q = office(
    t,
    {
      path,
      transport(_, init) {
        sent.push(JSON.parse(init.body).messages)
        return reply(JSON.stringify(replies.shift()))
      },
    },
    company.id,
  )
  q.prefer(editor.id, '编辑独有偏好')
  const gate = Promise.withResolvers()
  const outside = q.sessions.withLane({ space: q.space, owner: lead.id }, () => gate.promise)
  q.limit(2)
  q.request(submit)
  const queued = await until(() => q.request().jobs.find((r) => r.status === 'queued'))
  assert.deepEqual([q.request().totals.held, sent.length], [1, 0])
  q.restart()
  gate.resolve()
  await outside
  await until(() => q.request().teams?.[0].status === 'budget')
  assert.equal(q.request().totals.held, 0)
  assert.equal(q.request().jobs.find((r) => r.id === queued.id).status, 'done')
  assert.equal(q.member(lead.id).turns, 1)
  assert.equal(q.member(editor.id).turns, 2)
  assert.equal(q.member(designer.id), undefined)
  q.restart()
  q.limit(4)
  const waiting = q.request().jobs.find((r) => r.status === 'budget')
  q.request({ action: 'resume', id: waiting.id })
  const result = await until(() => q.request().teamDeliveries?.[0])
  assert.equal(result.run.status, 'review', result.run.message)
  assert.equal(result.run.calls, 4)
  assert.equal(sent.length, 4)
  assert.match(sent[1][0].content, /编辑独有偏好/)
  assert.doesNotMatch(JSON.stringify([sent[0], sent[2], sent[3]]), /编辑独有偏好/)
  assert.equal(q.member(lead.id).turns, 2)
  assert.equal(q.member(editor.id).turns, 2)
  assert.equal(q.member(designer.id).turns, 1)
  for (const r of q.request().jobs) {
    assert.equal(r.sessionId, q.member(r.owner).id)
    assert.equal(q.member(r.owner).lastKind, 'team')
    assert.ok(r.sessionTurn > 0)
  }
})

test('M29 等待会话期间取消或撤销偏好，释放已预留费用且不发送资料', async (t) => {
  for (const stop of [true, false]) {
    const { company, lead, submit } = await team()
    let sent = 0
    const q = office(
      t,
      {
        transport() {
          sent++
          return reply()
        },
      },
      company.id,
    )
    q.prefer(lead.id, '只写要点')
    const gate = Promise.withResolvers()
    const outside = q.sessions.withLane({ space: q.space, owner: lead.id }, () => gate.promise)
    q.limit(2)
    q.request(submit)
    await until(() => q.sessions.stats().waiting === 1)
    const job = q.request().jobs[0]
    assert.equal(job.reserved, true)
    if (stop) q.request({ action: 'stop', id: job.id })
    else q.prefer(lead.id, '')
    gate.resolve()
    await outside
    const result = await until(() => q.request().teamDeliveries?.[0])
    assert.equal(result.run.status, stop ? 'stopped' : 'failed')
    if (!stop) assert.match(result.run.message, /偏好.*重新授权/)
    assert.equal(q.job(job.id).status, 'cancelled')
    assert.equal(q.request().totals.held, 0)
    assert.equal(q.request().totals.used, 0)
    assert.equal(sent, 0)
    assert.deepEqual(q.sessions.stats(), { active: 0, waiting: 0 })
  }
})

test('M29 按容量领取团队，预算暂停让出名额，停止后继续处理下一组', async (t) => {
  const { company, submit } = await team()
  const signals = []
  const q = office(
    t,
    {
      transport(_, { signal }) {
        signals.push(signal)
        return new Promise((_, reject) => {
          signal.addEventListener('abort', () => reject(signal.reason), { once: true })
        })
      },
    },
    company.id,
  )
  const send = (letter, data) => q.request({ client: letter.repeat(48), ...data })
  const stop = (letter) => send(letter, { action: 'team', operation: 'stop', id: submit.ticket.id })
  send('a', submit)
  for (const letter of 'bcdef') {
    send(letter, { action: 'limit', target: '', calls: 4, usd: null })
    send(letter, submit)
  }
  await until(() => signals.length === 4 && send('a').teams?.[0]?.status === 'budget')
  assert.equal(q.sessions.stats().active, 4)
  assert.equal(send('f').jobs.length, 0)
  assert.equal(send('f').teams.length, 1)
  stop('b')
  await until(() => signals.length === 5)
  assert.equal(signals[0].aborted, true)
  assert.equal(send('f').jobs[0].status, 'calling')
  for (const letter of 'acdef') stop(letter)
  await until(() => q.sessions.stats().active === 0)
  assert.ok(signals.every((signal) => signal.aborted))
  assert.equal(send('a').teams, undefined)
  assert.equal(send('a').jobs[0].status, 'cancelled')
})
