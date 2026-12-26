import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { setImmediate as tick } from 'node:timers/promises'
import { openEmployeeRepository } from '../backend/dist/modules/employees/application/recovery.js'
import { spaceOf } from '../backend/dist/modules/employees/application/sessions.js'
import { openHarness } from '../backend/dist/modules/employees/runtime.js'

const client = 'a'.repeat(48)
const company = 'workshop'
const key = JSON.stringify([client, company])
const space = spaceOf(key)
const max = 64 + 512

const person = (id) => ({
  id,
  name: id,
  role: '编辑',
  profile: { system: '', model: null, tools: ['build_brief'] },
})
const snapshot = (size) => ({
  company,
  employees: [],
  grants: [],
  tasks: [],
  sessions: Array.from({ length: size }, (_, i) => ({
    owner: 'e' + i,
    id: 's' + i,
    turns: 1,
    created: 1,
    updated: 1,
  })),
})
function submit(id, ...ids) {
  return {
    op: 'submit',
    id,
    approved: true,
    owner: ids[0],
    employees: ids.map(person),
    engine: 'local',
    goal: '核查原文',
    source: '本周交付 12 份。',
    grants: [],
    limit: 12,
  }
}
function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'consors-capacity-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  return join(root, 'employee.sqlite')
}
function app(t, path) {
  const service = openHarness({ path, settings: {}, duty: {} })
  t.after(() => service.close())
  const call = (body) => service.request({ client, company, ...body })
  async function run(command) {
    await call(command)
    for (let i = 0; i < 100; i++) {
      await tick()
      const board = await call({ op: 'read', company: command.company ?? company })
      const task = board.tasks.find((item) => item.id === command.id)
      if (['done', 'help'].includes(task?.phase)) return { board, task }
    }
    assert.fail('本地工作单未结束')
  }
  return { call, run, close: () => service.close() }
}

test('会话容量 · 完整在职与离岗范围可用，新增受限不影响原员工、其他公司和重启', async (t) => {
  const path = fixture(t)
  const db = openEmployeeRepository(path)
  db.write(key, snapshot(max - 1))
  db.close()
  const service = app(t, path)
  const last = await service.run(submit('last', 'e575'))
  assert.equal(last.task.phase, 'done')
  assert.equal(last.board.sessions.length, max)
  const owners = last.board.sessions.map((row) => row.owner)
  assert.equal((await service.call({ op: 'sessions', owners })).sessions.length, max)
  const blocked = await service.run(submit('overflow', 'next'))
  assert.equal(blocked.task.phase, 'help')
  assert.equal(blocked.task.attempts, 0)
  assert.equal(blocked.task.session, undefined)
  assert.match(blocked.task.result, /会话数已达上限/)
  await assert.rejects(
    service.call({ op: 'record', kind: 'reply', owner: 'next', id: 'speech' }),
    /会话数已达上限/,
  )
  const { session } = await service.call({ op: 'record', kind: 'reply', owner: 'e0', id: 'speech' })
  assert.equal(session.id, 's0')
  assert.equal(session.turns, 2)
  const other = await service.run({ ...submit('overflow', 'next'), company: 'other' })
  assert.equal(other.task.phase, 'done')
  service.close()
  const again = app(t, path)
  const { task, board } = await again.run(submit('later', 'e0'))
  assert.equal(task.phase, 'done')
  assert.equal(task.session, 's0')
  assert.equal(board.tasks.find((item) => item.id === 'overflow').attempts, 0)
})

test('会话容量 · 协作子单不能开新会话时答复上级，轮次耗尽也只阻止本人', async (t) => {
  const path = fixture(t)
  const db = openEmployeeRepository(path)
  const state = snapshot(max)
  state.sessions[1].turns = Number.MAX_SAFE_INTEGER
  db.write(key, state)
  db.close()
  const service = app(t, path)
  const { task, board } = await service.run(submit('review', 'e0', 'next'))
  const child = board.tasks.find((item) => item.parent === task.id)
  assert.equal(child.phase, 'help')
  assert.equal(child.attempts, 0)
  assert.match(child.result, /会话数已达上限/)
  assert.equal(task.phase, 'help')
  assert.ok(task.history.some((entry) => entry.type === 'reply' && entry.peer === 'next'))
  const exhausted = await service.run(submit('exhausted', 'e1'))
  assert.equal(exhausted.task.phase, 'help')
  assert.match(exhausted.task.result, /会话轮次已达上限/)
  assert.equal((await service.run(submit('ok', 'e2'))).task.phase, 'done')
})

test('旧档 · 保留超限的历史会话，内联防重列表迁移后只按复合主键查找', async (t) => {
  const path = fixture(t)
  const raw = new DatabaseSync(path)
  const state = snapshot(max + 1)
  state.employees = [person('obsolete')]
  state.removed = Array.from({ length: 2048 }, (_, i) => 'archived' + i)
  raw.exec('CREATE TABLE m72_state(scope TEXT PRIMARY KEY, body TEXT NOT NULL) STRICT')
  raw.prepare('INSERT INTO m72_state VALUES(?,?)').run(key, JSON.stringify(state))
  raw.close()
  const service = app(t, path)
  for (const id of ['archived0', 'archived2047'])
    await assert.rejects(service.call(submit(id, 'e0')), /已被清除/)
  const { board, task } = await service.run(submit('existing', 'e576'))
  assert.equal(task.phase, 'done')
  assert.equal(task.session, 's576')
  assert.equal(board.sessions.length, max + 1)
  assert.deepEqual(board.employees.map((e) => e.id), ['e576'])
  service.close()
  const inspect = new DatabaseSync(path)
  try {
    const body = inspect.prepare('SELECT body FROM m72_state WHERE scope=?').get(key).body
    assert.doesNotMatch(body, /archived|removed|obsolete/)
    const sql = 'SELECT 1 FROM employee_removed WHERE space=? AND id=?'
    const plan = inspect.prepare('EXPLAIN QUERY PLAN ' + sql).get(space, 'archived1')
    assert.match(plan.detail, /SEARCH .*PRIMARY KEY.*space=.*id=/)
    assert.equal(inspect.prepare('SELECT count(*) AS n FROM employee_removed').get().n, 2048)
  } finally {
    inspect.close()
  }
})

test('清除工作单 · 按存量团队保留授权配置，旧编号重启后仍拒绝，整空间删除级联', async (t) => {
  const path = fixture(t)
  const service = app(t, path)
  const old = submit('old', 'former', 'shared')
  const { task } = await service.run(old)
  assert.equal(task.phase, 'done')
  await service.run(submit('kept', 'shared'))
  const result = await service.call({ op: 'remove', id: 'old', approved: true })
  assert.deepEqual(result.employees.map((e) => e.id), ['shared'])
  assert.ok(result.sessions.some((s) => s.owner === 'former' && s.id === task.session))
  await assert.rejects(service.call(old), /已被清除/)
  service.close()
  const again = app(t, path)
  await assert.rejects(again.call(old), /已被清除/)
  const other = await again.run({ ...old, client, company: 'other' })
  assert.equal(other.task.phase, 'done')
  await again.call({ op: 'remove', id: 'old', approved: true, company: 'other' })
  again.close()
  const db = openEmployeeRepository(path)
  try {
    assert.equal(db.read(key).removed, undefined)
    assert.ok(db.wasRemoved(key, 'old'))
    db.remove(key)
    assert.equal(db.wasRemoved(key, 'old'), false)
    assert.ok(db.wasRemoved(JSON.stringify([client, 'other']), 'old'))
  } finally {
    db.close()
  }
})

test('0.74 分表旧档 · 防重记录与快照同事务，写入失败不产生虚假已删除记录', (t) => {
  const path = fixture(t)
  const seed = openEmployeeRepository(path)
  seed.write(key, snapshot(1))
  seed.close()
  const raw = new DatabaseSync(path)
  const body = JSON.parse(raw.prepare('SELECT body FROM m72_state WHERE scope=?').get(key).body)
  body.removed = ['past']
  raw.prepare('UPDATE m72_state SET body=? WHERE scope=?').run(JSON.stringify(body), key)
  raw.exec(`CREATE TRIGGER fail_save BEFORE UPDATE ON m72_state
    WHEN instr(NEW.body, '"failSave"') > 0 BEGIN SELECT RAISE(ABORT,'fail save'); END;`)
  raw.close()
  const db = openEmployeeRepository(path)
  try {
    assert.ok(db.wasRemoved(key, 'past'))
    const state = db.read(key)
    assert.equal(state.removed, undefined)
    const before = db.revision(key)
    assert.throws(() => db.write(key, { ...state, removed: ['lost'], failSave: true }), /fail save/)
    assert.equal(db.wasRemoved(key, 'lost'), false)
    assert.equal(db.revision(key), before)
    assert.deepEqual(db.read(key), state)
  } finally {
    db.close()
  }
})
