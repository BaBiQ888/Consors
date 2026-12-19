import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { openSqlite } from '../backend/dist/modules/employees/adapters/sqlite.js'
import { validMemoryIndex, validMemoryList } from '../shared/dist/contracts/memory.js'
import { fixture, people, settings } from './work-order-fixture.mjs'

async function register(f, owner) {
  const { session } = await f.request({ op: 'record', kind: 'reply', owner, id: 'first' })
  return { owner, session: session.id }
}

const note = { title: '开放日期', text: '以第一份通知为准，周五开放。' }
const ref = ({ owner, session, revision }) => ({ owner, session, revision })
const save = (page, data) => ({ op: 'saveMemory', ...ref(page), approved: true, ...note, ...data })
const order = {
  op: 'submit', approved: true, owner: 'lin', employees: people.slice(0, 1),
  goal: '准备活动文案', source: '周五开放', grants: [], limit: 6,
  routes: [{
    owner: 'lin', alias: settings.model, model: settings.model,
    destination: new URL(settings.endpoint).origin,
  }],
}

test('M90 分层目录不返回来源和正文，偏好及组织知识只属于本人的会话', async (t) => {
  const f = fixture(t)
  const lin = await register(f, 'lin')
  const he = await register(f, 'he')
  const empty = await f.request({ op: 'memory', ...lin })
  for (const change of [
    { layer: 'staff' }, { layer: null }, { compress: true }, { compress: false },
    { replacementSource: 'old' }, { approved: false, layer: 'organization' },
  ]) await assert.rejects(f.request(save(empty, change)))
  await assert.rejects(f.request({ ...order, id: 'fake', engine: 'local', memoryLayers: ['organization'] }), /记忆目录/)
  const one = await f.request(save(empty))
  const two = await f.request(save(one, { title: '语气', layer: 'preference' }))
  const three = await f.request(save(two, { title: '公司排班', layer: 'organization' }))
  const members = [lin, he]
  const index = await f.request({ op: 'memoryIndex', members })
  const [left, right] = index.items
  assert.deepEqual(left, {
    ...ref(three), titles: three.entries.map((e) => e.title),
    layers: three.entries.map((e) => e.layer ?? 'personal'),
  })
  assert.deepEqual(right.titles, [])
  assert.equal(validMemoryIndex(index, members), true)
  assert.equal(validMemoryList(three, lin.owner, lin.session), true)
  for (const layers of [['personal'], ['preference', 'organization', 'unsafe'], null])
    assert.equal(validMemoryIndex({ items: [{ ...left, layers }, right] }, members), false)
  const damaged = { ...three, entries: [{ ...three.entries[0], layer: 'unsafe' }] }
  assert.equal(validMemoryList(damaged, lin.owner, lin.session), false)
  const id = three.entries.find((e) => e.layer === 'organization').id
  await assert.rejects(f.request({ ...save(three, { id }), ...he }))
  assert.deepEqual((await f.request({ op: 'memory', ...he })).entries, [])
  const reclassified = await f.request(save(three, { id, title: '公司排班', layer: 'personal' }))
  assert.equal(reclassified.entries.find((e) => e.id === id).layer, undefined)
  assert.notEqual(reclassified.revision, three.revision)
})

test('M90 压缩保留来源，新交付可更正依据，校验后才停止旧授权，遗忘后版本不复活', async (t) => {
  const f = fixture(t)
  const lin = await register(f, 'lin')
  const read = { op: 'memory', ...lin }
  for (const [id, source] of [['early', '周五开放'], ['late', '更正为周六开放']]) {
    await f.request({ ...order, id, source, engine: 'local' })
    await f.read((tasks) => tasks.some((job) => job.id === id && job.phase === 'done'))
  }
  const one = await f.request(save(await f.request(read), { source: 'early', layer: 'organization' }))
  const id = one.entries[0].id
  const compact = save(one, { id, text: '周五开放。', compress: true })
  for (const change of [
    { title: '其他' }, { text: note.text }, { layer: 'personal' }, { source: 'late' },
  ]) await assert.rejects(f.request({ ...compact, ...change }))
  const short = await f.request(compact)
  assert.equal(short.entries[0].source, 'early')
  assert.equal(short.entries[0].layer, 'organization')
  assert.equal(short.entries[0].id, id)
  assert.equal(short.entries[0].text, compact.text)
  const release = f.gate('lin')
  f.ledger({ action: 'limit', target: '', calls: 5, usd: null })
  await f.request({ ...order, id: 'pending', engine: 'model', memories: [ref(short)] })
  const correction = save(short, { id, text: '周六开放。', source: 'late' })
  const phase = async () => (await f.request()).tasks.find((job) => job.id === 'pending').phase
  try {
    await assert.rejects(f.request({ ...correction, source: 'pending' }), /交付/)
    await assert.rejects(f.request({ ...correction, source: 'missing' }), /交付/)
    assert.equal(await phase(), 'queued')
    const corrected = await f.request(correction)
    assert.equal(await phase(), 'stopped')
    assert.equal(corrected.entries[0].source, 'late')
    assert.equal(corrected.entries[0].layer, 'organization')
    assert.equal(corrected.entries[0].id, id)
    assert.ok(!JSON.stringify(corrected).includes('周五'))
    await f.request({ op: 'forgetMemory', ...ref(corrected), approved: true, id })
  } finally {
    await release()
  }
  f.close()
  f.open()
  await assert.rejects(f.request(correction))
  assert.deepEqual((await f.request(read)).entries, [])
  assert.equal(f.ledger().totals.used, 0)
})

test('M90 SQLite v2 摘要原样升级，迁移失败回滚，主键定界的目录不额外排序', async (t) => {
  const f = fixture(t)
  const employee = await register(f, 'lin')
  const one = await f.request(save(await f.request({ op: 'memory', ...employee })))
  f.close()
  const raw = (inspect) => {
    const db = new DatabaseSync(f.path)
    try { inspect(db) } finally { db.close() }
  }
  raw((db) => db.exec('ALTER TABLE employee_memory DROP COLUMN layer; PRAGMA user_version=2'))
  assert.throws(() => openSqlite(f.path, () => { throw Error('中断迁移') }), /中断迁移/)
  raw((db) => {
    assert.equal(db.prepare('PRAGMA user_version').get().user_version, 2)
    assert.ok(!db.prepare('PRAGMA table_info(employee_memory)').all().some((c) => c.name === 'layer'))
  })
  f.open()
  assert.deepEqual(await f.request({ op: 'memory', ...employee }), one)
  f.close()
  raw((db) => {
    assert.equal(db.prepare('PRAGMA user_version').get().user_version, 3)
    assert.equal(db.prepare('SELECT layer FROM employee_memory').get().layer, 'personal')
    assert.throws(() => db.exec("UPDATE employee_memory SET layer='unsafe'"), /CHECK/)
    const plan = db.prepare('EXPLAIN QUERY PLAN SELECT title,layer FROM employee_memory WHERE space=? AND owner=? ORDER BY id LIMIT ?')
      .all('sample', 'lin', 8).map((row) => row.detail).join(' ')
    assert.match(plan, /SEARCH employee_memory USING PRIMARY KEY/)
    assert.doesNotMatch(plan, /SCAN |TEMP B-TREE/)
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), [])
  })
  f.open()
})
