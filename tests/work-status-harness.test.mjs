import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import { workStatusQuery } from '../backend/dist/modules/employees/adapters/work-status.js'
import { openEmployeeRepository } from '../backend/dist/modules/employees/application/recovery.js'
import { spaceOf } from '../backend/dist/modules/employees/application/sessions.js'
import { describeWork } from '../backend/dist/modules/employees/domain/work-status.js'
import { fixture as workOrders, people } from './work-order-fixture.mjs'

const key = JSON.stringify(['device', 'studio'])
const other = JSON.stringify(['other', 'studio'])
const origin = { kind: 'meeting', id: 'first' }
const task = (id, fields = {}) => ({
  id,
  root: id,
  owner: 'lin',
  phase: 'queued',
  engine: 'model',
  attempts: 0,
  limit: 24,
  updated: 10,
  usage: { input: 0, output: 0, unknown: 0 },
  history: [],
  ...fields,
})
const child = (id, fields = {}) =>
  task(id, { owner: 'he', root: 'root', parent: 'root', ...fields })
const state = (...tasks) => ({ company: 'studio', sessions: [], tasks })
const list = (db, options = {}, scope = key) => db.workStatus(scope, { limit: 51, ...options })

function fixture(t) {
  const folder = mkdtempSync(join(tmpdir(), 'consors-work-status-'))
  const path = join(folder, 'work.sqlite')
  const stores = []
  t.after(() => {
    for (const store of stores) store.close()
    rmSync(folder, { recursive: true, force: true })
  })
  return {
    open() {
      const db = openEmployeeRepository(path)
      stores.push(db)
      return db
    },
    inspect(callback) {
      const raw = new DatabaseSync(path)
      try {
        callback(raw)
      } finally {
        raw.close()
      }
    },
  }
}

test('M76 · 自主单按实际执行人筛选，分项共享整单用量和来源，摘要不带正文或参数', (t) => {
  const db = fixture(t).open()
  db.write(
    key,
    state(
      child('a', { phase: 'uncertain', attempts: 3, pending: { args: { text: '工具参数' } } }),
      child('b', { phase: 'help', attempts: 1 }),
      child('c', { phase: 'done', attempts: 1 }),
      task('root', {
        phase: 'waiting',
        attempts: 2,
        origin,
        source: '原文',
        goal: '目标',
        result: '结果',
        history: [{ type: 'tool', text: '记录' }],
      }),
    ),
  )
  db.write(other, state(task('root', { attempts: 1 }), child('a')))
  const { revision, items } = list(db, { owner: 'lin' })
  assert.equal(db.workStatusRevision(key), revision)
  assert.deepEqual(items, [
    {
      id: 'root',
      root: 'root',
      owner: 'lin',
      kind: 'harness',
      status: 'waiting',
      updated: 10,
      engine: 'model',
      attempts: 2,
      used: 7,
      waiting: 1,
      limit: 24,
      origin,
    },
  ])
  const byHe = list(db, { owner: 'he', limit: 1 })
  assert.deepEqual(byHe.items, [
    {
      ...items[0],
      id: 'a',
      owner: 'he',
      status: 'uncertain',
      attempts: 3,
      waiting: 0,
    },
  ])
  byHe.items[0].origin.id = 'changed'
  const before = db.revision(key)
  db.sessionStore.advance(spaceOf(key), 'lin', 'reply', 'local')
  assert.notEqual(db.revision(key), before)
  assert.deepEqual(list(db, { owner: 'lin' }), { revision, items })
  assert.equal(list(db, { owner: 'he' }).items[0].origin.id, 'first')
  const foreign = list(db, { owner: 'he' }, other)
  assert.equal(foreign.items[0].used, 1)
  assert.equal(foreign.items[0].origin, undefined)
  db.remove(key)
  assert.deepEqual(list(db).items, [])
  assert.deepEqual(list(db, { owner: 'he' }, other), foreign)
})

test('M76 · 根单结束后旧求助只作历史，当前待帮助仍先于更新的历史回信', (t) => {
  const db = fixture(t).open()
  db.write(
    key,
    state(
      child('prior', { phase: 'help', updated: 200 }),
      task('root', { phase: 'done' }),
      task('active', { phase: 'help', updated: 5 }),
    ),
  )
  assert.deepEqual(
    list(db).items.map(({ id, status }) => [id, status]),
    [
      ['active', 'help'],
      ['prior', 'reported'],
      ['root', 'done'],
    ],
  )
  assert.equal(db.read(key).tasks[0].phase, 'help')
})

test('M77 · 补料后原单和求助分项进入历史，清除续单与重启也不重新求助', async (t) => {
  const f = workOrders(t)
  const order = {
    op: 'submit',
    id: 'first',
    approved: true,
    owner: 'lin',
    engine: 'local',
    negotiation: true,
    goal: '核实名额并交稿',
    source: '书店周六两点在小厅举办活动。\n初稿：预约名额为 36 人。',
    employees: people.slice(0, 3),
    grants: [],
    limit: 12,
  }
  const query = { op: 'workStatus', owner: 'lin', limit: 1 }
  await f.request(order)
  await f.read((tasks) => tasks[0]?.phase === 'help')
  const before = await f.request(query)
  assert.equal(before.items[0].state, 'help')
  assert.match(before.items[0].next, /补充资料.*重新授权/)
  const release = f.gate('lin')
  try {
    const accepted = await f.request({
      ...order,
      op: 'continue',
      id: 'second',
      continuedFrom: 'first',
      source: order.source + '\n确认：预约名额为 28 人。',
    })
    assert.deepEqual(accepted, { accepted: true, id: 'second', continuedFrom: 'first' })
    const page = await f.request({ ...query, ifRevision: before.revision })
    assert.equal(page.items[0].id, 'second')
    assert.equal(page.items[0].state, 'queued')
    assert.equal(page.more, true)
    const past = await f.request({ ...query, cursor: page.nextCursor })
    assert.equal(past.more, false)
    const [root] = past.items
    assert.equal(root.root, 'first')
    assert.equal(root.state, 'history')
    assert.equal(root.step, '已补料续办')
    assert.match(root.next, /员工后台.*续办/)
    assert.doesNotMatch(JSON.stringify(past), /second|核实名额|小厅|预约名额|continued/)
    assert.equal((await f.request({ ...query, ifRevision: page.revision })).unchanged, true)
  } finally {
    await release()
  }
  await f.read((tasks) => tasks.some((q) => q.id === 'second' && q.phase === 'done'))
  await f.request({ op: 'remove', id: 'second', approved: true })
  f.close()
  f.open()
  const old = await f.request(query)
  assert.equal(old.items[0].step, '已补料续办')
  const childPage = await f.request({ ...query, owner: 'yan' })
  const [part] = childPage.items
  assert.equal(part.root, 'first')
  assert.equal(part.state, 'history')
  assert.equal(part.step, '根单已结束')
  assert.equal((await f.request()).tasks[0].phase, 'help')
})

test('M78 · 退回与验收保留终态分页，清除原单后仍可定位返工单', async (t) => {
  const f = workOrders(t)
  const order = {
    op: 'submit',
    id: 'initial',
    approved: true,
    owner: 'lin',
    engine: 'local',
    goal: '核对开馆时间',
    source: '旧馆周一九点开门。',
    employees: people.slice(0, 2),
    grants: [],
    limit: 10,
  }
  const query = { op: 'workStatus', owner: 'lin', limit: 1 }
  await f.request(order)
  const [original] = (await f.read((tasks) => tasks[0]?.phase === 'done')).tasks
  assert.match(original.deliveryVersion, /^[a-f0-9]{64}$/)
  const before = await f.request(query)
  assert.equal(before.items[0].state, 'done')
  assert.equal(before.items[0].step, '已交稿，待验收')
  assert.equal(before.items[0].delivery, 'pending')
  assert.match(before.items[0].next, /查看交稿.*验收.*退回/)
  const attention = { op: 'workStatus', attention: true }
  const inbox = await f.request(attention)
  assert.deepEqual(inbox.items.map((row) => row.id), ['initial'])
  assert.equal((await f.request({ ...attention, ifRevision: inbox.revision })).unchanged, true)
  await assert.rejects(f.request({ ...attention, owner: 'lin' }), /筛选/)
  await assert.rejects(f.request({ ...attention, attention: 'true' }), /筛选/)
  const fields = [
    'id', 'kind', 'label', 'next', 'owner', 'progress', 'reason', 'root', 'source', 'state',
    'step', 'updated',
  ]
  const deliveryFields = ['delivery', ...fields]
  assert.deepEqual(Object.keys(before.items[0]).sort(), deliveryFields)
  const release = f.gate('lin')
  let page
  try {
    await f.request({
      ...order,
      op: 'rework',
      id: 'replacement',
      reworkOf: original.id,
      deliveryVersion: original.deliveryVersion,
      source: '新馆周二十点开门。',
      feedback: '改按新馆通知核对。',
    })
    page = await f.request({ ...query, ifRevision: before.revision })
    assert.deepEqual(Object.keys(page.items[0]).sort(), fields)
    assert.equal(page.items[0].id, 'replacement')
    assert.deepEqual((await f.request({ ...attention, ifRevision: inbox.revision })).items, [])
    assert.equal(page.items[0].state, 'queued')
    assert.match(page.items[0].label, /本地演练.*返工单/)
    assert.doesNotMatch(JSON.stringify(page), /initial|reworkOf|feedback|新馆|旧馆|开馆时间/)
    const past = await f.request({ ...query, cursor: page.nextCursor })
    assert.deepEqual(Object.keys(past.items[0]).sort(), deliveryFields)
    assert.equal(past.items[0].delivery, 'returned')
    assert.equal(past.more, false)
    assert.equal(past.items[0].root, 'initial')
    assert.equal(past.items[0].state, 'done')
    assert.equal(past.items[0].step, '已退回返工')
    assert.doesNotMatch(JSON.stringify(past), /replacement|successor|deliveryVersion|review|旧馆/)
    assert.equal((await f.request({ ...query, ifRevision: page.revision })).unchanged, true)
    const [part] = (await f.request({ ...query, owner: 'he' })).items
    assert.equal(part.root, 'initial')
    assert.equal(part.delivery, undefined)
    assert.equal(part.step, '已交稿')
    assert.doesNotMatch(JSON.stringify(part), /验收|退回|返工/)
  } finally {
    await release()
  }
  await f.read((tasks) => tasks.some((q) => q.id === 'replacement' && q.phase === 'done'))
  await assert.rejects(f.request({ ...query, cursor: page.nextCursor }), /刷新/)
  await f.request({ op: 'remove', id: 'initial', approved: true })
  f.close()
  f.open()
  const pending = await f.request(query)
  assert.equal(pending.items[0].step, '已交稿，待验收')
  assert.match(pending.items[0].label, /返工单/)
  const { id, deliveryVersion } = (await f.request()).tasks[0]
  await f.request({ op: 'acceptDelivery', id, deliveryVersion, approved: true })
  assert.deepEqual((await f.request(attention)).items, [])
  const approved = await f.request({ ...query, ifRevision: pending.revision })
  const [item] = approved.items
  assert.deepEqual(Object.keys(item).sort(), deliveryFields)
  assert.equal(item.root, 'replacement')
  assert.equal(item.state, 'done')
  assert.equal(item.step, '已验收')
  assert.equal(item.delivery, 'accepted')
  assert.match(item.label, /返工单/)
  assert.ok(item.updated >= (await f.request()).tasks[0].review.at)
  assert.doesNotMatch(JSON.stringify(approved), /initial|deliveryVersion|review|新馆|旧馆|开馆时间/)
})

test('M78 · 旧表仅回填可验收根单，空稿、待核账及同事分项不误报', (t) => {
  const { open, inspect } = fixture(t)
  const db = open()
  const data = state(
    task('legacy', { phase: 'done', result: '待核对的交稿' }),
    task('empty', { phase: 'done', result: '  ' }),
    task('root', { phase: 'done', result: '暂不能验收' }),
    child('pending', { phase: 'uncertain' }),
    child('reply', { phase: 'done', result: '同事回复' }),
  )
  db.write(key, data)
  db.close()
  inspect((raw) =>
    raw.exec(`
    ALTER TABLE employee_work_status DROP COLUMN delivery;
    ALTER TABLE employee_work_status DROP COLUMN rework;
    CREATE TABLE writes(id TEXT) STRICT;
    CREATE TRIGGER record_update AFTER UPDATE ON employee_work_status
      BEGIN INSERT INTO writes VALUES(NEW.id); END;`),
  )
  const upgraded = open()
  const rows = list(upgraded).items
  assert.deepEqual(rows.filter((row) => row.delivery).map((row) => row.id), ['legacy'])
  const status = (id) => describeWork('harness', rows.find((row) => row.id === id))
  assert.equal(status('legacy').step, '已交稿，待验收')
  for (const id of ['empty', 'root', 'reply'])
    assert.doesNotMatch(JSON.stringify(status(id)), /待验收|已验收|退回/)
  assert.doesNotMatch(JSON.stringify(rows), /待核对的交稿|暂不能验收|同事回复/)
  assert.deepEqual(upgraded.read(key).tasks, data.tasks)
  upgraded.write(key, upgraded.read(key))
  upgraded.close()
  const reopened = open()
  assert.deepEqual(list(reopened).items, rows)
  reopened.close()
  inspect((raw) => {
    assert.deepEqual(raw.prepare('SELECT id FROM writes').all().map((r) => r.id), ['legacy'])
    assert.deepEqual(raw.prepare('PRAGMA foreign_key_check').all(), [])
  })
})

test('M76 · 自主单按活跃、更新时间和编号游标翻页，限制单次读取', (t) => {
  const db = fixture(t).open()
  const phases = ['approval', 'help', 'queued', 'running', 'thinking', 'uncertain', 'waiting']
  db.write(
    key,
    state(
      task('completed', { phase: 'done', updated: 150 }),
      task('stopped', { phase: 'stopped', updated: 100 }),
      ...phases.toReversed().map((phase) => task(phase, { phase })),
      task('latest', { updated: 11 }),
    ),
  )
  for (const owner of [undefined, 'lin']) {
    const ids = []
    let before
    for (let i = 0; i < 6; i++) {
      const { items } = list(db, { owner, limit: 2, before })
      ids.push(...items.map((x) => x.id))
      if (!items.length) break
      const { status, updated, id } = items.at(-1)
      before = { active: phases.includes(status) ? 1 : 0, updated, id }
    }
    assert.deepEqual(ids, ['latest', ...phases, 'completed', 'stopped'])
  }
  for (const limit of [0, -1, 52, 1.5, '1', undefined])
    assert.throws(() => list(db, { limit }), /上限/)
  assert.throws(() => list(db, { owner: '' }), /员工编号/)
  const cursor = { active: 1, updated: 10, id: 'queued' }
  for (const invalid of [{ active: true }, { updated: -1 }, { id: '' }])
    assert.throws(() => list(db, { before: { ...cursor, ...invalid } }), /游标/)
  db.write(
    key,
    state(
      ...Array.from({ length: 60 }, (_, i) => {
        const root = 'r' + Math.floor(i / 10)
        return i % 10 === 0 ? task(root) : child('part' + i, { root, parent: root })
      }),
    ),
  )
  assert.equal(list(db).items.length, 51)
  assert.equal(list(db, { owner: 'he' }).items.length, 51)
})

test('M76 · 来源只能挂在模型根单，不能借来源夹带正文', (t) => {
  const db = fixture(t).open()
  for (const fields of [
    { origin, engine: 'local' },
    { origin: { ...origin, kind: 'other' } },
    { origin: { ...origin, text: '原文' } },
    { origin: { ...origin, id: 'x'.repeat(65) } },
  ])
    assert.throws(() => db.write(key, state(task('root', fields))))
  assert.throws(() => db.write(key, state(task('root'), child('child', { origin }))))
  assert.deepEqual(list(db).items, [])
})

test('M76 · 旧库先恢复未决请求再回填，重启可从快照重建，历史缺项不改写', (t) => {
  const { open, inspect } = fixture(t)
  const old = task('legacy', { phase: 'done', created: 1 })
  for (const field of ['root', 'updated', 'limit', 'attempts']) delete old[field]
  const data = state(old, task('busy', { phase: 'thinking', attempts: 1 }))
  inspect((raw) => {
    raw.exec('CREATE TABLE m72_state(scope TEXT PRIMARY KEY,body TEXT NOT NULL) STRICT')
    raw.prepare('INSERT INTO m72_state VALUES(?,?)').run(key, JSON.stringify(data))
  })
  const db = open()
  const first = list(db)
  assert.equal(first.items[0].status, 'uncertain')
  assert.equal(db.read(key).tasks[1].usage.unknown, 1)
  assert.deepEqual(first.items[1], {
    id: 'legacy',
    root: 'legacy',
    owner: 'lin',
    kind: 'harness',
    status: 'done',
    updated: 1,
    engine: 'model',
    attempts: 0,
    used: 0,
    limit: 0,
    waiting: 0,
  })
  db.close()
  inspect((raw) => raw.exec('DELETE FROM employee_work_status'))
  const reopened = open()
  assert.notEqual(reopened.workStatusRevision(key), first.revision)
  assert.deepEqual(list(reopened).items, first.items)
  assert.deepEqual(reopened.read(key).tasks[0], old)
  assert.equal(reopened.read(key).tasks[1].usage.unknown, 1)
})

test('M76 · 投影写入失败回滚工作版本、快照和删除记录，移除整树不会残留分项', (t) => {
  const { open, inspect } = fixture(t)
  const seed = open()
  const original = state(task('root', { phase: 'waiting' }), child('part'))
  seed.write(key, original)
  seed.close()
  inspect((raw) =>
    raw.exec(`
    CREATE TRIGGER fail_projection BEFORE UPDATE ON employee_work_status
    WHEN NEW.status='done' BEGIN SELECT RAISE(ABORT,'fixture rollback'); END;`),
  )
  const db = open()
  const previous = list(db)
  const changed = db.read(key)
  changed.tasks[1].phase = 'done'
  changed.removed = ['past']
  assert.throws(() => db.write(key, changed), /fixture rollback/)
  assert.deepEqual(list(db), previous)
  assert.deepEqual(db.read(key), original)
  assert.equal(db.wasRemoved(key, 'past'), false)
  assert.throws(() => db.write(key, state(child('orphan'))))
  assert.deepEqual(list(db), previous)
  db.write(key, state())
  assert.deepEqual(list(db).items, [])
  assert.notEqual(db.workStatusRevision(key), previous.revision)
})

test('M76 · 24 项中一名员工多走一轮仅更新分项与根单，四类翻页走排序索引', (t) => {
  const { open, inspect } = fixture(t)
  const seed = open()
  seed.write(
    key,
    state(
      task('root', { phase: 'waiting' }),
      ...Array.from({ length: 23 }, (_, i) => child('part' + i)),
    ),
  )
  seed.close()
  inspect((raw) => {
    raw.exec('CREATE TABLE writes(id TEXT) STRICT')
    for (const action of ['INSERT', 'UPDATE', 'DELETE']) {
      const row = action === 'DELETE' ? 'OLD' : 'NEW'
      raw.exec(`CREATE TRIGGER measure_${action} AFTER ${action} ON employee_work_status
        BEGIN INSERT INTO writes VALUES(${row}.id); END;`)
    }
  })
  const db = open()
  db.write(key, db.read(key))
  const next = db.read(key)
  next.tasks[1].attempts++
  db.write(key, next)
  assert.equal(
    list(db).items.every((item) => item.used === 1),
    true,
  )
  db.close()
  inspect((raw) => {
    assert.deepEqual(
      raw
        .prepare('SELECT id FROM writes ORDER BY id')
        .all()
        .map((x) => x.id),
      ['part0', 'root'],
    )
    assert.deepEqual(raw.prepare('PRAGMA foreign_key_check').all(), [])
    for (const owner of [false, true])
      for (const paged of [false, true]) {
        const args = [spaceOf(key)]
        if (owner) args.push('he')
        if (paged) args.push(0, -10, 'part1')
        const plan = raw
          .prepare('EXPLAIN QUERY PLAN ' + workStatusQuery(owner, paged))
          .all(...args, 10)
          .map((x) => x.detail)
          .join('\n')
        assert.match(plan, owner ? /employee_work_owner/ : /employee_work_recent/)
        assert.match(plan, /SEARCH r USING PRIMARY KEY/)
        assert.doesNotMatch(plan, /SCAN |TEMP B-TREE/)
      }
  })
})
