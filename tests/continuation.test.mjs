import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { fixture, settings, key, people, call } from './work-order-fixture.mjs'
import { priorHelp } from '../backend/dist/modules/employees/domain/continuation.js'
import { openEmployeeRepository } from '../backend/dist/modules/employees/application/recovery.js'

const initial = {
  op: 'submit',
  id: 'original',
  approved: true,
  owner: 'lin',
  employees: people.slice(0, 3),
  engine: 'local',
  negotiation: true,
  goal: '请核对书店预约名额。',
  source: '周六两点在书店二楼举办开放日。\n初稿：预约名额为 36 人。',
  limit: 12,
  grants: [],
}
const updated = {
  ...initial,
  op: 'continue',
  id: 'corrected',
  continuedFrom: initial.id,
  source: initial.source + '\n确认：预约名额为 28 人。',
}
const state = (id, phase) => (tasks) => tasks.some((q) => q.id === id && q.phase === phase)
const remove = (id) => ({ op: 'remove', id, approved: true })

test('M77 未结束的分项和待核对回执不可跨单，其他任务的状态不影响续办', () => {
  const root = { ...initial, root: initial.id, phase: 'help' }
  const child = { id: 'piece', parent: initial.id, root: initial.id, phase: 'uncertain' }
  for (const item of [child, { ...child, phase: 'running' }, { ...child, phase: 'help', pending: {} }])
    assert.throws(() => priorHelp([root, item], updated), /回执/)
  assert.equal(priorHelp([root, { ...child, root: 'other' }], updated), root)
})

test('M77 新资料单必须指向同一范围已求助的根单，拒绝伪造关联', async (t) => {
  const f = fixture(t)
  await assert.rejects(f.request(updated), /求助/)
  await assert.rejects(f.request({ ...initial, continuedBy: 'fake' }))
  const release = f.gate('lin')
  await f.request(initial)
  await assert.rejects(f.request(updated), /求助/)
  await release()
  const { tasks } = await f.read(state('original', 'help'))
  const child = tasks.find((q) => q.parent && q.phase === 'help')
  assert.ok(child)
  for (const change of [
    { op: 'submit' },
    { company: 'another' },
    { client: 'b'.repeat(48) },
    { owner: 'he' },
    { negotiation: false },
    { goal: '改为直接发送邮件' },
    { continuedFrom: child.id },
    { continuedFrom: '' },
    { continuedFrom: null },
    { approved: false },
    { source: '  ' },
    { source: 'x'.repeat(12001) },
    { source: ' ' + initial.source.replaceAll('\n', '\r\n') + '\n' },
    { origin: { kind: 'private', id: 'reference' } },
    { employees: people.slice(0, 2) },
  ]) await assert.rejects(f.request({ ...updated, ...change }))
  const board = await f.request()
  assert.deepEqual(board.tasks, tasks)
  assert.equal(f.ledger().totals.used, 0)
})

test('M77 协商补料经新授权后沿用会话，原证据不变，竞争提交只派一次', async (t) => {
  const f = fixture(t)
  await f.request(initial)
  const before = await f.read(state('original', 'help'))
  const old = before.tasks[0]
  assert.match(old.result, /确认行/)
  const results = await Promise.allSettled([
    f.request(updated),
    f.request({ ...updated, id: 'competing' }),
  ])
  assert.deepEqual(results.map((r) => r.status), ['fulfilled', 'rejected'])
  assert.match(results[1].reason.message, /续办/)
  const after = await f.read(state('corrected', 'done'))
  const previous = after.tasks[0]
  const next = after.tasks.find((q) => q.id === updated.id)
  assert.equal(previous.continuedBy, next.id)
  assert.equal(previous.phase, 'help')
  assert.equal(previous.source, old.source)
  assert.equal(previous.result, old.result)
  assert.deepEqual(previous.history, old.history)
  assert.equal(next.continuedFrom, previous.id)
  assert.equal(next.root, next.id)
  assert.equal(next.session, old.session)
  assert.equal(after.sessions.length, 3)
  assert.match(next.result, /第 3 行〕确认：预约名额为 28 人/)
  assert.equal(after.tasks.filter((q) => q.root === next.id).reduce((n, q) => n + q.attempts, 0), 11)
  await assert.rejects(f.request({ ...updated, continuedFrom: 'other' }), /同编号/)
  await assert.rejects(f.request({ ...updated, id: 'third', continuedFrom: next.id, source: '新' }))
  f.close()
  f.open()
  assert.deepEqual(await f.request(updated), {
    accepted: true,
    id: updated.id,
    continuedFrom: initial.id,
  })
  assert.deepEqual((await f.request()).tasks, after.tasks)
  await f.request(remove(next.id))
  await assert.rejects(f.request({ ...updated, id: 'another' }), /续办/)
  await assert.rejects(f.request(updated), /清除/)
  f.close()
  f.open()
  assert.equal((await f.request()).tasks[0].continuedBy, next.id)
})

function modelOrder() {
  const employees = people.slice(0, 1)
  return {
    ...initial,
    engine: 'model',
    negotiation: undefined,
    employees,
    limit: 3,
    source: '仅旧单可见的备注。名额待定。',
    routes: employees.map(({ id }) => ({
      owner: id,
      alias: settings.model,
      model: settings.model,
      destination: new URL(settings.endpoint).origin,
    })),
  }
}

test('M77 受控决策只得到补料标记，新证据决定交付或再次求助，重放不重复计费', async (t) => {
  const seen = []
  const f = fixture(t, async (_url, { body }) => {
    const input = JSON.parse(JSON.parse(body).messages.at(-1).content)
    seen.push(input)
    if (input.history.length === 0) return call('read_source')
    return input.history.some((item) => item.text.includes('确认 28 人'))
      ? call('finish', { text: '依据第 1 行，确认 28 人。' })
      : call('help', { text: '请给确认记录，旧意见只供委托人查看。' })
  })
  f.ledger({ action: 'limit', target: '', calls: 6, usd: null })
  const old = modelOrder()
  await f.request({ ...old, origin: { kind: 'private', id: 'old_private' } })
  const first = (await f.read(state(old.id, 'help'))).tasks[0]
  const partial = {
    ...old,
    op: 'continue',
    continuedFrom: old.id,
    id: 'more',
    source: '地点已确认。名额仍需核对。',
  }
  for (const change of [
    { source: '' },
    { routes: [] },
    { origin: { kind: 'private', id: 'old_private' } },
    { engine: 'local' },
    { experience: [{ owner: 'lin', session: first.session, id: 'deleted' }] },
  ]) await assert.rejects(f.request({ ...partial, ...change }))
  assert.equal(seen.length, 2)
  await f.request(partial)
  const middle = (await f.read(state('more', 'help'))).tasks[1]
  assert.equal(middle.origin, undefined)
  assert.equal(middle.continuedFrom, old.id)
  const complete = { ...partial, id: 'final', continuedFrom: 'more', source: '确认 28 人。' }
  const receipt = await f.request(complete)
  const result = await f.read(state('final', 'done'))
  assert.equal(result.tasks[2].session, first.session)
  assert.equal(result.tasks[1].continuedBy, 'final')
  assert.equal(result.tasks[2].result, '依据第 1 行，确认 28 人。')
  assert.equal(result.tasks[2].attempts, 2)
  assert.equal(result.sessions.length, 1)
  assert.equal(seen[0].workState.revisedSource, undefined)
  for (const obs of seen.slice(2)) {
    assert.equal(obs.workState.revisedSource, true)
    assert.doesNotMatch(JSON.stringify(obs), /original|old_private|旧单可见|旧意见|continuedFrom/)
  }
  assert.deepEqual(seen[4].history, [])
  assert.doesNotMatch(JSON.stringify(seen.slice(4)), /地点已确认/)
  await f.request(remove('more'))
  f.close()
  f.open()
  assert.deepEqual(await f.request(complete), receipt)
  await assert.rejects(f.request({ ...partial, id: 'again' }), /续办/)
  assert.equal((await f.request()).tasks.length, 2)
  assert.equal(f.ledger().totals.used, 6)
  assert.equal(seen.length, 6)
})

test('M77 重启拒绝丢失、反向不一致或指向自身的续办记录', async (t) => {
  const f = fixture(t)
  await f.request(initial)
  await f.read(state('original', 'help'))
  await f.request(updated)
  await f.read(state('corrected', 'done'))
  f.close()
  function body(value) {
    const db = new DatabaseSync(f.path)
    try {
      if (value === undefined)
        return db.prepare('SELECT body FROM m72_state WHERE scope=?').get(key).body
      db.prepare('UPDATE m72_state SET body=? WHERE scope=?').run(value, key)
    } finally {
      db.close()
    }
  }
  const snapshot = body()
  for (const change of [
    (q) => (q.continuedFrom = 'missing'),
    (q) => (q.continuedFrom = q.id),
    (q) => delete q.continuedFrom,
    (q) => (q.goal = '其他目标'),
  ]) {
    const data = JSON.parse(snapshot)
    change(data.tasks.find((q) => q.id === updated.id))
    body(JSON.stringify(data))
    assert.throws(() => openEmployeeRepository(f.path), /无效/)
  }
  body(snapshot)
  f.open()
  assert.equal((await f.request()).tasks[0].continuedBy, 'corrected')
})

test('M77 摘要落盘失败不会消耗续办资格，重启后可用同编号重新授权', async (t) => {
  const f = fixture(t)
  await f.request(initial)
  const before = await f.read(state(initial.id, 'help'))
  function execute(sql) {
    f.close()
    const db = new DatabaseSync(f.path)
    try {
      db.exec(sql)
    } finally {
      db.close()
      f.open()
    }
  }
  execute(`CREATE TRIGGER reject_followup BEFORE INSERT ON employee_work_status
    WHEN NEW.id = 'corrected' BEGIN SELECT RAISE(ABORT, '拒绝本次写入'); END`)
  await assert.rejects(f.request(updated), /拒绝本次写入/)
  assert.deepEqual((await f.request()).tasks, before.tasks)
  assert.equal((await f.request({ op: 'workStatus', owner: 'lin' })).items[0].state, 'help')
  execute('DROP TRIGGER reject_followup')
  await f.request(updated)
  const { tasks } = await f.read(state(updated.id, 'done'))
  assert.equal(tasks.filter((q) => !q.parent).length, 2)
  assert.equal(tasks[0].continuedBy, updated.id)
})
