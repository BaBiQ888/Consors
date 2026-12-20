import { test } from 'node:test'
import assert from 'node:assert/strict'
import { load } from './load.mjs'
import { pendingWork } from './office-work.mjs'
const m = await load('shared/domain/office/model.ts'),
  p = await load('shared/domain/collaboration/project.ts'),
  q = await load('frontend/modules/collaboration/application/team.ts')
const team = () => m.makeCompany('小满', true)
const plan = (c, limit = 2) => ({
  title: p.sampleTitle,
  goal: p.sampleGoal,
  due: '明天 9:00',
  limit,
  ids: Object.fromEntries(p.roles.map((k, i) => [k, c.staff[i].id])),
  authorized: true,
  source: { id: m.uid(), text: p.sampleMaterial, name: '产品手册.md' },
})
const choice = { route: 'feature', reason: '从步骤入手。', evidence: '' }
const open = async (c, request = plan(c)) =>
  (await q.prepare(c, request, new AbortController().signal))(c)
const wait = () => new Promise((r) => setTimeout(r, 10))
function store(c) {
  let s = { active: c.id, companies: [c] }
  return {
    read: () => s,
    save: (x) => {
      s = x
    },
    notify: () => {},
    company: () => s.companies[0],
    current: () => s.companies[0].projects[0],
  }
}
test('M3 intake is scoped, rejects unapproved material, team drift, duplicate roles and occupied employees', async () => {
  const c = team(),
    cfg = plan(c)
  const run = (x) => q.prepare(c, x, new AbortController().signal)
  await assert.rejects(run({ ...cfg, authorized: false }), /确认资料/)
  await assert.rejects(run({ ...cfg, ids: { ...cfg.ids, editor: cfg.ids.designer } }), /不同的员工/)
  const ready = await run(cfg)
  const copy = structuredClone(c)
  copy.id = 'copy'
  assert.throws(() => ready(copy), /变更/)
  c.staff[3].dept = c.staff[2].dept
  assert.throws(() => ready(c), /不同部门/)
  c.staff[3].dept = c.depts[2]
  m.addTask(c, c.staff[1].id, '写作', Date.now())
  pendingWork(c.tasks[0])
  assert.throws(() => ready(c), /已有任务/)
  assert.equal(c.projects, undefined)
})
test('M3 new rooms and CEO notes never simulate a reply or advance on a timer', async () => {
  const c = team(),
    cfg = plan(c, 3),
    before = structuredClone(c.staff),
    project = await open(c, cfg)
  assert.deepEqual(c.staff, before)
  assert.equal(project.round, 0)
  assert.deepEqual(project.posts, [])
  const restored = m.restore(m.backup(c), [])
  assert.equal(restored.projects[0].stage, 'meeting')
  assert.equal(restored.projects[0].round, 0)
  assert.deepEqual(restored.projects[0].posts, [])
  assert.ok(!JSON.stringify(project).includes('Consors 产品手册 · 示例资料'))
  assert.throws(() => m.addTask(c, c.staff[3].id, '争用员工', Date.now()))
  assert.throws(() => p.snapshot(c, cfg.ids), /会议室/)
  p.speak(c, project, Date.now(), '封面信息放得下吗？', 'designer', true)
  assert.equal(project.posts.length, 1)
  assert.equal(project.posts[0].by, 'CEO')
  assert.match(project.posts[0].text, /请反驳 · 封面信息放得下吗/)
  const count = project.posts.length
  m.advance(c, project.next + 60000)
  assert.equal(project.stage, 'meeting')
  assert.equal(project.round, 0)
  assert.equal(project.posts.length, count)
  p.pauseMeeting(c, project, Date.now())
  assert.equal(project.stage, 'decision')
  assert.equal(project.posts.length, count)
  p.speak(c, project, Date.now(), '稍等我核对资料', 'all', false)
  assert.equal(project.posts.length, count + 1)
  assert.equal(project.tasks, undefined)
  assert.throws(() => p.dispatch(c, project, { ...choice, route: 'story' }, Date.now()), /案例/)
  p.dispatch(c, project, choice, Date.now())
  assert.equal(project.tasks.designer.input, project.tasks.editor.id)
  assert.equal(project.tasks.editor.input, project.id)
  assert.throws(() => p.dispatch(c, project, choice, Date.now()), /已经决策/)
  assert.deepEqual(c.staff, before)
})
test('M3 only matching successful model receipts add employee speech and use the meeting allowance', async () => {
  const c = team()
  const project = await open(c, plan(c, 1))
  const question = { message: '封面怎么安排？', target: 'designer', challenge: true }
  const first = p.askModel(project, 1, question, 'writer')
  assert.throws(() => p.speak(c, project, 2, '另一条消息', 'editor', false), /等待/)
  assert.throws(() => p.dispatch(c, project, choice, 2), /决策/)
  assert.equal(p.recordReply(c, project, first.id, 3, '服务中断'), true)
  assert.equal(project.round, 0)
  assert.match(project.error, /服务中断/)
  assert.deepEqual(project.posts.map((m) => m.by), ['CEO'])
  const second = p.askModel(project, 4, question, 'writer')
  const usage = { input: 12, output: 7 }
  assert.equal(p.recordReply(c, project, first.id, 5, '迟到回复', usage), false)
  assert.equal(p.recordReply(c, project, second.id, 6, '使用短标题', usage), true)
  assert.equal(p.recordReply(c, project, second.id, 7, '重复回复', usage), false)
  assert.equal(project.round, 1)
  assert.equal(project.stage, 'decision')
  assert.equal(project.error, undefined)
  assert.deepEqual(project.posts.map((m) => m.by), ['CEO', 'CEO', 'designer'])
  assert.equal(project.posts.at(-1).text, '使用短标题')
  assert.throws(() => p.askModel(project, 8, question, 'writer'), /停止讨论/)
})

test('Pi local workflow hands off an attributed article to design once and does not mutate reporting lines', async () => {
  const c = team(),
    project = await open(c),
    ctx = store(c),
    queue = new q.TeamQueue()
  queue.launch(ctx, project.id, choice)
  assert.throws(() => queue.launch(ctx, project.id, choice))
  await wait()
  const v = ctx.current(),
    jobs = v.tasks
  assert.equal(v.stage, 'review', v.error)
  assert.equal(jobs.editor.attempts, 1)
  assert.equal(jobs.designer.attempts, 1)
  assert.match(jobs.editor.output, /〔第 \d+ 行〕/)
  assert.doesNotMatch(jobs.editor.output, /虚构演示/)
  assert.equal(jobs.designer.output, p.headline(jobs.editor.output))
  assert.equal(jobs.designer.owner, c.staff[3].id)
  assert.equal(jobs.editor.owner, c.staff[2].id)
  assert.equal(p.reserved(ctx.company(), c.staff[1].id), undefined)
  const edited = structuredClone(ctx.company())
  edited.projects[0].tasks.designer.output = '不是编辑的标题'
  assert.throws(() => m.restore(m.backup(edited), []), /存档/)
  const history = JSON.stringify(jobs)
  for (let k = 0; k < 5; k++) assert.match(q.minutes(v), /CEO 选择「功能拆解」/)
  assert.throws(() => queue.launch(ctx, v.id, choice))
  assert.equal(JSON.stringify(jobs), history)
  p.acceptProject(ctx.company(), v, Date.now())
  const copy = m.restore(m.backup(ctx.company()), [ctx.company()])
  assert.deepEqual(copy.projects[0].tasks, jobs)
  assert.equal(copy.projects[0].stage, 'archived')
  assert.notEqual(copy.id, c.id)
})
test('resuming the design step never calls the editor twice, even from an imported interruption', async () => {
  const c = team(),
    project = await open(c)
  p.dispatch(c, project, choice, Date.now())
  Object.assign(project.tasks.editor, {
    attempts: 1,
    finished: Date.now(),
    output: '# 交接测试\n\n已提交',
  })
  project.stage = 'designing'
  const copy = m.restore(m.backup(c), [c]),
    ctx = store(copy)
  assert.equal(ctx.current().stage, 'failed')
  new q.TeamQueue().launch(ctx, project.id, null)
  await wait()
  assert.equal(ctx.current().stage, 'review')
  assert.equal(ctx.current().tasks.editor.attempts, 1)
  assert.equal(ctx.current().tasks.designer.output, '交接测试')
})
test('backup validation rejects forged task dependencies, cross-company members, excessive rounds and duplicate projects', async () => {
  const c = team(),
    v = await open(c)
  p.dispatch(c, v, choice, Date.now())
  for (const change of [
    (x) => (x.projects[0].members.lead.id = 'other'),
    (x) => (x.projects[0].tasks.designer.input = 'anotherproject'),
    (x) => (x.projects[0].limit = 10000),
    (x) => (x.projects[0].round = -1),
    (x) => x.projects[0].posts.push({ by: 'unknown', text: '恶意消息', time: Date.now() }),
    (x) => x.projects.push(v),
    (x) => (x.projects[0].stage = 'review'),
    (x) => (x.projects[0].tasks.editor.owner = v.members.secretary.id),
  ]) {
    const forged = structuredClone(c)
    change(forged)
    assert.throws(() => m.restore(m.backup(forged), [c]), /存档/)
  }
})
test('early stop, a missing case, explicit supplement and cancellation preserve the record and free the team', async () => {
  const c = team(),
    cfg = plan(c)
  cfg.source.text = '材料可以整理成草稿。\n用行号追溯引用。'
  const v = await open(c, cfg)
  assert.deepEqual(p.cases(v), [])
  p.pauseMeeting(c, v, Date.now())
  assert.equal(v.round, 0)
  assert.equal(v.stage, 'decision')
  const ctx = store(c),
    queue = new q.TeamQueue()
  assert.throws(() => queue.launch(ctx, v.id, { ...choice, route: 'story' }))
  queue.launch(ctx, v.id, { ...choice, route: 'story', evidence: '案例补充自 CEO 访谈。' })
  const ids = structuredClone(ctx.current().tasks)
  queue.cancel(ctx.company(), ctx.current())
  await wait()
  assert.equal(ctx.current().stage, 'cancelled')
  assert.deepEqual(ctx.current().tasks, ids)
  assert.ok(m.addTask(ctx.company(), v.members.editor.id, '接新单', Date.now()))
})

test('A12 explicit lack of a real case or source keeps the meeting waiting for CEO evidence', async () => {
  const c = team(),
    cfg = plan(c)
  cfg.goal = '为平台准备一篇首发文章。要有真实案例，先审核，不发布。'
  const missing = ['目前无真实用户案例。', '真实案例：无。', '案例来源尚未提供。', '案例缺乏可核实的出处。']
  cfg.source.text = ['平台能汇总工作回执。', ...missing].join('\n')
  const project = await open(c, cfg)
  assert.deepEqual(p.cases(project), [])
  assert.deepEqual(project.posts, [])
  for (const evidence of missing) {
    assert.throws(
      () => p.dispatch(c, project, { ...choice, route: 'story', evidence }, Date.now()),
      /真实案例/,
    )
    assert.equal(project.tasks, undefined)
  }
  const evidence = '实测案例（出处为内部回执）：员工在无网络环境整理出了带行号的正文。'
  p.dispatch(c, project, { ...choice, route: 'story', evidence }, Date.now())
  assert.equal(project.decision.evidence, evidence)
})

test('M3 · 目标项目不占用员工，导入拒绝串单文件、未知授权和越界资料', async () => {
  const c = team()
  const input = { title: '报名流程', goal: '核对报名资料', owner: c.staff[0].id, material: '姓名和场次' }
  const id = p.startGoalProject(c, input)
  assert.equal(p.reserved(c, input.owner), undefined)
  assert.equal(c.goalProjects[0].id, id)
  assert.equal(c.tasks.length, 0)
  assert.deepEqual(m.restore(m.backup(c), []).goalProjects, c.goalProjects)
  assert.throws(() => p.startGoalProject(c, { ...input, owner: 'none' }))
  assert.throws(() => p.startGoalProject(c, { ...input, material: 'x'.repeat(12001) }))
  const [record] = c.goalProjects
  for (const row of [{ ...record, files: ['absent'] }, { ...record, approved: true }, { ...record, id: 'collaboration' }])
    assert.throws(() => m.restore(m.backup({ ...c, goalProjects: [row] }), []))
  assert.throws(() => m.restore(m.backup({ ...c, goalProjects: [record, record] }), []))
})

test('M16 · 项目讨论成员可受邀，准备发言者与正在交付的员工仍保留占用保护', async () => {
  const meetings = await load('shared/domain/collaboration/meetings.ts')
  const c = team()
  const room = await open(c)
  const employees = c.staff.map((s) => s.id)
  assert.ok(employees.every((id) => meetings.isFree(c, id)))
  const id = meetings.convene(c, {
    title: '报名流程核对', topics: ['何时开放？'], source: '周五开放，需提前预约。',
    sourceName: '通知', members: employees, rounds: 1, limit: 1,
  })
  assert.ok(id)
  assert.equal(c.m16.meetings[0].calls, 0)
  const lead = room.members.lead.id
  room.reply = { by: 'lead' }
  assert.equal(meetings.isFree(c, lead), false)
  assert.equal(meetings.isFree(c, room.members.designer.id), true)
  delete room.reply
  p.dispatch(c, room, choice, Date.now())
  assert.equal(meetings.isFree(c, room.members.editor.id), false)
})

test('M3 目标项目校验期限与验收条件，交接不复用版本，归档后须恢复才能调整', () => {
  const c = team()
  const input = { title: '会务', goal: '整理报名清单', material: '', owner: c.staff[0].id,
    due: '2028-02-29', criteria: '逐行列出场次' }
  assert.throws(() => p.startGoalProject(c, { ...input, due: '2027-02-29' }))
  assert.throws(() => p.startGoalProject(c, { ...input, criteria: '甲'.repeat(321) }))
  assert.throws(() => p.startGoalProject(c, { ...input, goal: '甲'.repeat(1100), criteria: '乙'.repeat(300) }))
  p.startGoalProject(c, input)
  const [project] = c.goalProjects
  assert.match(p.goalInstruction(project), /2028-02-29.*\n.*逐行列出场次/)
  const original = p.goalProjectVersion(project)
  const update = (change) => p.manageGoalProject(c, project.id, p.goalProjectVersion(project), change)
  assert.throws(() => update({ ...input, owner: 'absent' }))
  update({ ...input, owner: c.staff[1].id })
  assert.throws(() => p.manageGoalProject(c, project.id, original, 'archive'))
  update(input)
  assert.notEqual(p.goalProjectVersion(project), original)
  update('archive')
  assert.ok(project.archivedAt)
  assert.throws(() => update(input))
  assert.deepEqual(m.restore(m.backup(c), []).goalProjects, [project])
  update('reopen')
  assert.equal(project.archivedAt, undefined)
  assert.equal(c.tasks.length, 0)
})
