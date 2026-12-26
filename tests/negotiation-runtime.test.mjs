import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { openEmployeeRepository } from '../backend/dist/modules/employees/application/recovery.js'
import { board } from '../backend/dist/modules/employees/adapters/board.js'
import { key, settings, people, fixture, replies, call } from './work-order-fixture.mjs'

const source = [
  '周六下午两点，山野书店在二楼举办开放日。',
  '初稿：预约名额为 36 人。',
  '确认：预约名额为 28 人。',
  '入场时请出示预约码。',
].join('\n')
const order = {
  op: 'submit',
  id: 'book',
  approved: true,
  owner: 'lin',
  engine: 'local',
  negotiation: true,
  goal: '协商处理预约人数分歧，交付核对结果。',
  source,
  employees: people.slice(0, 3),
  grants: [],
  limit: 11,
}
const { negotiation, ...common } = order
const model = {
  ...common,
  engine: 'model',
  limit: 7,
  routes: order.employees.map(({ id }) => ({
    owner: id,
    model: settings.model,
    alias: settings.model,
    destination: new URL(settings.endpoint).origin,
  })),
}
const versions = (t) => t.history.filter((e) => e.type === 'plan')
const done = (tasks) => tasks[0]?.phase === 'done'
function snapshot(path, value) {
  const db = new DatabaseSync(path)
  try {
    if (value === undefined)
      return db.prepare('SELECT body FROM m72_state WHERE scope=?').get(key).body
    db.prepare('UPDATE m72_state SET body=? WHERE scope=?').run(value, key)
  } finally {
    db.close()
  }
}

test('M74 协商演练准入与旧单重放指纹互不混用', async (t) => {
  const f = fixture(t)
  for (const request of [
    { ...order, approved: false },
    { ...order, negotiation: 1 },
    { ...order, parallelReviews: true },
    { ...order, limit: 10 },
    { ...order, employees: people.slice(0, 2) },
    { ...order, employees: people.slice(0, 4) },
    { ...model, negotiation: true },
  ])
    await assert.rejects(f.request(request))
  assert.equal((await f.request()).tasks.length, 0)
  await f.request(order)
  await assert.rejects(f.request(common), /同编号/)
  await f.request(order)
  const { tasks, sessions } = await f.read(done)
  assert.equal(tasks.length, 4)
  assert.equal(sessions.length, 3)
  assert.equal(
    tasks.reduce((n, t) => n + t.attempts, 0),
    11,
  )
  assert.deepEqual(
    versions(tasks[0]).map((e) => e.version),
    [1, 2],
  )
  assert.match(tasks[0].result, /〔第 3 行〕确认：预约名额为 28 人/)
  assert.doesNotMatch(tasks[0].result, /36 人/)
  assert.deepEqual(f.ledger().jobs, [])
})

test('M74 改派后重启只做争议项，保留会话与首版证据，长原文不反复回传', async (t) => {
  const f = fixture(t)
  const releaseB = f.gate()
  const job = { ...order, source: source + '\n' + '合成补充资料'.repeat(900) }
  await f.request(job)
  await f.read((tasks) => replies(tasks[0]).length === 1)
  const releaseA = f.gate('he')
  await releaseB()
  const mid = await f.read((tasks) => versions(tasks[0]).length === 2)
  assert.equal(mid.tasks[0].phase, 'waiting')
  assert.equal(mid.tasks.at(-1).phase, 'queued')
  assert.equal(mid.tasks.at(-1).owner, 'he')
  assert.equal(mid.tasks[1].owner, 'he')
  assert.equal(replies(mid.tasks[0]).find((e) => e.peer === 'yan').outcome, 'help')
  const status = async () => (await f.request({ op: 'workStatus' })).items
  const midStatus = await status()
  const old = midStatus.find((r) => r.owner === 'yan')
  assert.equal(old.state, 'history')
  assert.match(old.step, /已改派/)
  assert.equal(midStatus.find((r) => r.id === mid.tasks[1].id).state, 'done')
  assert.equal(midStatus.find((r) => r.id === mid.tasks.at(-1).id).state, 'queued')
  const retained = mid.tasks[1].session
  f.close()
  await releaseA()
  const saved = snapshot(f.path)
  const raw = JSON.parse(saved)
  const branches = raw.tasks.slice(1)
  const read = raw.tasks[0].history.find((e) => e.type === 'tool' && e.name === 'read_source')
  const copies = branches.flatMap((t) => t.history.filter((e) => 'readFromRoot' in e))
  assert.equal(copies.length, 2)
  assert.ok(copies.every((e) => e.readFromRoot === read.call && !('text' in e)))
  copies[0].readFromRoot = 'wrong'
  snapshot(f.path, JSON.stringify(raw))
  assert.throws(() => openEmployeeRepository(f.path), /员工运行记录无效/)
  snapshot(f.path, saved)
  for (const e of copies) {
    delete e.readFromRoot
    e.text = read.text
  }
  t.diagnostic(
    '重启前两条重复读取记录减少 ' +
      (Buffer.byteLength(JSON.stringify(raw)) - Buffer.byteLength(saved)) +
      ' B',
  )
  assert.ok(branches.every((t) => !('source' in t) && t.sourceFromRoot === job.id))
  assert.ok(raw.tasks[0].history.filter((e) => e.name === 'plan_work').every((e) => !('args' in e)))
  f.open()
  const end = await f.read(done)
  const final = await status()
  assert.equal(final.filter((r) => r.state === 'done').length, 3)
  assert.equal(final.find((r) => r.id === old.id).state, 'history')
  assert.equal(end.tasks.find((q) => q.id === old.id).phase, 'help')
  assert.equal(end.tasks[3].session, retained)
  assert.equal(end.sessions.find((s) => s.owner === 'he').turns, 4)
  assert.equal(end.tasks.length, 4)
  assert.equal(end.tasks[0].attempts, 5)
  assert.equal(end.tasks[0].history.filter((e) => e.type === 'finish').length, 1)
  assert.equal(replies(end.tasks[0]).filter((e) => e.part === '时间地点').length, 1)
  assert.match(end.tasks[0].result, /28 人/)
  assert.equal(JSON.stringify(end).split('合成补充资料').length - 1, 900)
  assert.deepEqual(await f.request({ ifRevision: end.revision }), {
    unchanged: true,
    revision: end.revision,
  })
  assert.deepEqual((await f.request(job)).tasks, end.tasks)
  assert.equal((await f.request({ company: 'another' })).tasks.length, 0)
  t.diagnostic(
    '看板 ' +
      Buffer.byteLength(JSON.stringify(end)) +
      ' B，原文 ' +
      Buffer.byteLength(job.source) +
      ' B，未变响应 ' +
      Buffer.byteLength(JSON.stringify(await f.request({ ifRevision: end.revision }))) +
      ' B',
  )
})

test('M74 两单并发按单处理，数值相同直接交稿，缺少确认只求助', async (t) => {
  const f = fixture(t)
  await Promise.all([
    f.request({ ...order, source: source.replace('36', '42').replace('28', '42') }),
    f.request({
      ...order,
      id: 'incomplete',
      source: source.replace('确认：预约名额为 28 人。', ''),
    }),
  ])
  const all = await f.read(
    (tasks) => done(tasks) && tasks.find((t) => t.id === 'incomplete')?.phase === 'help',
  )
  assert.equal(all.sessions.length, 3)
  for (const session of all.sessions) {
    const tasks = all.tasks.filter((q) => q.owner === session.owner)
    assert.ok(tasks.every((q) => q.session === session.id))
    assert.equal(tasks.length, 2)
  }
  assert.equal(versions(all.tasks[0]).length, 1)
  assert.match(all.tasks[0].result, /42 人/)
  assert.doesNotMatch(JSON.stringify(all.tasks.filter((q) => q.root === 'incomplete')), /42 人/)
  assert.equal(all.tasks.filter((q) => q.parent).length, 4)
})

test('M74 恢复拒绝错版、子单互换、篡改结果及被替代的伪回信', async (t) => {
  const f = fixture(t)
  await f.request(order)
  await f.read(done)
  f.close()
  const body = snapshot(f.path)
  for (const edit of [
    (a) => {
      a[0].phase = 'waiting'
    },
    (a) => {
      versions(a[0])[1].version = 1
    },
    (a) => {
      a[3].history[0].part = '时间地点'
    },
    (a) => {
      a[3].result = '虚假材料'
    },
    (a) => {
      replies(a[0]).find((e) => e.outcome === 'help').outcome = 'done'
    },
    (a) => {
      a[0].history.push(replies(a[0]).at(-1))
    },
  ]) {
    const raw = JSON.parse(body)
    edit(raw.tasks)
    snapshot(f.path, JSON.stringify(raw))
    assert.throws(() => openEmployeeRepository(f.path), /员工运行记录无效/)
  }
  snapshot(f.path, body)
  f.open()
  assert.equal((await f.request()).tasks[0].phase, 'done')
})

test('M74 撤权停止待回信员工，重启后不能继续派发或重建已清除的单号', async (t) => {
  const f = fixture(t)
  const release = f.gate()
  await f.request(order)
  await f.read((tasks) => replies(tasks[0]).length === 1)
  await f.request({ op: 'restrict', people: [], permits: [] })
  await release()
  f.close()
  f.open()
  const { tasks } = await f.request()
  assert.equal(tasks[0].phase, 'stopped')
  assert.equal(tasks.length, 3)
  assert.equal(tasks[2].phase, 'stopped')
  await f.request({ op: 'remove', id: order.id, approved: true })
  await assert.rejects(f.request(order), /已被清除/)
})

function controlled(t, mode) {
  const seen = []
  const f = fixture(t, async (_url, opts) => {
    const request = JSON.parse(opts.body)
    const input = JSON.parse(request.messages.at(-1).content)
    const { employee, history } = input
    seen.push({ ...input, tools: request.tools.map((e) => e.function.name) })
    const assignment = history.find((e) => e.type === 'received')
    if (assignment) {
      if (assignment.version === 3) return call('finish', { text: '凭预约码入场' })
      if (employee === '阿言') return call('help', { text: '两个版本的名额冲突，建议核实修订版。' })
      if (assignment.version === 2 && mode === 'lost') throw Error('合成断开')
      return call('finish', { text: assignment.version === 1 ? '周六下午两点' : '确认 28 人' })
    }
    if (!history.length) return call('list_employees')
    const current = history.find((e) => e.type === 'plan')
    if (!current)
      return call('plan_work', {
        base: 0,
        reason: '拆分独立问题',
        requests: [
          { part: '时间', to: 'he', text: '日期核实' },
          { part: '人数', to: 'yan', text: '人数核实' },
        ],
      })
    const disputed = history.find((e) => e.type === 'reply' && e.outcome === 'help')
    if (current.version === 1 && disputed && mode !== 'early')
      return call('plan_work', {
        base: 1,
        reason: '复查变更',
        requests: [{ part: disputed.part, to: 'he', text: '请查看修订版' }],
      })
    if (current.version === 2 && mode === 'extend')
      return call('plan_work', {
        base: 2,
        reason: '名额缩减后需要核对入场规则',
        requests: [{ part: '入场', to: 'yan', text: '请查明入场要求' }],
      })
    return call('finish', { text: mode === 'early' ? '未核实的交稿' : '周六下午两点，28 人。' })
  })
  f.ledger({ action: 'limit', target: '', calls: mode === 'extend' ? 9 : 7, usd: null })
  return { ...f, seen }
}

test('M74 受控模型按建议换人，当前上下文排除旧回信与兄弟分项，七轮独立计量', async (t) => {
  const f = controlled(t, 'revise')
  await f.request(model)
  const end = await f.read(done)
  assert.equal(f.seen.length, 7)
  assert.ok(f.seen[1].tools.includes('plan_work'))
  const workers = f.seen.filter((s) => s.employee !== '林夏')
  assert.ok(workers.every((s) => !s.tools.includes('plan_work')))
  const first = workers.find((s) => s.employee === '阿禾' && s.history[0].version === 1)
  assert.doesNotMatch(JSON.stringify(first.history), /人数核实|复查变更/)
  assert.match(
    JSON.stringify(
      f.seen.find((s) => s.employee === '林夏' && s.history.some((e) => e.version === 1)).history,
    ),
    /两个版本的名额冲突/,
  )
  const last = f.seen.at(-1).history
  assert.deepEqual(
    last.filter((e) => e.type === 'reply').map((e) => [e.version, e.part, e.peer]),
    [
      [1, '时间', 'he'],
      [2, '人数', 'he'],
    ],
  )
  assert.doesNotMatch(JSON.stringify(last), /两个版本的名额冲突/)
  assert.equal(f.ledger().totals.used, 7)
  assert.equal(end.tasks[1].session, end.tasks[3].session)
  assert.equal(end.sessions.length, 3)
})

test('M74 第三版新增入场核对，同时沿用前两版结果，到上限不再开放拆解', async (t) => {
  const f = controlled(t, 'extend')
  await f.request({ ...model, limit: 12 })
  const result = await f.read(done)
  assert.equal(versions(result.tasks[0]).length, 3)
  assert.equal(result.tasks.length, 5)
  assert.equal(result.sessions.length, 3)
  const last = f.seen.at(-1)
  assert.ok(!last.tools.includes('plan_work'))
  assert.deepEqual(
    last.history.filter((e) => e.type === 'reply').map((e) => [e.version, e.part]),
    [
      [1, '时间'],
      [2, '人数'],
      [3, '入场'],
    ],
  )
  assert.equal(f.ledger().totals.used, 9)
})

test('M74 模型在分项仍需帮助时强行交稿转为求助，拒绝正文不会写入结果', async (t) => {
  const f = controlled(t, 'early')
  await f.request(model)
  const { tasks } = await f.read((tasks) => tasks[0].phase === 'help')
  assert.match(tasks[0].result, /人数.*无法交稿/)
  assert.doesNotMatch(JSON.stringify(tasks), /未核实的交稿/)
  assert.equal(f.ledger().totals.used, 5)
})

test('M74 改派后模型失联，停服重开后等待人工核账且不重发', async (t) => {
  const f = controlled(t, 'lost')
  await f.request(model)
  await f.read((tasks) => tasks.at(-1).phase === 'uncertain')
  f.close()
  f.open()
  const { tasks } = await f.request()
  const last = tasks.at(-1)
  assert.equal(last.phase, 'uncertain')
  assert.equal(tasks[0].phase, 'waiting')
  assert.equal(versions(tasks[0]).length, 2)
  const result = await f.request({
    op: 'resolve',
    id: last.id,
    call: last.pending.id,
    approved: true,
  })
  assert.equal(result.tasks[0].phase, 'stopped')
  assert.equal(f.ledger().totals.used, 6)
  assert.equal(f.seen.length, 6)
})

test('M74 未转交的子单及其下游不在看板中返回正文，其他分项不受影响', async () => {
  const task = {
    phase: 'done',
    result: '受限内容',
    goal: '受限内容',
    history: [{ type: 'received', call: 'one', text: '受限内容' }],
  }
  const state = {
    tasks: [
      { id: 'book', history: [{ type: 'reply', call: 'one', peer: 'he', outcome: 'withheld' }] },
      { ...task, id: 'first', parent: 'book', owner: 'he' },
      { ...task, id: 'delegated', parent: 'first', owner: 'wu' },
      {
        id: 'other',
        parent: 'book',
        owner: 'yan',
        result: '正常意见',
        history: [{ type: 'received', call: 'one' }],
      },
    ],
    sessions: [],
    employees: [],
  }
  const result = await board(state, {})
  assert.doesNotMatch(JSON.stringify(result), /受限内容/)
  assert.equal(result.tasks[3].result, '正常意见')
  assert.equal(state.tasks[1].result, '受限内容')
})
