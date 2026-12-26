import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { DatabaseSync } from 'node:sqlite'
import { openEmployeeRepository } from '../backend/dist/modules/employees/application/recovery.js'
import { spaceOf } from '../backend/dist/modules/employees/application/sessions.js'
import { entryCards, readEntry } from '../backend/dist/modules/employees/application/entry.js'
import { entryIndex, entryQuery } from '../backend/dist/modules/employees/adapters/entry-index.js'

const company = 'bookshop'
const key = JSON.stringify(['device', company])
const space = spaceOf(key)
const origin = { kind: 'meeting', id: 'weekly', topic: 0 }
const version = 'a'.repeat(64)
const draft = '已核实开放时间。'.repeat(500)
const order = (id, extra = {}) => ({
  id, root: id, origin: { ...origin, version }, owner: 'lin', engine: 'model',
  phase: 'done', attempts: 2, limit: 16, created: 1, updated: 2,
  goal: '拟公告', result: draft + id, source: '原文资料'.repeat(600),
  usage: { input: 14, output: 8, unknown: 0 },
  history: [{ type: 'finish', text: '后台记录' }],
  ...extra,
})
const state = (...tasks) => ({ company, tasks, sessions: [] })

function fixture(t) {
  const folder = mkdtempSync(join(tmpdir(), 'consors-entry-index-'))
  const path = join(folder, 'store.sqlite')
  const opened = []
  t.after(() => {
    for (const store of opened) store.close()
    rmSync(folder, { recursive: true, force: true })
  })
  return {
    open() {
      const store = openEmployeeRepository(path)
      opened.push(store)
      return store
    },
    inspect(work) {
      const raw = new DatabaseSync(path)
      try {
        raw.exec('PRAGMA foreign_keys=ON')
        return work(raw)
      } finally {
        raw.close()
      }
    },
  }
}

test('M85 来源索引按受理顺序查八加一，仅解析页面内的公开稿件，快照与摘要 v1 一致', (t) => {
  const { open, inspect } = fixture(t)
  const store = open()
  const source = state(
    ...Array.from({ length: 10 }, (_, i) => order('r' + i)),
    order('other', { origin: { ...origin, topic: 1, version } }),
    order('legacy', { origin: { kind: 'meeting', id: 'weekly' } }),
  )
  store.write(key, source)
  const query = { op: 'entry', company, origin }
  const legacy = { read: () => source, workStatusRevision: store.workStatusRevision }
  const indexed = { ...store, read: assert.fail, hasEntry: assert.fail }
  const page = readEntry(indexed, key, query)
  assert.deepEqual(page, readEntry(legacy, key, query))
  assert.equal(page.more, true)
  assert.equal(page.items.length, 8)
  assert.equal(page.items[0].id, 'r9')
  assert.equal(page.items.at(-1).id, 'r2')
  assert.equal(page.items[0].result, draft + 'r9')
  assert.deepEqual(readEntry({ ...indexed, entryPage: assert.fail }, key, {
    ...query, ifRevision: page.revision,
  }), { version: 1, revision: page.revision, unchanged: true })
  store.close()
  inspect((db) => {
    const [card] = db.prepare('SELECT card,result_ref FROM employee_entry_index WHERE id=?').all('r9')
    assert.doesNotMatch(card.card, /后台记录|原文资料|已核实|result_ref|source/)
    assert.match(card.result_ref, /^[a-f0-9]{64}$/)
    const plan = (specific) => db.prepare('EXPLAIN QUERY PLAN ' + entryQuery(specific))
      .all(space, origin.kind, origin.id, origin.topic, ...(specific ? ['r0'] : []))
      .map((row) => row.detail).join(' ')
    assert.match(plan(false), /SEARCH .*employee_entry_recent/)
    assert.doesNotMatch(plan(false), /TEMP B-TREE|SCAN /)
    assert.match(plan(true), /SEARCH .*PRIMARY KEY/)
    const rows = entryIndex(db)
    assert.equal(rows.list(space, origin, 'r0').items[0].result, draft + 'r0')
    // A mismatched ninth result must never be hydrated for the first page.
    db.prepare(`UPDATE employee_work_payloads SET body=X'00'
      WHERE digest=(SELECT result_ref FROM employee_entry_index WHERE id=?)`).run('r1')
    assert.deepEqual(rows.list(space, origin).items, page.items)
    assert.throws(() => rows.list(space, origin, 'r1'))
    // A different valid payload in the same space is still not this result.
    db.exec(`UPDATE employee_entry_index SET result_ref=(
      SELECT result_ref FROM employee_entry_index WHERE id='r0') WHERE id='r9'`)
    assert.throws(() => rows.list(space, origin), /来源索引/)
  })
})

test('M85 跨单删除保留其余受理顺序，来源无变化免写，空间清除连同稿件引用一起回收', (t) => {
  const { open, inspect } = fixture(t)
  const seed = open()
  seed.write(key, state(order('one'), order('two'), order('three')))
  seed.close()
  inspect((db) => db.exec(`CREATE TABLE writes(id TEXT);
    CREATE TRIGGER note_update AFTER UPDATE ON employee_entry_index
      BEGIN INSERT INTO writes VALUES(NEW.id); END;`))
  const store = open()
  const changed = store.read(key)
  changed.tasks.shift()
  changed.tasks[0].history[0].text = '另一份内部说明'
  store.write(key, changed)
  changed.tasks[1].result = '已核实更正时间。'.repeat(500)
  store.write(key, changed)
  assert.deepEqual(store.entryPage(key, origin).items.map((row) => row.id), ['three', 'two'])
  store.close()
  inspect((db) => {
    assert.deepEqual(db.prepare('SELECT id FROM writes').all().map((r) => r.id), ['three'])
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), [])
  })
  const reopened = open()
  reopened.remove(key)
  reopened.close()
  inspect((db) => {
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM employee_entry_index').get().n, 0)
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM employee_work_payloads').get().n, 0)
  })
})

test('M85 启动校验实际列，修复摘要未变但来源、正文引用或卡片被损坏的派生行', (t) => {
  const { open, inspect } = fixture(t)
  const store = open()
  store.write(key, state(order('one'), order('two'), order('three')))
  const page = store.entryPage(key, origin)
  store.close()
  inspect((db) => db.exec(`
    UPDATE employee_entry_index SET origin_id='unrelated' WHERE id='one';
    UPDATE employee_entry_index SET card='{}' WHERE id='two';
    UPDATE employee_entry_index SET result_ref=NULL WHERE id='three';`))
  const repaired = open()
  assert.deepEqual(repaired.entryPage(key, origin), page)
  assert.deepEqual(repaired.entryPage(key, { ...origin, id: 'unrelated' }).items, [])
})

test('M85 来源投影缺失可从已校验任务重建，写失败同时回滚正文、版本及工作状态', (t) => {
  const { open, inspect } = fixture(t)
  const seed = open()
  const before = state(order('first'))
  seed.write(key, before)
  seed.close()
  inspect((db) => db.exec(`DELETE FROM employee_entry_index;
    CREATE TRIGGER deny_entry_update BEFORE UPDATE ON employee_entry_index
      BEGIN SELECT RAISE(ABORT,'entry rollback'); END;`))
  const store = open()
  const page = store.entryPage(key, origin)
  assert.equal(page.items[0].result, before.tasks[0].result)
  const status = store.workStatus(key, { limit: 8 })
  const changed = store.read(key)
  changed.tasks[0].updated++
  changed.tasks[0].result = '替换内容'.repeat(500)
  assert.throws(() => store.write(key, changed), /entry rollback/)
  assert.deepEqual(store.entryPage(key, origin), page)
  assert.deepEqual(store.read(key), before)
  assert.deepEqual(store.workStatus(key, { limit: 8 }), status)
})

test('M85 复用恢复时的改派集合，未转交分支及后代不能向来源泄露唤醒信息', () => {
  const root = order('root', { phase: 'waiting', history: [
    { type: 'reply', peer: 'redacted', call: 'previous', outcome: 'withheld' },
  ] })
  const peer = (id, parent, at) => order(id, {
    origin: undefined, owner: id, parent, root: root.id,
    history: [{ type: 'received', call: 'previous' }],
    lastWake: { kind: 'reply', at, delayMs: 3 },
  })
  const hidden = new Set(['removed'])
  const tasks = [root, peer('redacted', root.id, 10), peer('child', 'redacted', 11),
    peer('removed', root.id, 12), peer('descendant', 'removed', 13), peer('shown', root.id, 1)]
  const [item] = entryCards(key, tasks, hidden)
  assert.equal(item.lastWake.owner, 'shown')
  assert.equal(item.used, 12)
  assert.equal(item.result, '')
  assert.deepEqual([...hidden], ['removed'])
  assert.doesNotMatch(JSON.stringify(item), /redacted|child|removed|descendant|原文资料|后台记录/)
})

test('M85 旧单分项用量合计溢出仅拒绝命中该项的查询，不阻塞启动和其他工作', (t) => {
  const { open, inspect } = fixture(t)
  const seed = open()
  const lead = order('lead', { usage: { input: Number.MAX_SAFE_INTEGER, output: 0, unknown: 0 } })
  const peer = order('peer', { parent: lead.id, root: lead.id, owner: 'he', origin: undefined })
  const source = state(lead, peer, order('safe'))
  const query = { op: 'entry', company, origin }
  const legacy = { read: () => source, workStatusRevision: () => 'legacy' }
  assert.throws(() => readEntry(legacy, key, query), /核对工作用量/)
  seed.write(key, source)
  seed.close()
  inspect((db) => {
    const row = db.prepare('SELECT card,result_ref FROM employee_entry_index WHERE id=?').get(lead.id)
    assert.equal(row.result_ref, null)
    assert.deepEqual(JSON.parse(row.card), { id: lead.id, origin: lead.origin, usageOverflow: true })
  })
  const store = open()
  assert.throws(() => readEntry(store, key, query), /核对工作用量/)
  assert.throws(() => readEntry(store, key, { ...query, id: lead.id }), /核对工作用量/)
  assert.equal(readEntry(store, key, { ...query, id: 'safe' }).items[0].result, draft + 'safe')
  const changed = store.read(key)
  changed.tasks[2].result = '其他工作仍可更新'
  store.write(key, changed)
  assert.equal(readEntry(store, key, { ...query, id: 'safe' }).items[0].result, '其他工作仍可更新')
  changed.tasks[0].usage.input = Number.MAX_SAFE_INTEGER + 1
  assert.throws(() => store.write(key, changed))
})

test('M85 进度更新只改状态与卡片，保留根单、来源和正文的索引键', (t) => {
  const { open, inspect } = fixture(t)
  const seed = open()
  seed.write(key, state(order('same')))
  seed.close()
  inspect((db) => db.exec(`
    CREATE TRIGGER keep_source BEFORE UPDATE OF origin_id,origin_kind,topic,ordinal,result_ref
      ON employee_entry_index BEGIN SELECT RAISE(ABORT,'来源不应重写'); END;
    CREATE TRIGGER keep_root BEFORE UPDATE OF owner,root
      ON employee_work_status BEGIN SELECT RAISE(ABORT,'归属不应重写'); END;
  `))
  const store = open()
  const current = store.read(key)
  current.tasks[0].updated++
  store.write(key, current)
  assert.equal(store.entryPage(key, origin).items[0].updated, current.tasks[0].updated)
  assert.equal(store.workStatus(key, { limit: 1 }).items[0].updated, current.tasks[0].updated)
})
