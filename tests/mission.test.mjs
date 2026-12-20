import { pendingWork } from './office-work.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { load } from './load.mjs'
import { execute } from '../backend/dist/generated/worker.js'
const { makeCompany, addTask, transition, restore, backup } = await load('shared/domain/office/model.ts')
const { infer, available, recommend, missionExample, allSkills } = await load('shared/domain/employees/plan.ts')
const { career, participants, validPlan, learn, forget } = await load('shared/domain/office/people.ts')
const { sampleText } = await load('shared/domain/platform/work.ts')
const { WorkQueue } = await load('frontend/modules/employees/application/tasks.ts')
const { brief } = await load('shared/domain/platform/brief.ts')
const { settle } = await load('frontend/modules/platform/application/dispatch.ts')
const { snapshot } = await load('shared/domain/collaboration/project.ts')
const source = { id: 'note', name: '纪要.md', text: sampleText }
const setup = () => {
  const c = makeCompany('七号工作室', true)
  let state = { active: c.id, companies: [c] }
  const tickets = []
  const store = {
    read: () => state,
    save(s) {
      state = s
    },
    notify() {},
    submit(s, j) {
      state = s
      tickets.push(j)
    },
  }
  const team = () => state.companies[0]
  const queue = new WorkQueue()
  const plan = recommend(c, allSkills)
  const assignment = {
    plan,
    owner: plan.lead.id,
    engine: 'extract',
    prompt: missionExample,
    source,
    authorized: true,
  }
  const run = async (input = assignment, retry) => {
    const id = queue.start(store, input, retry)
    const ticket = tickets.at(-1)
    const result = await execute(ticket, new AbortController().signal)
    settle(team(), ticket, Date.now(), result)
    return team().tasks.find((t) => t.id === id)
  }
  return { team, queue, store, tickets, assignment, run }
}
test('M7 recognises supported deliverables, explains constraints, skips busy employees and allows small teams', () => {
  assert.deepEqual(infer(missionExample), allSkills)
  assert.deepEqual(infer('请列出分工，不要标题，排查风险'), ['actions', 'risks'])
  assert.deepEqual(infer('做一个游戏'), [])
  const { team, assignment } = setup()
  const c = team()
  assert.equal(assignment.plan.lead.name, '林夏')
  assert.deepEqual(
    assignment.plan.parts.map((p) => p.member.name),
    ['阿言', '小满', '小满', '阿禾'],
  )
  addTask(c, c.staff[2].id, '暂时占用', 1)
  pendingWork(c.tasks[0])
  addTask(c, c.staff[3].id, '暂时占用', 1)
  pendingWork(c.tasks[0])
  const plan = recommend(c, allSkills)
  assert.deepEqual(
    participants(plan).map((m) => m.name),
    ['林夏', '小满'],
  )
  addTask(c, c.staff[0].id, '占用', 1)
  pendingWork(c.tasks[0])
  assert.equal(recommend(c, allSkills), undefined)
})
test('M7 only an authorized, current, available local team can run. Members remain reserved until delivery', () => {
  const { team, queue, store, tickets, assignment: a } = setup()
  const c = team(),
    plan = a.plan
  assert.throws(() => queue.start(store, { ...a, authorized: false }), /授权/)
  assert.throws(() => queue.start(store, { ...a, engine: 'model' }), /授权/)
  assert.throws(
    () => queue.start(store, { ...a, plan: { ...plan, lead: { ...plan.lead, name: '新名字' } } }),
    /变化/,
  )
  for (const parts of [
    [],
    [plan.parts[0], plan.parts[0]],
    [{ kind: 'bad', member: plan.parts[0].member }],
    [{ kind: 'facts', member: plan.lead }],
  ]) {
    assert.equal(validPlan({ ...plan, parts }, a.owner), false)
  }
  assert.equal(tickets.length, 0)
  queue.start(store, a)
  assert.equal(available(team()).length, 0)
  assert.throws(() => addTask(team(), c.staff[2].id, '占用', 1), /任务/)
  assert.throws(
    () =>
      snapshot(team(), {
        secretary: c.staff[0].id,
        lead: c.staff[1].id,
        editor: c.staff[2].id,
        designer: c.staff[3].id,
      }),
    /已有任务/,
  )
  queue.stop(team(), team().tasks[0])
  settle(team(), tickets[0], Date.now(), { output: { body: '迟到', usage: { input: 0, output: 0 } } })
  assert.equal(team().tasks[0].state, 'stopped')
  assert.equal(available(team()).length, 4)
})
test('M7 four specialist handoffs produce cited sections without unnecessary copies or any model calls', async () => {
  const { team, run, tickets } = setup()
  const t = await run()
  assert.equal(t.state, 'review')
  assert.equal(tickets.length, 1)
  assert.equal(tickets[0].kind, 'mission')
  assert.match(t.work.body, /\[ \] 阿言在周四中午前提交初稿.*第 4 行/)
  assert.match(t.work.body, /## 标题提案 · 阿禾\n\n- 采访记录怎么变成初稿？/)
  assert.ok(!JSON.stringify(team()).includes('# 小满工作室选题会记录'))
  assert.doesNotMatch(t.work.parts[1].body, /用户故事|待 CEO/)
  assert.deepEqual(
    t.work.parts.map((p) => p.count),
    [5, 3, 2, 2],
  )
  assert.deepEqual(t.work.usage, { input: 0, output: 0 })
  assert.ok(!career(team(), t.owner).total)
  assert.throws(() => learn(team(), t.owner, t.id, 'concise'))
  transition(team(), t, 'accept', Date.now())
  assert.throws(() => transition(team(), t, 'accept', Date.now()))
  for (const s of team().staff) assert.equal(career(team(), s.id).total, 1)
  const sec = career(team(), team().staff[0].id)
  assert.equal(sec.level, 2)
  assert.equal(sec.scores.risks, 1)
  assert.equal(sec.scores.actions, 1)
  assert.equal(restore(backup(team()), []).tasks[0].work.body, t.work.body)
})
test('M7 incomplete result is not a final file, a new authorization replaces the attempt and old replies cannot overwrite it', async () => {
  const { team, run, tickets, assignment } = setup()
  const t = await run({ ...assignment, source: { ...source, text: '周一发布了新品。' } })
  assert.equal(t.state, 'blocked')
  assert.equal(t.work.step, '待补资料')
  assert.match(t.work.message, /风险排查/)
  assert.ok(!t.work.body)
  assert.equal(restore(backup(team()), []).tasks[0].work.parts.length, 4)
  const next = await run(assignment, t.id)
  assert.equal(next.round, 2)
  assert.equal(next.state, 'review')
  settle(team(), tickets[0], Date.now(), undefined, '旧结果')
  assert.equal(next.state, 'review')
  assert.equal(team().tasks.length, 1)
})
test('M7 approved methods apply to later local work only, are revocable, and never carry old facts', async () => {
  const { team, run, assignment } = setup()
  const first = await run()
  transition(team(), first, 'accept', Date.now())
  const editor = team().staff[2]
  learn(team(), editor.id, first.id, 'concise')
  const copy = restore(backup(team()), [])
  assert.equal(copy.staff[2].memory.method, 'concise')
  assert.ok(!first.work.plan.parts[0].member.method)
  const privateInput = {
    owner: editor.id,
    source: { ...source, text: '今天是晴天。明天有小雨。周三转晴。周四多云。' },
    engine: 'extract',
    prompt: '整理天气',
    authorized: true,
  }
  const t = await run(privateInput)
  assert.equal(t.work.body.match(/〔第/g).length, 2)
  assert.doesNotMatch(t.work.body, /采访|封面/)
  const next = await run({ ...assignment, plan: recommend(team(), allSkills) })
  assert.equal(next.work.parts[0].count, 2)
  forget(team(), editor.id)
  assert.equal((await run(privateInput)).work.body.match(/〔第/g).length, 4)
  assert.equal(next.work.parts[0].count, 2)
  assert.equal(makeCompany('乙', true).staff[2].memory, undefined)
})
test('M7 work style changes ordering and date preference, malformed personal histories cannot enter a save', async () => {
  assert.ok(brief('整理', source, { persona: 'careful' }).startsWith('# 整理\n\n## 风险'))
  assert.ok(brief('整理', source, { persona: 'driver' }).startsWith('# 整理\n\n## 行动'))
  const dated = brief(
    '整理',
    { ...source, text: '小王负责签字。阿言周三提交初稿。' },
    { persona: 'analyst', method: 'dated' },
  )
  assert.ok(dated.indexOf('阿言') < dated.indexOf('小王'))
  const { team, run } = setup()
  const t = await run()
  const c = team()
  const invalid = [
    (x) => {
      x.staff[1].memory = { task: t.id, method: 'concise', at: 0 }
    },
    (x) => {
      x.staff[1].persona = 'bad'
    },
    (x) => {
      x.tasks[0].work.parts[1].kind = 'risks'
    },
    (x) => {
      x.tasks[0].work.plan.parts[1].member.id = 'outsider'
    },
  ]
  for (const change of invalid) {
    const copy = structuredClone(c)
    change(copy)
    assert.throws(() => restore(backup(copy), []))
  }
})
test('M7 recommendations improve after proven work, demo tasks and unapproved drafts do not boost scores', async () => {
  const { team, run } = setup()
  const x = team().staff[3]
  x.role = '编辑'
  x.persona = 'analyst'
  assert.equal(recommend(team(), ['facts']).parts[0].member.name, '阿言')
  const id = addTask(team(), x.id, '演示', 1)
  const task = team().tasks.find((t) => t.id === id)
  task.state = 'review'
  assert.throws(() => transition(team(), task, 'accept', Date.now()), /仅供查看/)
  task.state = 'done'
  assert.equal(career(team(), x.id).total, 0)
  const t = await run({ owner: x.id, source, engine: 'extract', prompt: '摘要', authorized: true })
  assert.equal(career(team(), x.id).total, 0)
  transition(team(), t, 'accept', Date.now())
  assert.equal(recommend(team(), ['facts']).parts[0].member.id, x.id)
})

test('M7 a 30,000 character source still fits after adding line numbers and serializing the handoffs', async () => {
  const { team, run, assignment } = setup()
  const text = '访谈原文' + '甲'.repeat(29995) + '。'
  const job = {
    ...assignment,
    plan: recommend(team(), ['facts']),
    source: { ...source, text },
  }
  const t = await run(job)
  assert.equal(t.state, 'review')
  assert.ok(t.work.body.includes(text + ' 〔第 1 行〕'))
  assert.equal(restore(backup(team()), []).tasks[0].work.parts[0].body, t.work.parts[0].body)
  await assert.rejects(run({ ...job, source: { ...job.source, text: text + '乙' } }), /30,000/)
})
