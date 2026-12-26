import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import { openSqlite } from '../backend/dist/modules/employees/adapters/sqlite.js'
import { openEmployeeRepository } from '../backend/dist/modules/employees/application/recovery.js'
import { spaceOf } from '../backend/dist/modules/employees/application/sessions.js'
import { validMemoryList, validMemoryIndex } from '../shared/dist/contracts/memory.js'

const key = JSON.stringify(['a'.repeat(48), 'bookstore'])
const space = spaceOf(key)
const owner = 'editor'
const empty = '0'.repeat(32)
const note = { revision: empty, title: '确认函', text: '人数有分歧时查阅确认函。', source: 'first' }

function temporary(t) {
  const dir = mkdtempSync(join(tmpdir(), 'consors-memory-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return join(dir, 'memory.sqlite')
}

function raw(path, work) {
  const db = new DatabaseSync(path)
  try {
    work(db)
  } finally {
    db.close()
  }
}

function open(t, path = ':memory:') {
  const store = openSqlite(path, (db) => db)
  t.after(() => store.close())
  return store
}

test('M79 升级沿用员工会话，记忆单独存放，清空后重启不能重放初次新增', (t) => {
  const path = temporary(t)
  const employee = { id: 'old', owner, created: 1, updated: 2, turns: 3, preference: '写短句' }
  raw(path, (db) => {
    db.exec('CREATE TABLE m72_state(scope TEXT PRIMARY KEY, body TEXT NOT NULL) STRICT')
    db.prepare('INSERT INTO m72_state VALUES(?,?)').run(
      key,
      JSON.stringify({ company: 'bookstore', sessions: [employee], tasks: [], employees: [], grants: [] }),
    )
  })
  const store = openEmployeeRepository(path)
  const scope = [space, owner, employee.id]
  let saved
  try {
    const before = store.revision(key)
    assert.deepEqual(store.memory.index(...scope), { owner, session: 'old', revision: empty, titles: [] })
    saved = store.memory.save(...scope, note)
    assert.equal(store.revision(key), before)
    assert.deepEqual(store.read(key).sessions, [employee])
    assert.equal(store.memory.get(...scope, saved.revision, 1).text, note.text)
  } finally {
    store.close()
  }
  raw(path, (db) => {
    const { body } = db.prepare('SELECT body FROM m72_state WHERE scope=?').get(key)
    assert.ok(!body.includes(note.title) && !body.includes(saved.revision))
  })
  const next = open(t, path)
  assert.deepEqual(next.memory.list(...scope), saved)
  next.markRemoved(space, note.source)
  assert.deepEqual(next.memory.list(...scope), saved)
  const cleared = next.memory.forget(...scope, { revision: saved.revision, id: saved.entries[0].id })
  assert.deepEqual(cleared.entries, [])
  assert.notEqual(cleared.revision, empty)
  assert.notEqual(cleared.revision, saved.revision)
  next.close()
  raw(path, (db) => {
    assert.deepEqual(db.prepare('SELECT * FROM employee_memory').all(), [])
    const meta = db.prepare('SELECT * FROM employee_memory_versions').get()
    assert.deepEqual({ ...meta }, { space, owner, revision: cleared.revision })
  })
  const reopened = open(t, path)
  assert.deepEqual(reopened.memory.list(...scope), cleared)
  assert.throws(() => reopened.memory.save(...scope, note), /变化/)
  assert.throws(() => reopened.memory.get(...scope, saved.revision, 1), /变化/)
  assert.equal(reopened.sessions.advance(space, owner, 'meeting').id, employee.id)
})

test('M79 标题与正文按同一版本和稳定编号定位，更正不替换来源，旧槽位失效', (t) => {
  const { sessions, memory } = open(t)
  const session = sessions.advance(space, owner, 'harness').id
  const scope = [space, owner, session]
  const first = memory.save(...scope, note)
  const id = first.entries[0].id
  const second = memory.save(...scope, { revision: first.revision, title: '顺序', text: '先列变更。' })
  const { entries, revision } = second
  const index = memory.index(...scope)
  assert.ok(validMemoryList(second, owner, session))
  assert.ok(validMemoryIndex({ items: [index] }, [{ owner, session }]))
  assert.deepEqual(index, { owner, session, revision, titles: entries.map((e) => e.title) })
  assert.deepEqual(entries.map((e) => e.id), entries.map((e) => e.id).sort())
  for (const [i, entry] of entries.entries())
    assert.deepEqual(memory.get(...scope, revision, i + 1), entry)
  for (const slot of [0, 1.5, '1', 3, 9]) assert.throws(() => memory.get(...scope, revision, slot))
  const edit = { id, revision, title: '名额', text: '引述页码。' }
  assert.throws(() => memory.checkSave(...scope, { ...edit, source: 'other' }), /来源/)
  assert.throws(() => memory.save(...scope, { ...edit, title: '顺序' }), /重复/)
  assert.throws(() => memory.save(...scope, { id, revision, title: note.title, text: note.text }), /变化/)
  memory.checkSave(...scope, edit)
  const remove = { id, revision }
  memory.checkForget(...scope, remove)
  assert.deepEqual(memory.list(...scope), second)
  const updated = memory.save(...scope, edit)
  assert.notEqual(updated.revision, revision)
  const slot = entries.findIndex((e) => e.id === id) + 1
  const current = memory.get(...scope, updated.revision, slot)
  assert.equal(current.id, id)
  assert.equal(current.source, note.source)
  assert.equal(current.text, edit.text)
  assert.throws(() => memory.get(...scope, revision, slot), /变化/)
  assert.throws(() => memory.save(...scope, edit), /变化/)
  assert.throws(() => memory.forget(...scope, remove), /变化/)
  assert.deepEqual(memory.list(...scope), updated)
})

test('M79 限制摘要、规范化重名和容量，满额后可编辑且不会逐出已有记忆', (t) => {
  const { sessions, memory } = open(t)
  const scope = [space, owner, sessions.advance(space, owner, 'harness').id]
  for (const change of [
    { title: '' }, { title: '📝'.repeat(17) }, { title: '标题\n行' }, { text: ' 多余空格' },
    { text: '\u202e注入' }, { text: '甲'.repeat(481) }, { revision: null }, { source: '../other' },
  ]) assert.throws(() => memory.save(...scope, { ...note, ...change }))
  let saved = memory.save(...scope, { ...note, title: 'ＡＢＣ' })
  const id = saved.entries[0].id
  assert.throws(() => memory.checkSave(...scope, { ...note, title: 'abc', revision: saved.revision }), /重复/)
  for (let i = 1; i < 8; i++) {
    saved = memory.save(...scope, { revision: saved.revision, title: '记忆' + i, text: '📝'.repeat(240) })
  }
  assert.equal(saved.entries.length, 8)
  assert.throws(() => memory.save(...scope, { ...note, revision: saved.revision }), /上限/)
  assert.deepEqual(memory.list(...scope), saved)
  const edit = memory.save(...scope, { revision: saved.revision, id, title: 'ABC', text: '修订稿' })
  const cleared = memory.forget(...scope, { revision: edit.revision, id })
  const fresh = memory.save(...scope, { ...note, title: 'abc', revision: cleared.revision })
  assert.equal(fresh.entries.length, 8)
  assert.ok(!fresh.entries.some((e) => e.id === id))
})

test('M79 会话、员工和公司边界均生效，删除空间级联清除本人条目与版本', (t) => {
  const path = temporary(t)
  const { memory, sessions, close } = open(t, path)
  const own = [space, owner, sessions.advance(space, owner, 'harness').id]
  const saved = memory.save(...own, note)
  for (const [company, person] of [[space, 'peer'], ['other', owner]]) {
    const wrong = [company, person, own[2]]
    assert.throws(() => memory.save(...wrong, note), /会话/)
    assert.equal(sessions.get(company, person), undefined)
    const peer = [company, person, sessions.advance(company, person, 'reply').id]
    assert.throws(() => memory.list(...wrong), /会话/)
    assert.throws(() => memory.index(...wrong), /会话/)
    assert.throws(() => memory.get(...wrong, saved.revision, 1), /会话/)
    const other = memory.save(...peer, { ...note, text: '仅该员工可读' })
    const remove = { revision: other.revision, id: saved.entries[0].id }
    assert.throws(() => memory.forget(...peer, remove))
    assert.throws(() => memory.get(...peer, saved.revision, 1))
  }
  assert.deepEqual(memory.list(...own), saved)
  sessions.remove(space)
  assert.throws(() => memory.list(...own), /会话/)
  const fresh = sessions.advance(space, owner, 'meeting').id
  assert.equal(memory.list(space, owner, fresh).revision, empty)
  assert.throws(() => memory.get(...own, saved.revision, 1), /会话/)
  close()
  raw(path, (db) => {
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), [])
    for (const table of ['employee_memory', 'employee_memory_versions'])
      assert.deepEqual(db.prepare('SELECT space FROM ' + table).all().map((r) => r.space), ['other'])
  })
})

test('M79 正文更新被拒时撤回版本变更，外层事务失败也不遗忘', (t) => {
  const path = temporary(t)
  const db = open(t, path)
  const scope = [space, owner, db.sessions.advance(space, owner, 'harness').id]
  const saved = db.memory.save(...scope, note)
  const remove = { revision: saved.revision, id: saved.entries[0].id }
  db.close()
  raw(path, (sql) => sql.exec(`CREATE TRIGGER reject_change BEFORE UPDATE OF text ON employee_memory
    BEGIN SELECT RAISE(ABORT, '拒绝写正文'); END`))
  const next = open(t, path)
  const edit = { ...remove, title: note.title, text: '更新的方法' }
  next.memory.checkSave(...scope, edit)
  assert.throws(() => next.memory.save(...scope, edit), /拒绝写正文/)
  assert.deepEqual(next.memory.list(...scope), saved)
  assert.throws(() => next.atomic(() => {
    next.memory.forget(...scope, remove)
    throw Error('回滚')
  }), /回滚/)
  assert.deepEqual(next.memory.list(...scope), saved)
})

test('M79 标题列表、按槽读取和冲突查询使用员工范围索引，无临时排序', (t) => {
  const path = temporary(t)
  const db = open(t, path)
  const scope = [space, owner, db.sessions.advance(space, owner, 'harness').id]
  db.memory.save(...scope, note)
  db.close()
  raw(path, (sql) => {
    function plan(query, ...params) {
      const rows = sql.prepare('EXPLAIN QUERY PLAN ' + query).all(space, owner, ...params)
      const detail = rows.map((r) => r.detail).join('\n')
      assert.match(detail, /SEARCH employee_memory USING/)
      assert.doesNotMatch(detail, /SCAN |TEMP B-TREE/)
      return detail
    }
    const from = ' FROM employee_memory WHERE space=? AND owner=?'
    plan('SELECT title' + from + ' ORDER BY id LIMIT ?', 8)
    plan('SELECT id,title,text,source,updated' + from + ' ORDER BY id LIMIT ? OFFSET ?', 1, 0)
    assert.match(plan('SELECT id' + from + ' AND title_key=?', note.title), /employee_memory_title/)
  })
})
