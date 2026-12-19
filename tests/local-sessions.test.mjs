import assert from 'node:assert/strict'
import test from 'node:test'
import { setImmediate as tick } from 'node:timers/promises'
import { build } from 'esbuild'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

// Bundle the entry points together, as the standalone page does. Each separate
// esbuild run would instantiate a different queue and different draft registry.
const modules = {
  office: 'shared/domain/office/model',
  sessions: 'shared/domain/office/sessions',
  projects: 'shared/domain/collaboration/project',
  meetings: 'shared/domain/collaboration/meetings',
  work: 'shared/domain/platform/work',
  planning: 'shared/domain/employees/plan',
  transactions: 'frontend/app/application/transactions',
  companies: 'frontend/app/hooks/useCompanies',
  dispatch: 'frontend/modules/platform/application/dispatch',
  workspace: 'frontend/modules/platform/application/workspace',
  tasks: 'frontend/modules/employees/application/tasks',
  team: 'frontend/modules/collaboration/application/team',
  revision: 'frontend/modules/projects/application/revisions',
  queue: 'frontend/modules/platform/application/localSessions',
  hosted: 'frontend/modules/platform/application/speechReceipts',
  storage: 'frontend/modules/platform/application/storage',
  cloud: 'frontend/modules/platform/application/cloud',
}
const bundle = await build({
  stdin: {
    contents: Object.entries(modules)
      .map(([alias, path]) => `export * as ${alias} from './${path}'`)
      .join('\n'),
    resolveDir: process.cwd(),
  },
  platform: 'node',
  target: 'node22',
  format: 'esm',
  bundle: true,
  write: false,
  // Share the renderer's hooks with the data-URL bundle.
  plugins: [
    {
      name: 'host-react',
      setup(build) {
        build.onResolve({ filter: /^react$/ }, () => ({
          path: import.meta.resolve('react'),
          external: true,
        }))
      },
    },
  ],
})
const {
  office,
  sessions,
  projects,
  meetings,
  work,
  planning,
  transactions,
  companies,
  dispatch,
  workspace,
  tasks,
  team,
  revision,
  queue,
  hosted,
  storage,
  cloud,
} = await import(
  'data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64')
)
const { employeeSession, setEmployeePreference } = sessions
const signal = () => new AbortController().signal
const choice = { route: 'feature', reason: '先讲步骤', evidence: '' }
function context() {
  let value = office.firstSave()
  const notices = []
  return {
    read: () => value,
    company: () => value.companies[0],
    current: () => value.companies[0].projects[0],
    save(next) {
      value = next
      return true
    },
    notices,
    notify: (s) => notices.push(s),
  }
}
const assignment = (owner) => ({
  owner,
  source: { id: office.uid(), text: work.sampleText, name: '会议记录.md' },
  engine: 'extract',
  prompt: '整理会议重点并保留行号',
  authorized: true,
})
const prepare = (c) =>
  team.prepare(
    c,
    {
      title: projects.sampleTitle,
      goal: projects.sampleGoal,
      due: '周五',
      limit: 3,
      ids: Object.fromEntries(projects.roles.map((k, i) => [k, c.staff[i].id])),
      authorized: true,
      source: { id: office.uid(), text: projects.sampleMaterial, name: '手册.md' },
    },
    signal(),
  )
const convene = (c) =>
  meetings.convene(c, {
    title: '发布评审',
    sourceName: '原始资料',
    source: work.sampleText,
    topics: ['首发条件'],
    members: c.staff.map((s) => s.id),
    rounds: 2,
    limit: 4,
  })
const reopen = (s) => new storage.WorkspaceStore(() => ({ getItem: () => JSON.stringify(s) }))

function companyActions(s, online) {
  let actions
  function Host() {
    actions = companies.useCompanies({
      c: s.company(),
      dataRef: { current: s.read() },
      duty: online ? { check() {} } : null,
      save: s.save,
      toast: s.notify,
      resetLayout() {},
      resetNavigation() {},
      go() {},
      setDemoCompare() {},
      viewProjectFiles() {},
    })
    return null
  }
  renderToStaticMarkup(createElement(Host))
  return actions
}

test('切回到期的选题会，服务版由时钟登记发言，离线版沿用原会话', async () => {
  const s = context()
  const target = office.makeCompany('第二家公司', true)
  const start = await prepare(target)
  sessions.stageSpeeches(target, () => start(target))
  target.projects[0].next = 1
  s.read().companies.push(target)
  const before = structuredClone(s.company())
  assert.equal(companyActions(s, true).switchTo(target), true)
  const active = s.read().companies[1]
  assert.equal(active.projects[0].round, 1)
  assert.equal(active.pendingSpeeches.length, 4)
  assert.equal(active.employeeSessions, undefined)
  const { fresh } = transactions.advanceWorkspace(s.read(), Date.now(), true)
  assert.equal(fresh.companies[1].projects[0].round, 2)
  assert.equal(fresh.companies[1].pendingSpeeches.length, 7)
  assert.equal(fresh.companies[1].employeeSessions, undefined)
  assert.deepEqual(fresh.companies[0], before)

  const local = context()
  const other = office.makeCompany('离线公司', true)
  const p = (await prepare(other))(other)
  const editor = p.members.editor.id
  const prior = employeeSession(other, editor)
  p.next = 1
  local.read().companies.push(other)
  assert.equal(companyActions(local, false).switchTo(other), true)
  const switched = local.read().companies[1]
  assert.equal(switched.projects[0].round, 2)
  assert.equal(employeeSession(switched, editor).id, prior.id)
  assert.equal(employeeSession(switched, editor).turns, prior.turns + 1)
  assert.equal(switched.pendingSpeeches, undefined)
})

test('服务版审阅示例隔离执行，保留批准版本，不派单或导入离线会话', async (t) => {
  globalThis.document = { querySelector: () => ({ dataset: { token: 'duty' } }) }
  t.after(() => {
    delete globalThis.document
  })
  const network = t.mock.method(globalThis, 'fetch', () => assert.fail('示例不应外发'))
  const s = context()
  const company = s.company()
  const before = structuredClone(company)
  await companyActions(s, true).demo()
  assert.equal(s.read().companies.length, 2, s.notices.join('\n'))
  assert.deepEqual(s.company(), before)
  const example = s.read().companies[1]
  assert.equal(s.read().active, example.id)
  assert.equal(example.projects.length, 2)
  assert.equal(example.projects[0].review.versions.length, 2)
  assert.equal(example.projects[1].review.approvals.at(-1).version, 2)
  assert.equal(example.employeeSessions, undefined)
  assert.equal(example.pendingSpeeches, undefined)
  assert.equal(example.duty, undefined)
  assert.equal(network.mock.callCount(), 0)

  const fixture = new dispatch.ReviewExampleStore()
  const run = (ticket) => dispatch.send(fixture, fixture.read(), ticket, new Map(), 'x')
  assert.throws(() => fixture.save(s.read()), /临时公司/)
  assert.throws(() => run({ engine: 'model', kind: 'article' }), /只允许/)
  assert.throws(
    () => run({ engine: 'extract', kind: 'article', scope: { company: company.id } }),
    /只允许/,
  )
  assert.throws(
    () => run({ engine: 'extract', kind: 'private', scope: { company: fixture.read().active } }),
    /只允许/,
  )
})

test('私聊、两种会议、正文和返工延续同一个编辑，封面独立归设计师', async () => {
  const s = context()
  const editor = s.company().staff[2].id
  const designer = s.company().staff[3].id
  setEmployeePreference(s.company(), editor, '  每条建议保留资料行号  ')
  const session = () => employeeSession(s.company(), editor)
  const id = session().id
  const q = new tasks.WorkQueue()
  const input = assignment(editor)
  const task = q.start(s, { ...input, authorized: false })
  assert.equal(session().turns, 0)
  q.start(s, input, task)
  await tick()
  assert.equal(s.company().tasks[0].state, 'review')
  assert.equal(session().turns, 1)
  assert.equal(session().lastKind, 'private')
  const p = (await prepare(s.company()))(s.company())
  assert.equal(session().turns, 2)
  projects.speak(s.company(), p, Date.now(), '怎样安排开场？', 'editor', false)
  assert.equal(session().turns, 3)
  assert.equal(session().lastKind, 'reply')
  await new team.TeamQueue().launch(s, p.id, choice)
  assert.equal(s.current().stage, 'review')
  assert.equal(session().turns, 4)
  assert.equal(session().lastKind, 'article')
  assert.equal(employeeSession(s.company(), designer).lastKind, 'cover')
  assert.equal(employeeSession(s.company(), designer).turns, 2)
  await new revision.RevisionQueue().start(s, s.company().id, p.id, 1, {
    note: '先抛出读者找引语的困难。',
    action: 'question',
    line: 3,
    replacement: '',
    title: '',
  })
  assert.equal(s.current().review.versions.length, 2)
  assert.equal(session().turns, 5)
  assert.equal(session().lastKind, 'revision')
  const key = convene(s.company())
  const turn = meetings.beginTurn(s.company(), key, 0, 'local', editor)
  meetings.finishTurn(s.company(), turn)
  assert.throws(() => meetings.finishTurn(s.company(), turn), /已更新/)
  assert.equal(session().turns, 6)
  assert.equal(session().id, id)
  assert.equal(session().preference, '每条建议保留资料行号')
  assert.equal(s.company().employeeSessions.filter((x) => x.owner === editor).length, 1)
  assert.doesNotMatch(
    JSON.stringify(s.company().employeeSessions),
    /会议记录|首发文章|授权|token|引语/,
  )
  const restored = reopen(s.read())
  assert.equal(restored.state, 'ready')
  assert.deepEqual(employeeSession(restored.initial.companies[0], editor), session())
})

test('封面从已提交的正文恢复时不会再次登记编辑', async () => {
  const s = context()
  const p = (await prepare(s.company()))(s.company())
  projects.dispatch(s.company(), p, choice, Date.now())
  Object.assign(p.tasks.editor, {
    attempts: 1,
    finished: Date.now(),
    output: '# 交接测试\n\n已有正文',
  })
  p.stage = 'failed'
  const before = structuredClone(employeeSession(s.company(), p.members.editor.id))
  await new team.TeamQueue().launch(s, p.id, null)
  assert.equal(s.current().stage, 'review')
  assert.deepEqual(employeeSession(s.company(), p.members.editor.id), before)
  assert.equal(employeeSession(s.company(), p.members.designer.id).lastKind, 'cover')
})

test('同一员工按顺序执行，跨员工和同号跨公司可并行，排队中撤销立即释放容量', async () => {
  const scheduler = new queue.LocalTurns()
  const gate = Promise.withResolvers()
  const order = []
  const first = scheduler.run('a', 'x', signal(), async () => {
    order.push('first')
    await gate.promise
    order.push('finish')
  })
  const waiting = Array.from({ length: 8 }, () => new AbortController())
  const other = waiting.map((ctrl, i) =>
    scheduler.run('a', 'x', ctrl.signal, async () => order.push(i)),
  )
  await assert.rejects(
    scheduler.run('a', 'x', signal(), async () => {}),
    /已满/,
  )
  waiting[2].abort()
  await assert.rejects(other[2], { name: 'AbortError' })
  other[2] = scheduler.run('a', 'x', signal(), async () => order.push(8))
  await Promise.all([
    scheduler.run('a', 'y', signal(), async () => order.push('y')),
    scheduler.run('b', 'x', signal(), async () => order.push('b')),
  ])
  assert.deepEqual(order, ['first', 'y', 'b'])
  gate.resolve()
  await Promise.all([first, ...other])
  assert.deepEqual(order, ['first', 'y', 'b', 'finish', 0, 1, 3, 4, 5, 6, 7, 8])
  const full = Array.from({ length: 64 }, (_, index) =>
    scheduler.run('a', String(index), signal(), tick),
  )
  await assert.rejects(scheduler.run('c', 'x', signal(), tick), /已满/)
  await Promise.all(full)
  await assert.rejects(
    scheduler.run('a', 'x', signal(), async () => {
      throw Error('失败')
    }),
    /失败/,
  )
  await scheduler.run('a', 'x', signal(), tick)
  assert.equal(scheduler.lanes.size, 0)
  assert.equal(scheduler.size, 0)
})

test('撤销或改派的等待任务不读取材料、不记轮次，另一个员工照常交付', async () => {
  for (const cancel of [true, false]) {
    const s = context()
    const [a, b] = s.company().staff
    const gate = Promise.withResolvers()
    const busy = queue.localTurns.run(s.company().id, a.id, signal(), () => gate.promise)
    const q = new tasks.WorkQueue()
    const id = q.start(s, assignment(a.id))
    q.start(s, assignment(b.id))
    await tick()
    const job = s.company().tasks.find((x) => x.id === id)
    assert.equal(job.work.step, '授权检查')
    assert.equal(s.company().tasks[0].state, 'review')
    assert.equal(employeeSession(s.company(), b.id).turns, 1)
    if (cancel) q.stop(s.company(), job)
    else job.work.attempt = office.uid()
    gate.resolve()
    await busy
    await tick()
    assert.equal(employeeSession(s.company(), a.id), undefined)
    assert.equal(job.work.body, undefined)
    assert.equal(q.running.size, 0)
  }
})

test('旧工作区兼容，拒绝重复员工、越界偏好及非摘要内容，副本不会带出会话', () => {
  const s = context()
  assert.equal(reopen(s.read()).state, 'ready')
  const c = s.company(),
    owner = c.staff[0].id
  assert.throws(() => setEmployeePreference(c, owner, '长'.repeat(401)), /400/)
  assert.throws(() => setEmployeePreference(c, '离岗', '偏好'), /离岗/)
  setEmployeePreference(c, owner, '仅本机偏好')
  sessions.beginEmployeeTurn(c, owner, 'private')
  const row = employeeSession(c, owner)
  const tampered = [
    [row, { ...row, id: 'duplicate' }],
    [row, { ...row, owner: c.staff[1].id }],
    [{ ...row, turns: -1 }],
    [{ ...row, updated: 0 }],
    [{ ...row, owner: 'missing' }],
    [{ ...row, preference: '坏\x00' }],
    [{ ...row, source: '不能入库' }],
    [{ ...row, lastKind: 'unknown' }],
  ]
  for (const employeeSessions of tampered) {
    const bad = { active: c.id, companies: [{ ...c, employeeSessions }] }
    assert.equal(reopen(bad).state, 'damaged')
  }
  assert.doesNotMatch(office.backup(c), /employeeSessions|仅本机偏好/)
  assert.doesNotMatch(cloud.prepareSnapshot(c).raw, /employeeSessions|仅本机偏好/)
  const forged = JSON.stringify({ format: 'consors-company', version: 1, company: c })
  assert.throws(() => cloud.inspectSnapshot(forged), /本机/)
  assert.equal(office.restore(forged, []).employeeSessions, undefined)
  setEmployeePreference(c, owner, '')
  assert.equal(row.preference, undefined)
})

test('服务版提交失败或缺失值班接口时不回落到本地执行', (t) => {
  const s = context()
  const q = new tasks.WorkQueue()
  const input = assignment(s.company().staff[0].id)
  const before = structuredClone(s.read())
  s.submit = () => {
    throw Error('后台停机')
  }
  assert.throws(() => q.start(s, input), /停机/)
  delete s.submit
  globalThis.document = { querySelector: () => ({ dataset: { token: 'duty' } }) }
  t.after(() => {
    delete globalThis.document
  })
  assert.throws(() => q.start(s, input), /后台未连接/)
  assert.deepEqual(s.read(), before)
  assert.equal(q.running.size, 0)
  delete globalThis.document
  s.save = () => false
  assert.throws(() => q.start(s, input), /无法写入/)
  assert.equal(q.running.size, 0)
})

test('服务会议只在成功保存后发送员工与发言编号，失败重试沿用原编号，切换公司不串账', async () => {
  const s = context()
  const c = s.company()
  const key = convene(c)
  const owner = c.staff[0].id
  const speak = (team) =>
    meetings.finishTurn(team, meetings.beginTurn(team, key, 0, 'local', owner))
  assert.equal(
    transactions.commitCompany(s.read(), c.id, speak, () => false, Date.now(), true),
    undefined,
  )
  assert.equal(c.pendingSpeeches, undefined)
  const current = transactions.commitCompany(s.read(), c.id, speak, s.save, Date.now(), true)
  assert.equal(current.employeeSessions, undefined)
  const [{ id }] = current.pendingSpeeches
  assert.equal(reopen(s.read()).state, 'ready')
  assert.doesNotMatch(cloud.prepareSnapshot(current).raw, /pendingSpeeches/)
  const calls = []
  const client = new hosted.SpeechReceipts(s, async (company, command) => {
    calls.push([company, command])
    if (calls.length === 1) throw Error('回执丢失')
    return { session: { owner: command.owner } }
  })
  await client.check()
  await client.check()
  assert.equal(calls.length, 1)
  assert.equal(s.company().pendingSpeeches.length, 1)
  const second = office.makeCompany('另一个公司', true)
  s.save({ active: second.id, companies: [s.company(), second] })
  await client.check(Date.now() + 40000)
  assert.deepEqual(calls[0], [c.id, { op: 'record', kind: 'reply', owner, id }])
  assert.deepEqual(calls[1], calls[0])
  assert.equal(s.read().active, second.id)
  assert.equal(s.company().pendingSpeeches, undefined)
  assert.equal(s.company().employeeSessions, undefined)
  client.clear()
})

test('服务版选题会开会和时钟发言使用稳定编号，模型回执与 CEO 留言不重复登记', async () => {
  const s = context()
  const c = s.company()
  const begin = await prepare(c)
  const first = transactions.commitCompany(s.read(), c.id, begin, s.save, Date.now(), true)
  assert.equal(first.pendingSpeeches.length, 4)
  const p = first.projects[0]
  const next = transactions.advanceWorkspace(s.read(), p.next, true).fresh
  s.save(next)
  assert.equal(s.company().pendingSpeeches.length, 7)
  assert.equal(new Set(s.company().pendingSpeeches.map((x) => x.id)).size, 7)
  const reply = projects.askModel(
    s.current(),
    Date.now(),
    { message: '请发言', target: 'editor', challenge: false },
    'writer',
  )
  projects.recordReply(s.company(), s.current(), reply.id, Date.now(), '已回复', {
    input: 1,
    output: 1,
  })
  projects.speak(s.company(), s.current(), Date.now(), '会后补充', 'all', false)
  assert.equal(s.company().pendingSpeeches.length, 7)
  assert.equal(s.company().employeeSessions, undefined)
})

test('未授权的临时资料有上限，撤回可复用容量，关闭后释放', () => {
  const s = context()
  const c = s.company()
  const q = new tasks.WorkQueue()
  const item = { ...assignment(c.staff[0].id), authorized: false }
  for (let i = 0; i < 32; i++) q.start(s, item)
  assert.throws(() => q.start(s, item), /32 份/)
  q.stop(s.company(), s.company().tasks[0])
  const task = q.start(s, item)
  assert.ok(q.pending(c.id, task))
  q.clear()
  assert.equal(q.pending(c.id, task), undefined)
  assert.equal(s.company().employeeSessions, undefined)
})

test('本地分工中的同伴复用会话，主管汇总不占用同伴的队列', async () => {
  const s = context()
  const plan = planning.recommend(s.company(), planning.allSkills)
  const q = new tasks.WorkQueue()
  q.start(s, { ...assignment(plan.lead.id), plan, prompt: planning.missionExample })
  await tick()
  assert.equal(s.company().tasks[0].state, 'review')
  assert.equal(employeeSession(s.company(), plan.lead.id).turns, 2)
  const repeated = plan.parts.find(
    (p, index, parts) => parts.findIndex((x) => x.member.id === p.member.id) !== index,
  )
  assert.equal(employeeSession(s.company(), repeated.member.id).turns, 2)
  assert.equal(s.company().employeeSessions.length, 4)
})

test('排队期间替换输入不能更改已授权的资料', async () => {
  const s = context()
  const editor = s.company().staff[2].id
  const gate = Promise.withResolvers()
  const occupied = queue.localTurns.run(s.company().id, editor, signal(), () => gate.promise)
  const a = assignment(editor)
  new tasks.WorkQueue().start(s, a)
  a.source.text = '这是没有授权的新资料。'
  gate.resolve()
  await occupied
  await tick()
  const task = s.company().tasks[0]
  assert.equal(task.state, 'review')
  assert.doesNotMatch(task.work.body, /没有授权的新资料/)
  assert.match(task.work.body, /首篇文章|首发|选题会/)
})

test('两种会议的模型请求传递实际发言员工，返回时不重记脚本轮次', async (t) => {
  const requests = []
  for (const [name, value] of Object.entries({
    document: {
      querySelector: () => ({
        dataset: { token: 'office', model: 'writer', destination: 'local' },
      }),
    },
    localStorage: { getItem: () => 'a'.repeat(48) },
    fetch: async (_url, options) => {
      const data = JSON.parse(options.body)
      requests.push(data)
      if (!data.ticket) return Response.json({ jobs: [] })
      const { id, target, kind, scope } = data.ticket
      return Response.json({
        jobs: [
          {
            id,
            target,
            kind,
            owner: scope.owner,
            status: 'done',
            result: { output: { body: '模型发言' } },
          },
        ],
      })
    },
  })) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name)
    Object.defineProperty(globalThis, name, { configurable: true, value })
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, name, previous)
      else delete globalThis[name]
    })
  }
  const s = context()
  const c = s.company()
  const key = convene(c)
  const owner = c.staff[3].id
  const turn = meetings.beginTurn(c, key, 0, 'model', owner)
  const modelFor = workspace.modelFor(c.id, s.company, () => {}, signal())
  const output = await modelFor(turn.by, turn.prompt, turn.source, signal(), 'reply', key)
  meetings.finishTurn(c, turn, output)
  const request = requests.find((x) => x.action === 'submit')
  assert.equal(request.ticket.scope.owner, owner)
  assert.equal(request.ticket.scope.company, c.id)
  assert.equal(request.ticket.target, key)
  assert.equal(request.ticket.kind, 'reply')
  assert.equal(c.employeeSessions, undefined)
  assert.equal(c.pendingSpeeches, undefined)
  const open = await prepare(c)
  transactions.commitCompany(s.read(), c.id, open, s.save, Date.now(), true)
  let ticket
  s.submit = (next, job) => {
    ticket = job
    s.save(next)
  }
  new team.TeamQueue().ask(s, s.current().id, {
    message: '封面可用吗？',
    target: 'designer',
    challenge: true,
  })
  assert.equal(ticket.scope.owner, owner)
  assert.equal(ticket.scope.company, c.id)
  assert.equal(ticket.kind, 'reply')
  assert.equal(s.company().employeeSessions, undefined)
  assert.equal(s.company().pendingSpeeches.length, 4)
})

test('离开页面后，迟到的服务回执不能清除尚未确认的发言', async () => {
  const s = context(),
    c = s.company()
  const owner = c.staff[0].id
  const gate = Promise.withResolvers()
  sessions.stageSpeeches(c, () => {
    for (let i = 0; i < sessions.maxPendingSpeeches; i++)
      sessions.scriptedSpeech(c, owner, 'm3-project-' + i)
    assert.throws(() => sessions.scriptedSpeech(c, owner, 'm3-project-70'), /已满/)
  })
  let calls = 0
  const client = new hosted.SpeechReceipts(s, async () => {
    calls++
    return gate.promise
  })
  const pending = client.check()
  await client.check()
  assert.equal(calls, 1)
  client.clear()
  gate.resolve({ session: { owner } })
  await pending
  assert.equal(s.company().pendingSpeeches.length, sessions.maxPendingSpeeches)
  assert.equal(s.company().employeeSessions, undefined)
})

test('等待期间撤销工具授权，执行前重新核对员工设置', async () => {
  const s = context()
  const owner = s.company().staff[0].id
  const gate = Promise.withResolvers()
  const busy = queue.localTurns.run(s.company().id, owner, signal(), () => gate.promise)
  new tasks.WorkQueue().start(s, assignment(owner))
  s.company().staff[0].agent = { model: null, system: '', tools: [] }
  gate.resolve()
  await busy
  await tick()
  assert.equal(s.company().tasks[0].state, 'failed')
  assert.equal(s.company().tasks[0].work.body, undefined)
  assert.equal(employeeSession(s.company(), owner), undefined)
})
