import { pendingWork } from './office-work.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { load } from './load.mjs'
import { execute } from '../backend/dist/generated/worker.js'
import { openDuty } from '../backend/dist/modules/workforce/application/duty.js'
import { config } from '../backend/dist/http/gateway.js'

const [m, p, team, profile, work, plan, { WorkQueue }, { settle }, life] = await Promise.all(
  ['shared/domain/office/model.ts', 'shared/domain/office/people.ts', 'shared/domain/employees/supervision.ts', 'shared/domain/employees/agent.ts', 'shared/domain/platform/work.ts', 'shared/domain/employees/plan.ts', 'frontend/modules/employees/application/tasks.ts', 'frontend/modules/platform/application/dispatch.ts', 'frontend/modules/office/application/life.ts'].map((f) =>
    load(f),
  ),
)

function setup() {
  const c = m.makeCompany('测试托管', true)
  const lead = c.staff[1]
  let saved = { active: c.id, companies: [c] }
  const current = () => saved.companies[0]
  const order = {
    owner: lead.id,
    engine: 'extract',
    authorized: true,
    delegation: { lead: p.member(lead), pool: team.candidates(c, lead) },
    source: { name: '本机原始附件.md', id: 'source', text: work.sampleText },
    prompt: plan.missionExample,
  }
  const tickets = []
  const store = {
    read: () => saved,
    save(s) {
      saved = s
    },
    submit(s, ticket) {
      tickets.push(ticket)
      saved = s
    },
    notify() {},
  }
  const queue = new WorkQueue()
  function start(a = order, retry) {
    queue.start(store, a, retry)
    return tickets.at(-1)
  }
  return { c, current, lead, order, queue, store, tickets, start }
}
const run = (job) => execute(job, new AbortController().signal)
const answer = (assignments) => ({
  body: JSON.stringify({ name: 'assign_team', arguments: { assignments } }),
  usage: { input: 5, output: 8 },
})
test('M11 eligibility requires leadership, idle time and scoped tools, and consent cannot outlive the roster', () => {
  const { c, lead, start, order, tickets } = setup()
  assert.deepEqual(
    team.supervisors(c).map((s) => s.name),
    ['林夏'],
  )
  assert.deepEqual(
    order.delegation.pool.map((x) => x.relation),
    ['partner', 'direct', 'partner'],
  )
  assert.throws(() => start({ ...order, authorized: false }), /授权/)
  assert.throws(() => start({ ...order, prompt: '去喝咖啡' }), /目标/)
  assert.throws(() => start({ ...order, plan: plan.recommend(c, ['facts']) }), /托管/)
  lead.agent = { ...profile.defaults(), tools: ['build_brief'] }
  assert.equal(team.supervisors(c).length, 0)
  assert.throws(() => start(), /主管/)
  lead.agent = profile.defaults()
  c.staff[2].agent = { ...profile.defaults(), tools: ['plan_team'] }
  assert.equal(team.candidates(c, lead).length, 2)
  assert.throws(() => start(), /变化/)
  delete c.staff[2].agent
  c.staff[2].boss = ''
  assert.throws(() => start(), /变化/)
  c.staff[2].boss = lead.id
  m.addTask(c, c.staff[3].id, '设计进行中', Date.now())
  pendingWork(c.tasks[0])
  assert.throws(() => start(), /变化/)
  assert.equal(tickets.length, 0)
})
test('M11 local execution reserves the whole selected pool, then releases unused candidates without credit', async () => {
  const { start, current, order } = setup()
  const ticket = start({ ...order, prompt: '只需要要点，不要标题' })
  assert.equal(ticket.kind, 'delegate')
  assert.equal(plan.available(current()).length, 0)
  const old = m.restore(m.backup(current()), [])
  assert.equal(old.tasks[0].state, 'stopped')
  const result = await run(ticket)
  assert.equal(result.output.plan.parts.length, 1)
  assert.equal(result.output.plan.parts[0].member.name, '阿言')
  assert.match(result.output.body, /第 2 行/)
  assert.doesNotMatch(result.output.body, /公开引语|林夏负责/)
  settle(current(), ticket, Date.now(), result)
  const task = current().tasks[0]
  assert.equal(plan.available(current()).length, 4)
  assert.match(team.supervisorReport(task).detail, /1 个部门/)
  m.transition(current(), task, 'accept', Date.now())
  const restored = m.restore(m.backup(current()), [])
  assert.deepEqual(
    restored.staff.map((s) => p.career(restored, s.id).total),
    [0, 1, 1, 0],
  )
  assert.ok(!JSON.stringify(restored).includes('# 小满工作室选题会记录'))
})
test('M11 cancel and retry only admit a single current receipt, even when the lead changes', async () => {
  const { start, current, order, queue } = setup()
  const first = start(),
    result = await run(first)
  const id = first.target
  queue.stop(current(), current().tasks[0])
  assert.equal(plan.available(current()).length, 4)
  const lead = current().staff[0]
  lead.grade = '主管'
  const next = start(
    {
      ...order,
      owner: lead.id,
      delegation: { lead: p.member(lead), pool: team.candidates(current(), lead) },
    },
    id,
  )
  settle(current(), first, Date.now(), result)
  assert.equal(current().tasks[0].state, 'doing')
  const done = await run(next)
  settle(current(), next, Date.now(), done)
  const record = m.backup(current())
  settle(current(), next, Date.now(), done)
  assert.equal(m.backup(current()), record)
  const t = current().tasks[0]
  assert.equal(t.owner, lead.id)
  assert.equal(t.round, 2)
  assert.equal(t.state, 'review')
  assert.ok(!!m.restore(record, []))
})
test('M11 model sees no attachment or named roster, cannot dispatch to unknown workers or invent tools', async () => {
  const { start } = setup()
  const job = { ...start(), engine: 'model' }
  const invoke = (r) =>
    execute(job, new AbortController().signal, {
      generate: async (data) => {
        assert.equal(data.planning, true)
        assert.doesNotMatch(JSON.stringify(data), /林夏|小满|阿言|阿禾|本机原始附件|首篇文章/)
        return r
      },
    })
  const a = { kind: 'facts', candidate: 2 }
  await assert.rejects(invoke(answer([a])), /遗漏/)
  job.prompt = '整理要点'
  const accepted = await invoke(answer([a]))
  assert.equal(accepted.output.plan.parts[0].member.name, '阿言')
  for (const invalid of [
    [],
    [a, a],
    [{ ...a, candidate: 4 }],
    [{ ...a, candidate: 1.2 }],
    [{ ...a, id: 'other' }],
    [{ ...a, kind: 'publish' }],
    [{ ...a, kind: 'constructor' }],
  ]) {
    await assert.rejects(invoke(answer(invalid)), /格式|交付项/)
  }
  await assert.rejects(invoke({ body: '{"name":"draft_markdown","arguments":{}}' }), /分工工具/)
  job.profile.model = null
  await assert.rejects(invoke(answer([a])), /仅允许本地/)
})
test('M11 forged team plans and backups cannot substitute another employee or duplicate a candidate', async () => {
  const { order, start, current } = setup()
  order.delegation.pool = order.delegation.pool.filter((p) => p.relation === 'direct')
  const ticket = start()
  const result = await run(ticket)
  const stranger = p.member(current().staff[0])
  const forged = structuredClone(result)
  forged.output.plan.parts[0].member = stranger
  settle(current(), ticket, 11, forged)
  assert.equal(current().tasks[0].state, 'failed')
  assert.equal(current().tasks[0].work.body, undefined)
  const retry = start(order, ticket.target)
  settle(current(), retry, 12, await run(retry))
  const copy = () => JSON.parse(m.backup(current()))
  assert.equal(m.restore(JSON.stringify(copy()), []).tasks[0].state, 'review')
  for (const tamper of [
    (w) => w.delegation.pool.push(w.delegation.pool[0]),
    (w) => (w.delegation.pool[0].scores.facts = 99),
    (w) => (w.delegation.pool[0].relation = 'partner'),
    (w) => (w.delegation.pool[0].member.id = 'absent'),
    (w) => (w.plan.parts[0].member = stranger),
    (w) => delete w.plan,
  ]) {
    const bad = copy()
    tamper(bad.company.tasks[0].work)
    assert.throws(() => m.restore(JSON.stringify(bad), []), /存档/)
  }
})
test('M11 the duty service validates scope before spending and never sends documents on a bad assignment', () => {
  const { start, c } = setup()
  const ticket = { ...start(), engine: 'model', name: 'demo' }
  const db = openDuty({ path: ':memory:', settings: config({ CONSORS_MODEL: 'demo' }) })
  const cmd = { client: 'a'.repeat(48), company: c.id, action: 'submit' }
  try {
    for (const tamper of [
      (j) => (j.delegation.pool = []),
      (j) => (j.delegation.lead.id = 'other'),
      (j) => (j.profile.tools = []),
      (j) => (j.plan = {}),
      (j) => delete j.profile,
      (j) => (j.scope.task = 'wrong'),
    ]) {
      const bad = structuredClone(ticket)
      tamper(bad)
      assert.throws(() => db.request({ ...cmd, ticket: bad }), { name: 'DutyError' })
    }
    const s = db.request({ ...cmd, ticket })
    assert.equal(s.jobs.length, 1)
    assert.equal(s.jobs[0].status, 'budget')
    assert.equal(s.totals.used, 0)
    assert.doesNotMatch(JSON.stringify(s), /首篇文章|小满工作室/)
  } finally {
    db.close()
  }
})
test('M11 missing evidence is reported in person by the correct supervisor, and accepting or cancelling ends the visit', async () => {
  const { start, current, order, queue } = setup()
  const ticket = start({ ...order, source: { ...order.source, text: '周一已发布。' } })
  settle(current(), ticket, Date.now(), await run(ticket))
  const c = current(),
    t = c.tasks[0]
  assert.equal(t.state, 'blocked')
  const actors = new Map(
    c.staff.map((s) => [
      s.id,
      { root: { position: c.items.find((i) => i.id === s.seat) }, path: [], target: '' },
    ]),
  )
  assert.match(life.startVisit(c, actors, 'brief', 0, '', ticket.id).names, /林夏/)
  const a = actors.get(t.owner)
  a.path = []
  assert.equal(life.finished(a.trip, actors, c, 1), false)
  assert.match(life.speech(a.trip, c, 2).line, /行动清单.*风险排查/)
  queue.stop(c, t)
  assert.equal(life.finished(a.trip, actors, c, 3), true)
  assert.equal(life.speech(a.trip, c, 4), undefined)
  assert.equal(m.restore(m.backup(c), []).tasks[0].state, 'stopped')
})

test('A29 model planning respects an explicitly excluded deliverable, even with the correct roster', async () => {
  const { start } = setup()
  const job = { ...start(), engine: 'model', prompt: '整理要点，不要标题' }
  const invoke = (prompt) =>
    execute({ ...job, prompt }, new AbortController().signal, {
      generate: async () =>
        answer([
          { kind: 'facts', candidate: 2 },
          { kind: 'titles', candidate: 3 },
        ]),
    })
  await assert.rejects(invoke(job.prompt), /排除/)
  const changed = await invoke('先不要标题，改为整理要点和标题')
  assert.equal(changed.output.plan.parts.length, 2)
})
