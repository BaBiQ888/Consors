import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { setTimeout as delay } from 'node:timers/promises'
import { config, createHandler, gatewayPage } from '../backend/dist/http/gateway.js'
import { openDuty } from '../backend/dist/modules/workforce/application/duty.js'
import { load } from './load.mjs'
import { run, wait, html } from './browser-fixture.mjs'

const [model, work, agents, team, duty, routines, hr] = await Promise.all(
  ['shared/domain/office/model.ts', 'shared/domain/platform/work.ts', 'shared/domain/employees/agent.ts', 'shared/domain/platform/backgroundTeams.ts', 'frontend/modules/platform/application/duty.ts', 'shared/domain/projects/procedures.ts', 'shared/domain/office/talent.ts'].map((x) => load(x)),
)
const cfg = config({ CONSORS_MODEL: 'lead', CONSORS_MODELS: 'worker' })
const client = 'f'.repeat(48)
const plan = {
  steps: [
    { candidate: 1, task: '交稿', lines: [4], after: 0 },
    { candidate: 2, task: '封面', lines: [5], after: 0 },
  ],
}
const draft = { body: '周四交稿', lines: [4] }
const cover = { body: '周四下午交封面', lines: [5] }
const review = { revise: 0, comment: '已核查', summary: '可交付' }
function make(engine = 'model') {
  const c = model.makeCompany('远山工作室', true)
  const [, lead, editor, designer] = c.staff
  editor.agent = { ...agents.defaults(), model: 'worker', system: '明确时间' }
  const order = {
    lead: lead.id,
    pool: [editor.id, designer.id],
    goal: '核对行动与要点',
    engine,
    source: { id: 'notes', name: '选题.md', text: work.sampleText },
    authorized: true,
    allowSkills: false,
  }
  return { c, order, ticket: team.teamTicket(c, order), lead, editor }
}
const send = (db, c, cmd = {}) => db.request({ client, company: c.id, action: 'sync', ...cmd })
const create = (ticket) => ({ action: 'team', operation: 'create', ticket })
const act = (id, operation, props = {}) => ({ action: 'team', id, operation, ...props })
const limit = (calls, target = '', usd = null) => ({ action: 'limit', target, calls, usd })
const respond = (answer) =>
  Response.json({
    choices: [{ message: { content: JSON.stringify(answer) } }],
    usage: { prompt_tokens: 25, completion_tokens: 7 },
  })
const input = (init) => JSON.parse(JSON.parse(init.body).messages.at(-1).content)
async function until(fn) {
  for (let i = 0; i < 360; i++) {
    const value = fn()
    if (value) return value
    await delay(10)
  }
  assert.fail('No matching team receipt')
}
async function tempPath(t) {
  const dir = await mkdtemp(join(tmpdir(), 'consors-m29-'))
  t.after(() => rm(dir, { force: true, recursive: true }))
  return join(dir, 'team.sqlite')
}
function open(t, opts = {}) {
  const db = openDuty({
    path: ':memory:',
    settings: cfg,
    transport: () => assert.fail('Unexpected call'),
    ...opts,
  })
  t.after(() => db.close())
  return db
}

test('M29 · 本地团队关页交付，保持下单版本，拒绝外公司读取，回复与确认均幂等', async (t) => {
  const db = open(t)
  const { c, order, lead, editor } = make('extract')
  const ref = routines.saveRoutine(c, { dept: lead.dept, name: '核查', text: '行动\n要点' })
  const ticket = team.teamTicket(c, order, ref)
  assert.doesNotMatch(JSON.stringify(ticket), /明确时间/)
  for (const bad of [
    { ...ticket, company: 'other' },
    { ...ticket, order: { ...ticket.order, authorized: false } },
    { ...ticket, order: { ...ticket.order, lead: editor.id } },
    { ...ticket, profiles: ticket.profiles.map((p) => ({ ...p, tools: ['html'] })) },
    {
      ...ticket,
      profiles: ticket.profiles.map((p) => ({ ...p, profile: { ...p.profile, tools: [] } })),
    },
  ])
    assert.throws(() => send(db, c, create(bad)), { name: 'DutyError' })
  const first = send(db, c, create(ticket))
  duty.reconcile(c, first, [])
  assert.ok(c.duty.ledger.teams[0].members.includes(editor.id))
  assert.throws(() => hr.depart(c, editor.id, 'suspend', ''), /待办/)
  assert.throws(() => send(db, c, create({ ...ticket, id: 'other' })), /参与/)
  send(db, c, create(ticket))
  routines.saveRoutine(c, { dept: lead.dept, name: '核查', text: '行动\n要点\n背景' }, ref)
  const delivered = await until(() => send(db, c).teamDeliveries)
  assert.equal(delivered[0].run.status, 'review')
  assert.equal(send(db, c, { client: 'b'.repeat(48) }).teamDeliveries, undefined)
  assert.equal(send(db, c, { company: 'other' }).teamDeliveries, undefined)
  assert.equal(send(db, c).totals.used, 0)
  const snapshot = send(db, c)
  duty.reconcile(c, snapshot, [])
  duty.reconcile(c, snapshot, [])
  assert.deepEqual(c.duty.ack, [ticket.id])
  assert.equal(c.tasks.length, 1)
  assert.equal(c.m27.links[0].version, 1)
  assert.equal(c.m27.routines[0].versions.length, 2)
  assert.equal(c.duty.ledger.teamDeliveries, undefined)
  assert.equal(c.duty.ledger.teams, undefined)
  const ack = [ticket.id]
  duty.reconcile(c, send(db, c, { ack }), ack)
  assert.equal(send(db, c, create(ticket)).teamDeliveries, undefined)
  assert.deepEqual(c.duty.ack, [])
  assert.equal(model.restore(model.backup(c), []).tasks.length, 1)
})

test('M29 · A 和 B 并发，C 无需等待 B，退回 A 仅重做 A 与 C，实际用量逐次入账', async (t) => {
  const { c, ticket } = make()
  const startA = Promise.withResolvers(),
    startB = Promise.withResolvers()
  const list = []
  const jobs = { steps: [...plan.steps, { candidate: 1, task: '排期', lines: [4], after: 1 }] }
  let a = 0,
    b = 0,
    dep = 0,
    reviews = 0
  const db = open(t, {
    prices: [1, 2],
    transport: async (_, init) => {
      const { task, source } = input(init)
      list.push([JSON.parse(init.body).model, source])
      if (task.includes('规划')) return respond(jobs)
      if (task.includes('revise'))
        return respond(++reviews === 1 ? { ...review, revise: 1 } : review)
      if (source.startsWith('任务\n交稿')) {
        if (++a === 1) await startA.promise
        return respond(a === 1 ? draft : { ...draft, body: '修订后周五交稿' })
      }
      if (source.startsWith('任务\n封面')) {
        b++
        await startB.promise
        return respond(cover)
      }
      dep++
      return respond({ ...draft, body: '排期' + dep })
    },
  })
  const req = (cmd) => send(db, c, cmd)
  req(limit(10))
  req(create(ticket))
  await until(() => a === 1 && b === 1)
  assert.equal(dep, 0)
  assert.equal(req().jobs.filter((r) => r.status === 'calling').length, 2)
  assert.equal(req().totals.used, 3)
  startA.resolve()
  await until(() => dep === 1)
  assert.equal(reviews, 0)
  startB.resolve()
  const out = await until(() => req().teamDeliveries?.[0])
  assert.equal(out.run.status, 'review', out.run.message)
  assert.deepEqual([a, b, dep, reviews], [2, 1, 2, 2])
  assert.deepEqual(
    list.slice(0, 3).map(([name]) => name),
    ['lead', 'worker', 'lead'],
  )
  assert.doesNotMatch(list[1][1], /两版封面|书面同意/)
  assert.match(list.filter(([, x]) => x.startsWith('任务\n排期')).at(-1)[1], /修订后周五交稿/)
  assert.match(out.task.work.body, /修订后周五交稿/)
  assert.equal(req().totals.used, 8)
  assert.equal(out.run.calls, 8)
  assert.ok(req().jobs.every((x) => x.target === ticket.id && x.status === 'done'))
})

test('M29 · 项目预算跨并发分支生效，重启继续只发缺失的请求，已出稿不重复计费', async (t) => {
  const path = await tempPath(t)
  const { c, ticket } = make()
  const answers = [plan, draft, cover, review]
  const sent = []
  const opts = {
    path,
    transport: async (_, init) => {
      sent.push(input(init))
      return respond(answers.shift())
    },
  }
  let db = open(t, opts)
  const req = (cmd) => send(db, c, cmd)
  req(limit(10))
  req(limit(2, ticket.id))
  req(create(ticket))
  await until(() => req().teams?.[0].status === 'budget')
  assert.equal(sent.length, 2)
  assert.equal(req().teams[0].cached, 2)
  assert.equal(req().totals.used, 2)
  assert.equal(req().totals.held, 0)
  const waiting = req().jobs.find((x) => x.status === 'budget')
  assert.ok(waiting)
  db.close()
  db = open(t, opts)
  assert.equal(req().teams[0].status, 'budget')
  req(limit(4, ticket.id))
  assert.equal(sent.length, 2)
  req({ action: 'resume', id: waiting.id })
  const result = await until(() => req().teamDeliveries?.[0])
  assert.equal(sent.length, 4)
  assert.match(sent[2].source, /封面/)
  assert.equal(req().totals.used, 4)
  assert.equal(result.run.status, 'review')
  assert.equal(result.run.calls, 4)
  db.close()
  db = open(t, opts)
  assert.equal(req().teamDeliveries[0].run.id, ticket.id)
  assert.equal(req({ ack: [ticket.id] }).teamDeliveries, undefined)
  assert.equal(sent.length, 4)
})

test('M29 · 请求中途重启标记待核对，未经本轮二次确认不重发，保留已交付的并行项', async (t) => {
  const path = await tempPath(t)
  const { c, ticket } = make()
  const calls = []
  const gate = Promise.withResolvers()
  let tries = 0
  const opts = {
    path,
    transport: async (_, init) => {
      const { task, source } = input(init)
      calls.push(source)
      if (task.includes('规划')) return respond(plan)
      if (task.includes('revise')) return respond(review)
      if (source.startsWith('任务\n交稿')) return respond(draft)
      if (++tries === 1) await gate.promise
      return respond(cover)
    },
  }
  let db = open(t, opts)
  const req = (cmd) => send(db, c, cmd)
  req(limit(15))
  req(create(ticket))
  await until(() => req().teams?.[0]?.cached === 2 && tries === 1)
  db.close()
  db = open(t, opts)
  gate.resolve()
  await delay(30)
  const paused = req().teams[0]
  assert.equal(calls.length, 3)
  assert.equal(paused.status, 'interrupted')
  assert.equal(req().jobs.filter((j) => j.status === 'uncertain').length, 1)
  assert.throws(() => req(act(ticket.id, 'resume')), /核对/)
  assert.throws(() => req(act(ticket.id, 'resume', { confirmation: 'stale' })), /核对/)
  req(act(ticket.id, 'resume', { confirmation: paused.confirmation }))
  const out = await until(() => req().teamDeliveries?.[0])
  assert.equal(out.run.status, 'review', out.run.message)
  assert.equal(out.run.calls, 5)
  assert.equal(req().totals.used, 5)
  assert.equal(calls.filter((x) => x.startsWith('任务\n交稿')).length, 1)
  assert.equal(tries, 2)
})

test('M29 · 停止覆盖在途和迟到结果，先停止再提交不会复活', async (t) => {
  const { c, ticket } = make()
  const gate = Promise.withResolvers()
  let sent = 0
  const db = open(t, {
    transport: async () => {
      sent++
      await gate.promise
      return respond(plan)
    },
  })
  const req = (cmd) => send(db, c, cmd)
  req(limit(6))
  req(act('cancelled', 'stop'))
  req(create({ ...ticket, id: 'cancelled' }))
  assert.equal(req().teams, undefined)
  req(create(ticket))
  await until(() => sent === 1)
  req(act(ticket.id, 'stop'))
  gate.resolve()
  await delay(40)
  const snapshot = req()
  assert.equal(snapshot.teams, undefined)
  assert.equal(snapshot.teamDeliveries[0].run.status, 'stopped')
  assert.equal(snapshot.jobs[0].status, 'uncertain')
  assert.equal(snapshot.totals.used, 1)
  duty.reconcile(c, snapshot, [])
  assert.equal(c.tasks.length, 0)
  assert.equal(c.m13.runs.length, 1)
  assert.equal(sent, 1)
})

test('M29 · 打包页开单后关页，本机服务独立完成，重开工作台只收一份且可验收', async (t) => {
  const gate = Promise.withResolvers()
  const answers = [{ steps: [plan.steps[0]] }, draft, review]
  let requests = 0
  const db = open(t, {
    transport: async () => {
      requests++
      await gate.promise
      return respond(answers.shift())
    },
  })
  const handle = createHandler(cfg, html, fetch, db)
  const bridge = {
    client,
    html: gatewayPage(html, cfg, true),
    fetch: (path, options) =>
      handle(
        new Request(cfg.origin + path, {
          ...options,
          headers: { ...options.headers, origin: cfg.origin, host: new URL(cfg.origin).host },
        }),
      ),
  }
  const first = await run(t, undefined, bridge)
  const company = first.company().id
  const req = (cmd) => send(db, { id: company }, cmd)
  req(limit(3))
  const buttons = '.ws-body button'
  await first.click('经营工作台', 'nav button')
  await first.click('团队协作', '[data-module]')
  const { exampleGoal } = await load('shared/domain/collaboration/teamwork.ts')
  await first.fill('[aria-label="协作目标"]', exampleGoal)
  await first.fill('[aria-label="协作原文"]', work.sampleText)
  const f = first.d
  for (const box of [...f.querySelectorAll('.m13-team input')].slice(0, 3)) {
    if (!box.checked && !box.disabled) box.click()
  }
  f.querySelectorAll('.m13-check input[type=radio]')[1].click()
  await wait()
  f.querySelector('.m13-check input[type=checkbox]').click()
  await wait()
  await first.click('开始协作', buttons)
  await until(() => f.querySelector('.m29-progress') && requests === 1)
  assert.ok(!first.company().tasks.length)
  const saved = first.state()
  first.w.close()
  gate.resolve()
  await until(() => req().teamDeliveries?.length)
  const second = await run(t, saved, bridge)
  await until(() => second.company().tasks.length === 1)
  await second.click('经营工作台', 'nav button')
  await second.click('团队协作', '[data-module]')
  second.d.querySelector('.m13-record').click()
  await wait()
  await second.click('验收通过', buttons)
  await second.advance(1500)
  assert.equal(second.company().tasks[0].state, 'done')
  assert.equal(second.company().m13.runs.length, 1)
  assert.equal(second.company().tasks.length, 1)
  assert.equal(req().teamDeliveries, undefined)
  assert.equal(requests, 3)
})

test('M29 · 切换模型站点后拒绝继续发送原资料，释放被预留的员工', async (t) => {
  const { c, ticket } = make()
  const path = await tempPath(t)
  let sent = 0
  const transport = async () => {
    sent++
    return respond(plan)
  }
  let db = open(t, { path, transport })
  const req = (cmd) => send(db, c, cmd)
  req(create(ticket))
  await until(() => req().teams?.[0].status === 'budget')
  db.close()
  db = open(t, {
    path,
    transport,
    settings: config({
      CONSORS_MODEL: 'lead',
      CONSORS_MODELS: 'worker',
      CONSORS_BASE_URL: 'https://another.invalid/v1',
    }),
  })
  const snapshot = req()
  assert.equal(snapshot.teams, undefined)
  assert.equal(snapshot.teamDeliveries[0].run.status, 'failed')
  assert.match(snapshot.teamDeliveries[0].run.message, /重新授权/)
  assert.equal(snapshot.jobs[0].status, 'cancelled')
  assert.equal(snapshot.totals.used, 0)
  assert.equal(sent, 0)
})

test('M29 · 模型服务失败后不能默默重试，不得改写已受理的授权，重试只请求缺失项', async (t) => {
  const { c, ticket } = make()
  const answers = [{ steps: [plan.steps[0]] }, null, draft, review]
  let sent = 0
  const db = open(t, {
    transport: async () => {
      sent++
      const r = answers.shift()
      return r ? respond(r) : new Response('', { status: 503 })
    },
  })
  const req = (cmd) => send(db, c, cmd)
  req(limit(4))
  req(create(ticket))
  assert.throws(
    () => req(create({ ...ticket, order: { ...ticket.order, goal: '不同的指令' } })),
    /更改/,
  )
  const paused = await until(() => {
    const s = req().teams?.[0]
    return s?.status === 'interrupted' && s
  })
  assert.equal(sent, 2)
  assert.equal(paused.cached, 1)
  assert.throws(() => req(act(ticket.id, 'resume')), /确认/)
  req(act(ticket.id, 'resume', { confirmation: paused.confirmation }))
  const result = await until(() => req().teamDeliveries?.[0])
  assert.equal(result.run.status, 'review')
  assert.equal(sent, 4)
  assert.equal(req().jobs.filter((j) => j.status === 'done').length, 3)
  assert.equal(req().totals.used, 4)
})

test('M29 · 后台票据隔离确认后的材料、名单、员工设置和版本变更', () => {
  for (const engine of ['model', 'extract']) {
    const { c, order, lead, editor } = make(engine)
    const ref = routines.saveRoutine(c, { dept: lead.dept, name: '核查', text: '行动\n要点' })
    const ticket = team.teamTicket(c, order, ref)
    const approved = structuredClone(ticket)
    order.source.text = '未经授权的后续原文'
    order.pool.reverse()
    editor.agent.model = 'other'
    editor.agent.system = '后续设置'
    editor.agent.tools.length = 0
    ref.version = 2
    assert.deepEqual(ticket, approved)
    assert.doesNotThrow(() => team.prepareTeam(ticket, c.id))
  }
})
