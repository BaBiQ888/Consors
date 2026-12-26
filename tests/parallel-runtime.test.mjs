import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { openEmployeeRepository } from '../backend/dist/modules/employees/application/recovery.js'
import { key, settings, people, fixture, replies, call } from './work-order-fixture.mjs'

function local(id = 'event', n = 3) {
  return {
    op: 'submit',
    id,
    approved: true,
    owner: 'lin',
    engine: 'local',
    parallelReviews: true,
    goal: '逐条核对场地、名额、入场与摄影安排。',
    source: '甲店预留 36 席。\n周六两点开放。\n凭预约码入场。\n现场禁止摄影。',
    employees: people.slice(0, n),
    grants: [],
    limit: 4 + 2 * (n - 1),
  }
}
function model() {
  const { parallelReviews, ...order } = local()
  return {
    ...order,
    engine: 'model',
    limit: 5,
    routes: order.employees.map(({ id }) => ({
      owner: id,
      model: settings.model,
      alias: settings.model,
      destination: new URL(settings.endpoint).origin,
    })),
  }
}
const done = (tasks) => tasks.length > 0 && tasks.every((task) => task.phase === 'done')

test('M73 准入核对授权、人数、轮次、引擎和修改后重放', async (t) => {
  const f = fixture(t)
  for (const order of [
    local('pair', 2),
    local('six', 6),
    { ...local(), approved: false },
    { ...local(), limit: 7 },
    { ...local(), parallelReviews: 'true' },
    { ...model(), parallelReviews: true },
  ])
    await assert.rejects(f.request(order))
  assert.equal((await f.request()).tasks.length, 0)
  await f.request(local())
  await assert.rejects(f.request({ ...local(), parallelReviews: false }), /同编号/)
  await f.request(local())
  const board = await f.read(done)
  assert.equal(board.tasks.length, 3)
  assert.equal(board.sessions.length, 3)
  assert.equal(
    board.tasks.reduce((n, t) => n + t.attempts, 0),
    8,
  )
  assert.equal(replies(board.tasks[0]).length, 2)
  assert.deepEqual(f.ledger().jobs, [])
})

test('M73 两张五人单交错运行，只建五个会话，不同问题与结果不串单', async (t) => {
  const f = fixture(t)
  const a = local('book', 5)
  const b = {
    ...local('food', 5),
    source: '乙店有 12 桌。\n周日开张。\n一楼入口。\n只接待预约顾客。',
  }
  await Promise.all([f.request(a), f.request(b), f.request(b)])
  const board = await f.read(done)
  assert.equal(board.tasks.length, 10)
  assert.equal(board.sessions.length, 5)
  assert.equal(new Set(board.sessions.map((s) => s.id)).size, 5)
  for (const s of board.sessions) {
    const own = board.tasks.filter((t) => t.owner === s.owner)
    assert.equal(own.length, 2)
    assert.ok(own.every((t) => t.session === s.id))
    assert.equal(s.turns, s.owner === 'lin' ? 8 : 4)
  }
  for (const [id, expected, secret] of [
    ['book', '甲店', '乙店'],
    ['food', '乙店', '甲店'],
  ]) {
    const root = board.tasks.find((t) => t.id === id)
    assert.equal(replies(root).length, 4)
    assert.ok(root.result.includes(expected))
    assert.ok(!JSON.stringify(board.tasks.filter((t) => t.root === id)).includes(secret))
  }
  assert.equal((await f.request({ company: 'other' })).tasks.length, 0)
  assert.equal(f.ledger().jobs.length, 0)
})

test('M73 收到一份回复后重启，负责人可先做另一单，长原文只保存一个授权字段', async (t) => {
  const f = fixture(t)
  const release = f.gate()
  const order = { ...local(), source: '书店有 36 席。\n开放时间为周六。\n' + '附注'.repeat(2500) }
  await f.request(order)
  const partial = await f.read((tasks) => replies(tasks[0]).length === 1)
  const first = partial.tasks[0]
  assert.equal(first.phase, 'waiting')
  assert.equal(first.attempts, 3)
  const solo = { ...local('other', 1), parallelReviews: false, source: '仅另一张工作单知道的内容' }
  await f.request(solo)
  const interim = await f.read((tasks) => tasks.find((t) => t.id === 'other')?.phase === 'done')
  assert.equal(interim.tasks.find((t) => t.id === 'other').session, first.session)
  assert.equal(interim.tasks[0].phase, 'waiting')
  f.close()
  await release()
  const db = new DatabaseSync(f.path, { readOnly: true })
  try {
    const { body } = db.prepare('SELECT body FROM m72_state WHERE scope=?').get(key)
    const raw = JSON.parse(body)
    const children = raw.tasks.filter((t) => t.parent === order.id)
    assert.equal(children.length, 2)
    assert.ok(children.every((t) => !Object.hasOwn(t, 'source') && t.sourceFromRoot === order.id))
    for (const child of children) {
      delete child.sourceFromRoot
      child.source = order.source
    }
    t.diagnostic(
      '两个分支的快照减少 ' +
        (Buffer.byteLength(JSON.stringify(raw)) - Buffer.byteLength(body)) +
        ' 字节',
    )
  } finally {
    db.close()
  }
  f.open()
  const final = await f.read(done)
  assert.equal(replies(final.tasks[0]).length, 2)
  assert.equal(final.tasks[0].session, first.session)
  assert.equal(final.tasks[0].attempts, 4)
  assert.equal(final.sessions.find((s) => s.owner === 'lin').turns, 6)
  assert.doesNotMatch(final.tasks[0].result, /另一张工作单/)
  assert.ok(
    final.tasks.filter((t) => t.parent).every((t) => !('source' in t) && !('sourceFromRoot' in t)),
  )
  assert.deepEqual((await f.request(order)).tasks, final.tasks)
})

test('M73 拒绝跨单原文引用和与发件记录不符的收件记录，修复后仍可打开', async (t) => {
  const f = fixture(t)
  await f.request({ ...local(), source: '书店开放日资料'.repeat(32) })
  await f.request({ ...local('other'), source: '隔离材料'.repeat(48) })
  await f.read(done)
  f.close()
  function snapshot(body) {
    const db = new DatabaseSync(f.path)
    try {
      if (body === undefined)
        return db.prepare('SELECT body FROM m72_state WHERE scope=?').get(key).body
      db.prepare('UPDATE m72_state SET body=? WHERE scope=?').run(body, key)
    } finally {
      db.close()
    }
  }
  const body = snapshot()
  const original = JSON.parse(body)
  const child = original.tasks.find((task) => task.parent === 'event')
  assert.equal(child.sourceFromRoot, 'event')
  child.sourceFromRoot = 'other'
  snapshot(JSON.stringify(original))
  assert.throws(() => openEmployeeRepository(f.path), /员工运行记录无效/)
  child.sourceFromRoot = 'event'
  child.history[0].text = '别的请求'
  snapshot(JSON.stringify(original))
  assert.throws(() => openEmployeeRepository(f.path), /员工运行记录无效/)
  snapshot(body)
  f.open()
  const recovered = await f.read(done)
  assert.equal(replies(recovered.tasks[0]).length, 2)
  assert.doesNotMatch(recovered.tasks[0].result, /隔离材料/)
})

test('M73 撤权时整单结束，已保存回复保留，其余分支不能在释放后继续', async (t) => {
  const f = fixture(t)
  const release = f.gate()
  await f.request(local())
  await f.read((tasks) => replies(tasks[0]).length === 1)
  await f.request({ op: 'restrict', people: [], permits: [] })
  await release()
  f.close()
  f.open()
  const board = await f.request()
  assert.equal(board.tasks[0].phase, 'stopped')
  assert.equal(replies(board.tasks[0]).length, 1)
  assert.equal(board.tasks.find((t) => t.owner === 'yan').phase, 'stopped')
  assert.ok(!board.sessions.some((t) => t.owner === 'yan'))
  await f.request({ op: 'remove', approved: true, id: 'event' })
  await assert.rejects(f.request(local()), /已被清除/)
})

function provider(t, lose = false) {
  const gates = new Map([
    ['阿禾', Promise.withResolvers()],
    ['阿言', Promise.withResolvers()],
  ])
  const seen = []
  const f = fixture(t, async (_url, options) => {
    const body = JSON.parse(options.body)
    const input = JSON.parse(body.messages.at(-1).content)
    const { employee, history } = input
    seen.push({ input, tools: body.tools.map((t) => t.function.name) })
    if (employee === '林夏') {
      if (!history.length) return call('list_employees')
      if (history.at(-1).name === 'list_employees')
        return call('request_reviews', {
          requests: [
            { to: 'he', text: '仅核对名额' },
            { to: 'yan', text: '仅核对日期' },
          ],
        })
      return call('finish', { text: '汇总了两份意见' })
    }
    await gates.get(employee).promise
    if (lose && employee === '阿言') throw Error('受控断开')
    return call('finish', { text: employee + '已复核' })
  })
  t.after(() => {
    for (const g of gates.values()) g.resolve()
  })
  f.ledger({ action: 'limit', target: '', calls: 5, usd: null })
  return { ...f, seen, finish: (name) => gates.get(name).resolve() }
}
test('M73 受控模型自主选择两位同事，双人在途、逆序回复，五轮分别入账', async (t) => {
  const f = provider(t)
  await f.request(model())
  await f.read((tasks) => tasks.filter((q) => q.phase === 'thinking').length === 2)
  assert.equal(f.seen.length, 4)
  assert.ok(f.seen[1].tools.includes('request_reviews'))
  const textFor = (person) => JSON.stringify(f.seen.find((r) => r.input.employee === person).input)
  assert.doesNotMatch(textFor('阿禾'), /仅核对日期/)
  assert.doesNotMatch(textFor('阿言'), /仅核对名额/)
  f.finish('阿言')
  const mid = await f.read((tasks) => replies(tasks[0]).length === 1)
  assert.equal(mid.tasks[0].phase, 'waiting')
  assert.equal(f.seen.length, 4)
  f.finish('阿禾')
  const end = await f.read(done)
  assert.equal(f.seen.length, 5)
  assert.deepEqual(
    replies(end.tasks[0]).map((e) => e.peer),
    ['yan', 'he'],
  )
  assert.deepEqual(
    f.seen
      .at(-1)
      .input.history.filter((h) => h.type === 'reply')
      .map((h) => h.peer)
      .sort(),
    ['he', 'yan'],
  )
  assert.equal(f.ledger().totals.used, 5)
  assert.equal(end.tasks[0].attempts, 3)
  assert.deepEqual((await f.request(model())).tasks, end.tasks)
})

test('M73 一位同事模型回执不明，重启不重发，人工核对后整单停下', async (t) => {
  const f = provider(t, true)
  await f.request(model())
  await f.read((tasks) => tasks.filter((q) => q.phase === 'thinking').length === 2)
  f.finish('阿言')
  f.finish('阿禾')
  await f.read(
    (tasks) => tasks.some((t) => t.phase === 'uncertain') && replies(tasks[0]).length === 1,
  )
  f.close()
  f.open()
  const board = await f.request()
  const unknown = board.tasks.find((t) => t.phase === 'uncertain')
  assert.equal(board.tasks[0].phase, 'waiting')
  assert.equal(unknown.owner, 'yan')
  assert.equal(unknown.usage.unknown, 1)
  await assert.rejects(f.request({ op: 'resolve', id: unknown.id, call: 'wrong', approved: true }))
  const resolved = await f.request({
    op: 'resolve',
    id: unknown.id,
    call: unknown.pending.id,
    approved: true,
  })
  assert.equal(resolved.tasks[0].phase, 'stopped')
  assert.equal(f.seen.length, 4)
  assert.equal(f.ledger().totals.used, 4)
})
