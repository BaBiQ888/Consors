import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import { deflateSync } from 'node:zlib'
import { initializeSessionSqlite } from '../backend/dist/modules/employees/adapters/sessions.js'
import { compactReviews, restoreReviews } from '../backend/dist/modules/employees/adapters/review-sources.js'
import {
  initializePayloads,
  needsPayloadSplit,
  payloadRef,
  readPayloads,
  workPayloads,
} from '../backend/dist/modules/employees/adapters/work-payloads.js'

const a = 'a'.repeat(64)
const b = 'b'.repeat(64)
const source = '\uFEFF确认开放日🌻'.repeat(500)
const other = '补充证明'.repeat(500)
const job = (id, fields = {}) => ({ id, root: id, owner: 'editor', history: [], ...fields })
const copy = (state) => JSON.parse(JSON.stringify(state))

function lab(t) {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  db.exec('PRAGMA foreign_keys=ON; PRAGMA trusted_schema=OFF')
  initializeSessionSqlite(db)
  initializePayloads(db)
  initializePayloads(db)
  const put = db.prepare('INSERT INTO employee_spaces(space,revision,work) VALUES(?,?,?)')
  put.run(a, 'test', 'work')
  put.run(b, 'test', 'work')
  const records = db.prepare('SELECT count(*) AS n FROM employee_work_payloads WHERE space=?')
  const changes = db.prepare('SELECT total_changes() AS n')
  return { db, ...workPayloads(db), count: (space) => records.get(space).n, changes: () => changes.get().n }
}

test('M85 按 UTF-8 阈值拆分，同空间同内容共用，拷贝保持所有历史及业务字段', (t) => {
  const { db, save, restore, count, changes } = lab(t)
  const edge = '界'.repeat(1365)
  const legacy = [job('before', { source: edge, priorDraft: '界'.repeat(45000), result: 'x'.repeat(4096) + '\ud800' })]
  assert.equal(needsPayloadSplit(legacy), false)
  assert.deepEqual(save(a, legacy), { tasks: legacy })
  assert.equal(restore(a, { tasks: legacy }), 0)
  const tasks = [
    job('root', { source, priorDraft: source, result: edge + '1',
      history: [{ type: 'tool', call: 'lookup', text: source, args: { query: '日期' } }] }),
    job('second', { result: source }),
  ]
  const before = structuredClone(tasks)
  assert.equal(needsPayloadSplit(tasks), true)
  const packed = save(a, tasks)
  assert.deepEqual(tasks, before)
  assert.equal(count(a), 2)
  assert.equal(packed.payloads.refs, 5)
  assert.equal(packed.tasks[0].source.$workText, payloadRef(a, source))
  assert.equal(packed.tasks[0].history[0].text.$workText, packed.tasks[1].result.$workText)
  assert.equal(payloadRef(a, edge), undefined)
  assert.doesNotMatch(JSON.stringify(packed), /确认开放日/)
  const row = db.prepare('SELECT codec,length(body) AS size,bytes FROM employee_work_payloads WHERE digest=?')
    .get(payloadRef(a, source))
  assert.equal(row.codec, 'deflate')
  assert.ok(row.size < row.bytes)
  const restored = copy(packed)
  assert.equal(restore(a, restored), 2)
  assert.deepEqual(restored, { tasks })
  const initial = changes()
  save(a, [{ ...tasks[0], updated: 5 }, tasks[1]])
  assert.equal(changes(), initial)
  save(b, tasks)
  assert.notEqual(payloadRef(a, source), payloadRef(b, source))
  assert.equal(count(b), 2)
  assert.throws(() => restore(b, copy(packed)))
  assert.throws(() => readPayloads(db, a, [payloadRef(b, source)]))
  const ids = [payloadRef(a, source), payloadRef(a, source)]
  assert.deepEqual(readPayloads(db, a, ids), new Map([[ids[0], source]]))
  assert.throws(() => readPayloads(db, a, Array(9).fill(ids[0])))
})

test('M85 多页按复合主键读取，重复引用不重复读取，低压缩收益时保留原字节', (t) => {
  const { db, save } = lab(t)
  // Nearly seven bits of entropy per UTF-8 byte, with a stable synthetic seed.
  const sample = Buffer.concat(Array.from({ length: 128 }, (_, i) =>
    createHash('sha256').update('fixture' + i).digest())).map((v) => v & 127).toString()
  const tasks = [job('mixed', {
    source: sample,
    history: Array.from({ length: 64 }, (_, i) => ({ text: other + i, type: 'reply' })),
  })]
  const snapshot = save(a, tasks)
  assert.equal(db.prepare('SELECT codec FROM employee_work_payloads WHERE digest=?')
    .get(payloadRef(a, sample)).codec, 'raw')
  const sizes = []
  const reader = workPayloads({
    prepare(sql) {
      const query = db.prepare(sql)
      if (!sql.includes('ORDER BY digest')) return query
      const plan = db.prepare('EXPLAIN QUERY PLAN ' + sql).all(a, '')
      assert.match(plan.map((r) => r.detail).join(' '), /USING PRIMARY KEY/)
      return {
        all(...args) {
          const rows = query.all(...args)
          sizes.push(rows.length)
          return rows
        },
      }
    },
  })
  assert.equal(reader.restore(a, snapshot), 65)
  assert.deepEqual(sizes, [32, 32, 1])
  assert.deepEqual(snapshot, { tasks })
})

test('M85 正文、位置、清单、解压上限或所属空间异常时拒绝恢复且不部分替换', (t) => {
  const { db, save, restore } = lab(t)
  const packed = save(a, [job('root', { source, result: other,
    history: [{ type: 'tool', call: 'original', text: source }] })])
  for (const edit of [
    (s) => delete s.payloads,
    (s) => s.payloads.refs++,
    (s) => { s.tasks[0].owner = 'other' },
    (s) => { s.tasks[0].id = 'other' },
    (s) => { s.tasks[0].history[0].call = 'alien' },
    (s) => { s.tasks[0].source = s.tasks[0].result },
    (s) => { s.tasks[0].result = '篡改' },
    (s) => { s.tasks[0].result.extra = 1 },
  ]) {
    const altered = copy(packed)
    edit(altered)
    const original = copy(altered)
    assert.throws(() => restore(a, altered))
    assert.deepEqual(altered, original)
  }
  const id = payloadRef(a, other)
  const length = Buffer.byteLength(other)
  const update = db.prepare('UPDATE employee_work_payloads SET body=? WHERE digest=?')
  for (const wrong of [
    deflateSync('z'.repeat(length)),
    deflateSync('z'.repeat(length + 1)),
    Buffer.concat([deflateSync(other), Buffer.from([0])]),
  ]) {
    update.run(wrong, id)
    const state = copy(packed)
    assert.throws(() => restore(a, state))
    assert.deepEqual(state, packed)
    assert.throws(() => readPayloads(db, a, [id]))
  }
  db.prepare('DELETE FROM employee_work_payloads WHERE digest=?').run(id)
  assert.throws(() => restore(a, copy(packed)))
  assert.throws(() => readPayloads(db, a, [id]))
})

test('M85 清单差量删除、失败回滚和整空间级联回收均保留其他公司的正文', (t) => {
  const { db, save, restore, count } = lab(t)
  const tasks = [job('one', { source, result: other }), job('two', { source })]
  const packed = save(a, tasks)
  const retained = save(b, tasks)
  db.exec('BEGIN')
  save(a, [job('one', { result: source + '变更' })])
  assert.equal(count(a), 1)
  db.exec('ROLLBACK')
  assert.equal(count(a), 2)
  restore(a, packed)
  assert.deepEqual(packed, { tasks })
  save(a, tasks.slice(1))
  assert.equal(count(a), 1)
  save(a, [])
  assert.equal(count(a), 0)
  save(a, tasks)
  db.prepare('DELETE FROM employee_spaces WHERE space=?').run(a)
  assert.equal(count(a), 0)
  assert.equal(count(b), 2)
  restore(b, retained)
  assert.deepEqual(retained, { tasks })
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), [])
})

test('M85 保留协作原文与原文读取引用，先恢复旁表再核对父子授权', (t) => {
  const { save, restore, count } = lab(t)
  const team = ['editor', 'peer']
  const link = { name: 'invite_work', call: 'batch', text: '核对日期', version: 1, part: '日程' }
  const read = { type: 'tool', name: 'read_source', call: 'parent-read', text: '〔第 1 行〕' + source }
  const tasks = [
    job('root', { source, team, history: [{ ...link, type: 'sent', peer: 'peer' }, read] }),
    job('branch', { root: 'root', parent: 'root', owner: 'peer', team, source,
      history: [{ ...link, type: 'received', peer: 'editor' }, { ...read, call: 'peer-read' }] }),
  ]
  const snapshot = save(a, compactReviews(tasks))
  assert.equal(count(a), 2)
  assert.equal(snapshot.tasks[1].sourceFromRoot, 'root')
  assert.equal(snapshot.tasks[1].history[1].readFromRoot, 'parent-read')
  restore(a, snapshot)
  restoreReviews(snapshot.tasks)
  assert.deepEqual(snapshot.tasks, tasks)
})

test('M85 严格启动恢复核对空清单和整页后多出的孤立行，普通空快照免查', (t) => {
  const { db, save, restore } = lab(t)
  const tasks = [job('root', {
    history: Array.from({ length: 32 }, (_, i) => ({ type: 'reply', text: source + i })),
  })]
  const packed = save(a, tasks)
  assert.equal(restore(a, copy(packed), true), 32)
  db.prepare(`INSERT INTO employee_work_payloads(space,digest,codec,bytes,body)
    VALUES(?,?,'raw',4096,?)`).run(a, 'f'.repeat(64), Buffer.alloc(4096))
  assert.throws(() => restore(a, copy(packed), true))
  assert.throws(() => restore(a, { tasks: [] }, true))
  const idle = workPayloads({ prepare: () => ({}) })
  assert.equal(idle.restore(a, { tasks: [] }), 0)
})
