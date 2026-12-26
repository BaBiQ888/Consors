import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { DatabaseSync } from 'node:sqlite'
import { setTimeout as delay } from 'node:timers/promises'
import { config } from '../backend/dist/http/gateway.js'
import { execute } from '../backend/dist/generated/worker.js'
import { openDuty } from '../backend/dist/modules/workforce/application/duty.js'
import { createKernel } from '../backend/dist/modules/runtime/kernel.js'
import { createSessions, spaceOf } from '../backend/dist/modules/employees/application/sessions.js'
import { openEmployeeRepository } from '../backend/dist/modules/employees/application/recovery.js'
import { load } from './load.mjs'

const settings = config({ CONSORS_MODEL: 'fixture' })
const client = 'a'.repeat(48)
const ticket = (id, company = 'office', owner = 'writer') => ({
  id,
  kind: 'private',
  target: id,
  name: settings.model,
  engine: 'model',
  role: '编辑',
  prompt: '整理要点',
  source: { id: 'doc', name: '资料.md', text: '周五完成核对。' },
  scope: { company, owner, task: id, source: 'doc' },
})
const reply = () => Response.json({
  choices: [{ message: { content: '# 通知\n\n周五完成核对。' } }],
  usage: { prompt_tokens: 8, completion_tokens: 3 },
})
const limit = (calls, target = '', usd = null) => ({ action: 'limit', target, calls, usd })
const submit = (ticket) => ({ action: 'submit', ticket })
async function until(read) {
  for (let i = 0; i < 400; i++) {
    const value = read()
    if (value) return value
    await delay(5)
  }
  assert.fail('后台未到达预期状态')
}
function office(t, options = {}, company = 'office') {
  const store = openEmployeeRepository(':memory:')
  const sessions = createSessions(store.sessionStore)
  const space = spaceOf(JSON.stringify([client, company]))
  const base = createKernel(sessions)
  const turns = [], actions = [], accepted = [], recovered = []
  const kernel = {
    turn(input, run, guard) {
      turns.push(input)
      return base.turn(input, run, guard)
    },
    begin(input, observe, register) {
      const attempt = base.begin(input, observe, register)
      actions.push(input)
      return {
        ...attempt,
        accept(current) {
          const ok = attempt.accept(current)
          if (ok) accepted.push(current.call)
          return ok
        },
      }
    },
    recover(state) {
      const decision = base.recover(state)
      recovered.push(decision)
      return decision
    },
  }
  const db = openDuty({
    path: ':memory:', settings, sessions, kernel, prices: [1, 1], transport: reply, ...options,
  })
  t.after(() => {
    db.close()
    sessions.close()
    store.close()
  })
  const send = (data = {}) => db.request({ action: 'sync', company, client, ...data })
  const job = (id) => send({ view: 'receipt', pending: [id] }).jobs[0]
  return { send, job, db, space, sessions, turns, actions, accepted, recovered }
}

test('M80 值班出队复查项目额度，同员工等待期间其他员工能交付，恢复沿用原预留金额', async (t) => {
  const q = office(t)
  const gate = Promise.withResolvers()
  const busy = q.sessions.withLane({ space: q.space, owner: 'writer' }, () => gate.promise)
  q.send(limit(2))
  q.send(submit(ticket('queued')))
  const amount = q.job('queued').reserveUSD
  q.send(limit(1, 'queued', amount - 1))
  q.send(submit(ticket('other', 'office', 'editor')))
  await until(() => q.job('other').status === 'done')
  assert.equal(q.job('queued').status, 'queued')
  gate.resolve()
  await busy
  await until(() => q.job('queued').status === 'budget')
  assert.equal(q.sessions.get(q.space, 'writer'), undefined)
  assert.equal(q.send().totals.held, 0)
  q.send(limit(1, 'queued', amount))
  q.send({ action: 'resume', id: 'queued' })
  await until(() => q.job('queued').status === 'done')
  assert.equal(q.sessions.get(q.space, 'writer').turns, 1)
  assert.deepEqual(q.accepted, ['other', 'queued'])
  assert.equal(q.send().totals.used, 2)
  assert.ok(q.actions.every((x) => x.source === 'duty' && x.kind === 'model'))
})

test('M80 已取得决策位后限额降低，发送前再次检查，拒绝同号改稿并保留取消占位', async (t) => {
  const ready = Promise.withResolvers()
  const proceed = Promise.withResolvers()
  let calls = 0
  const q = office(t, {
    async worker(job, signal, options) {
      ready.resolve()
      await proceed.promise
      return execute(job, signal, options)
    },
    transport() {
      calls++
      return reply()
    },
  })
  q.send(limit(1))
  const job = ticket('work')
  const changed = { ...job, prompt: '改用另一份资料' }
  q.send(submit(job))
  await ready.promise
  assert.throws(() => q.send(submit(changed)), /授权资料已更改/)
  q.send(limit(0))
  proceed.resolve()
  await until(() => q.job(job.id).status === 'budget')
  assert.equal(calls, 0)
  assert.equal(q.send().totals.held, 0)
  q.send(limit(1))
  q.send({ action: 'resume', id: job.id })
  await until(() => q.job(job.id).status === 'done')
  q.send({ ack: [job.id] })
  q.send(submit(Object.fromEntries(Object.entries(job).reverse())))
  assert.throws(() => q.send(submit(changed)), /授权资料已更改/)
  assert.equal(q.job(job.id).result, undefined)
  assert.doesNotMatch(JSON.stringify(q.send()), /binding|revision|周五完成核对/)
  assert.equal(calls, 1)
  assert.deepEqual(q.accepted, [job.id])
  q.send({ action: 'stop', id: 'early' })
  q.send(submit(ticket('early')))
  assert.equal(q.job('early').status, 'cancelled')
})

test('M80 旧单恢复从授权快照补员工，已发未知原单和已清理历史单均不重发', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'consors-runtime-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const path = join(dir, 'duty.sqlite')
  const q = office(t, { path, transport: () => new Promise(() => {}) })
  q.send(limit(2))
  q.send(submit(ticket('sent')))
  await until(() => q.job('sent').status === 'calling')
  q.send(submit(ticket('waiting')))
  q.db.close()
  const db = new DatabaseSync(path)
  db.exec(`UPDATE runs SET binding=substr(binding,1,64);
    UPDATE runs SET receipt=json_remove(receipt,'$.owner') WHERE id='waiting'`)
  db.close()
  const restarted = office(t, { path })
  assert.equal(restarted.job('sent').status, 'uncertain')
  assert.throws(() => restarted.send(submit({ ...ticket('waiting'), prompt: '改稿' })), /更改/)
  await until(() => restarted.job('waiting').status === 'done')
  assert.equal(restarted.job('waiting').owner, 'writer')
  restarted.send(submit(ticket('sent')))
  restarted.send({ ack: ['waiting'] })
  restarted.send(submit(ticket('waiting')))
  assert.deepEqual(restarted.recovered.sort(), ['reconcile', 'resume'])
  assert.deepEqual(restarted.accepted, ['waiting'])
  assert.equal(restarted.send().totals.used, 2)
})

test('M80 团队等候时降额不占轮次，恢复发出后取消，拒绝两个方向的同号交付', async (t) => {
  const { makeCompany } = await load('shared/domain/office/model.ts')
  const { sampleText } = await load('shared/domain/platform/work.ts')
  const { teamTicket } = await load('shared/domain/platform/backgroundTeams.ts')
  const c = makeCompany('资料组', true)
  const [, lead, editor, designer] = c.staff
  const order = {
    lead: lead.id,
    pool: [editor.id, designer.id],
    goal: '核对行动与要点',
    engine: 'model',
    source: { id: 'notes', name: '选题.md', text: sampleText },
    authorized: true,
    allowSkills: false,
  }
  const team = teamTicket(c, order)
  const create = (ticket) => ({ action: 'team', operation: 'create', ticket })
  const response = Promise.withResolvers()
  const q = office(t, { transport: () => response.promise }, c.id)
  const gate = Promise.withResolvers()
  const busy = q.sessions.withLane({ space: q.space, owner: lead.id }, () => gate.promise)
  q.send(limit(1))
  q.send(create(team))
  await until(() => q.sessions.stats().waiting === 1)
  assert.throws(() => q.send(submit(ticket(team.id, c.id))), /已登记团队/)
  q.send(limit(0))
  gate.resolve()
  await busy
  await until(() => q.send().teams?.[0].status === 'budget')
  assert.equal(q.sessions.get(q.space, lead.id), undefined)
  assert.equal(q.send().totals.held, 0)
  const call = q.send().jobs[0]
  assert.throws(() => q.send(create({ ...team, id: call.id })), /已登记值班/)
  q.send(limit(1))
  q.send({ action: 'resume', id: call.id })
  await until(() => q.job(call.id).status === 'calling')
  assert.equal(q.turns.at(-1).kind, 'team')
  assert.equal(q.actions[0].id, team.id)
  assert.equal(q.actions[0].call, call.id)
  q.send({ action: 'stop', id: call.id })
  response.resolve(reply())
  await until(() => q.sessions.stats().active === 0)
  assert.equal(q.job(call.id).status, 'uncertain')
  assert.deepEqual(q.accepted, [])
  q.send({ ack: [team.id] })
  q.send(create(team))
  assert.throws(
    () => q.send(create({ ...team, order: { ...team.order, goal: '改稿' } })),
    /授权资料已更改/,
  )
  assert.equal(q.send().totals.used, 1)
})

test('M80 周期试跑复用首次活动快照，撤销后排队项不能再进入员工会话', async (t) => {
  const q = office(t, { clock: () => new Date(2026, 11, 19, 8).getTime() })
  const schedule = (operation, data) =>
    q.send({ action: 'schedule', id: 'daily', operation, ...data })
  schedule('create', {
    input: {
      title: '交接纪要',
      prompt: '提取时间',
      owner: 'writer',
      role: '编辑',
      authorized: true,
      engine: 'extract',
      cadence: 'daily',
      time: '09:00',
      weekday: 1,
      mode: 'activity',
      profile: { tools: ['build_brief'], model: null, system: '' },
    },
  })
  const first = schedule('preview', { run: 'first' }).jobs[0]
  await until(() => q.job(first.id).status === 'done')
  assert.equal(schedule('preview', { run: 'first' }).jobs.length, 1)
  const gate = Promise.withResolvers()
  const busy = q.sessions.withLane({ space: q.space, owner: 'writer' }, () => gate.promise)
  const second = schedule('preview', { run: 'second' }).jobs.find((r) => r.id !== first.id)
  schedule('revoke')
  gate.resolve()
  await busy
  assert.equal(q.job(second.id).status, 'cancelled')
  assert.deepEqual(q.turns.map((turn) => turn.id), [first.id])
  assert.equal(q.actions.length, 0)
  assert.equal(q.sessions.get(q.space, 'writer').turns, 1)
})
