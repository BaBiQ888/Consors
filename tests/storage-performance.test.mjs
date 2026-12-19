import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { EventEmitter } from 'node:events'
import { PassThrough, Readable } from 'node:stream'
import { apply, blank, parseArchive, quota } from '../backend/dist/generated/workspace.js'
import { createWorkspace } from '../backend/dist/modules/tools/workspace.js'
import { createDesktop } from '../backend/dist/modules/tools/desktop.js'
import { createWindow } from '../backend/dist/modules/tools/window.js'
import { openStationDatabase } from '../backend/dist/modules/organization/persistence/station.js'
import { ledgerStore } from '../backend/dist/modules/organization/persistence/ledger-store.js'
import { snapshotStore } from '../backend/dist/modules/organization/persistence/snapshot-store.js'

const client = 'a'.repeat(48)
const scope = (company) =>
  createHash('sha256')
    .update(client + '\n' + company)
    .digest('hex')
const open = { id: 'main', action: 'open' }
const save = (version, text, id = 'main') => ({
  id,
  version,
  action: 'save',
  run: 'test',
  kind: 'input',
  file: { name: 'input.txt', text },
})
const erase = (id, version) => ({ id, version, action: 'erase', confirmed: true, run: 'erase' })
const bytes = (value) => Buffer.byteLength(JSON.stringify(value))
function temporary(t) {
  const directory = mkdtempSync(join(tmpdir(), 'consors-storage-'))
  t.after(() => rmSync(directory, { force: true, recursive: true }))
  return directory
}
function fixture(t) {
  const directory = temporary(t)
  const handle = createWorkspace({ directory })
  const db = new DatabaseSync(join(directory, 'workspace.sqlite'))
  t.after(() => db.close())
  const send = (command, company = 'alpha', signal) => handle({ client, command, company }, signal)
  return { send, db }
}
function seed(db, records) {
  db.exec('CREATE TABLE storage(scope TEXT PRIMARY KEY,body TEXT NOT NULL)')
  const insert = db.prepare('INSERT INTO storage VALUES(?,?)')
  for (const [company, body] of Object.entries(records)) insert.run(scope(company), body)
}
function queryPlan(db, sql, ...args) {
  return db
    .prepare('EXPLAIN QUERY PLAN ' + sql)
    .all(...args)
    .map((r) => r.detail)
    .join('\n')
}
function healthy(db) {
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), [])
  assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok')
}
function fullArchive() {
  return {
    schema: 1,
    books: Array.from({ length: quota.spaces }, (_, i) => ({
      id: i === 0 ? 'main' : 'book' + i,
      name: '资料' + i,
      pages: Array.from({ length: quota.versions }, (_, j) => ({
        version: quota.versions - j,
        time: 1700000000000 - j,
        action: '保存文件',
        program: { language: 'python', code: 'print(123)', inputs: ['input.txt'], packages: [] },
        files: [
          { name: 'input.txt', text: '表'.repeat(20000), kind: 'input', run: 'input' + j },
          { name: 'result.md', text: 'z'.repeat(60000), kind: 'output', run: 'output' + j },
        ],
      })),
    })),
  }
}
function usedPages(db) {
  return (
    (db.prepare('PRAGMA page_count').get().page_count -
      db.prepare('PRAGMA freelist_count').get().freelist_count) *
    db.prepare('PRAGMA page_size').get().page_size
  )
}

test('工作区旧库按范围迁移，8 个工作区共 48 个历史页可逐一读取，正文去重且配额不变', async (t) => {
  const { db, send } = fixture(t)
  const all = fullArchive()
  const raw = JSON.stringify(all)
  const untouched = JSON.stringify(blank())
  seed(db, { alpha: raw, beta: untouched })
  db.exec('PRAGMA user_version=1')
  const before = usedPages(db)
  const view = await send(open)
  assert.deepEqual(view, apply(all, open))
  assert.equal(db.prepare('PRAGMA user_version').get().user_version, 2)
  assert.equal(db.prepare('SELECT count(*) n FROM workspace_legacy').get().n, 1)
  assert.equal(
    db.prepare('SELECT body FROM storage WHERE scope=?').get(scope('beta')).body,
    untouched,
  )
  assert.throws(() =>
    db.prepare('UPDATE storage SET body=? WHERE scope=?').run(untouched, scope('alpha')),
  )
  assert.equal(db.prepare('SELECT count(*) n FROM workspace_pages').get().n, 48)
  const { copies, stored } = db
    .prepare('SELECT count(*) copies,sum(octet_length(content)) stored FROM workspace_blobs')
    .get()
  assert.equal(copies, 3)
  assert.equal(stored, 120000 + bytes(all.books[0].pages[0].program))
  assert.equal(db.prepare('SELECT bytes FROM workspace_scopes').get().bytes, bytes(all))
  assert.equal(
    db.prepare('SELECT bytes FROM workspace_meter').get().bytes,
    bytes(all) + Buffer.byteLength(untouched),
  )
  assert.ok(bytes(view) < quota.bytes)
  assert.ok(usedPages(db) < before / 10)
  for (const book of all.books) {
    for (const page of book.pages) {
      const command = { action: 'open', id: book.id, at: page.version }
      assert.deepEqual(await send(command), apply(all, command))
    }
  }
  const rounds = 8
  const start = performance.now()
  for (let i = 0; i < rounds; i++) apply(parseArchive(raw), open)
  const split = performance.now()
  for (let i = 0; i < rounds; i++) await send(open)
  const finish = performance.now()
  t.diagnostic(
    JSON.stringify({
      archive: bytes(all),
      response: bytes(view),
      before,
      after: usedPages(db),
      stored,
      rounds,
      oldParseMs: Math.round(split - start),
      indexedReadMs: Math.round(finish - split),
    }),
  )
  // A SQLite reserved write lock must not block an ordinary indexed preview.
  db.exec('BEGIN IMMEDIATE')
  try {
    assert.deepEqual(await send(open), view)
  } finally {
    db.exec('ROLLBACK')
  }
  const plan = queryPlan(
    db,
    'SELECT name,content FROM workspace_files JOIN workspace_blobs USING(scope,digest) WHERE scope=? AND book=? AND version=? ORDER BY position',
    scope('alpha'),
    'main',
    6,
  )
  assert.doesNotMatch(plan, /SCAN|TEMP B-TREE/)
  assert.match(
    queryPlan(
      db,
      'SELECT 1 FROM workspace_files WHERE scope=? AND digest=?',
      scope('alpha'),
      'digest',
    ),
    /workspace_refs/,
  )
  healthy(db)
})

test('损坏旧存档与中途取消均保留原数据，超额写入回滚所有新引用与计量', async (t) => {
  const { db, send } = fixture(t)
  const all = blank()
  apply(all, save(0, 'old'), 1)
  const old = JSON.stringify(all)
  seed(db, { alpha: old, broken: '{"schema":1,"books":[]}' })
  await assert.rejects(send(open, 'broken'), /原数据/)
  let checks = 0
  const signal = {
    throwIfAborted() {
      if (++checks >= 2) throw Error('interrupted')
    },
  }
  await assert.rejects(send(save(1, 'new'), 'alpha', signal), /interrupted/)
  assert.equal(db.prepare('SELECT count(*) n FROM workspace_scopes').get().n, 0)
  assert.equal(db.prepare('SELECT body FROM storage WHERE scope=?').get(scope('alpha')).body, old)
  assert.equal(
    db.prepare('SELECT body FROM storage WHERE scope=?').get(scope('broken')).body,
    '{"schema":1,"books":[]}',
  )
  const saved = await send(open)
  const capacity = 128 * 1024 * 1024
  db.prepare('UPDATE workspace_meter SET bytes=?').run(capacity)
  await assert.rejects(send(save(1, 'too much')), /128 MB/)
  assert.deepEqual(await send(open), saved)
  assert.equal(db.prepare('SELECT bytes FROM workspace_meter').get().bytes, capacity)
  assert.equal(db.prepare('SELECT count(*) n FROM workspace_blobs').get().n, 1)
  assert.equal(db.prepare('SELECT bytes FROM workspace_scopes').get().bytes, bytes(all))
  healthy(db)
})

test('不同范围保留各自正文，恢复与淘汰不会删除其他版本或其他工作区仍引用的内容', async (t) => {
  const { db, send } = fixture(t)
  const count = (company) =>
    db.prepare('SELECT count(*) n FROM workspace_blobs WHERE scope=?').get(scope(company)).n
  await send(save(0, 'repeat'))
  await send(save(0, 'repeat'), 'beta')
  await send({ action: 'create', id: 'second', name: '副本' })
  await send(save(0, 'repeat', 'second'))
  assert.equal(count('alpha'), 1)
  await send(save(1, 'unique'))
  const restored = await send({ action: 'restore', id: 'main', version: 2, at: 1, run: 'restore' })
  assert.equal(restored.page.files[0].text, 'repeat')
  for (let version = 3; version < 10; version++) await send(save(version, 'different'))
  assert.equal(count('alpha'), 2)
  await send(erase('second', 1))
  assert.equal(count('alpha'), 1)
  await send(erase('main', 10))
  assert.equal(count('alpha'), 0)
  assert.equal(count('beta'), 1)
  assert.equal((await send(open, 'beta')).page.files[0].text, 'repeat')
  const { bytes: total } = db.prepare('SELECT bytes FROM workspace_meter').get()
  assert.equal(total, db.prepare('SELECT sum(bytes) n FROM workspace_scopes').get().n)
  healthy(db)
})

test('只读取目标版本，正文内容被意外修改时拒绝使用该版本', async (t) => {
  const { db, send } = fixture(t)
  await send(save(0, 'early'))
  const head = await send(save(1, 'later'))
  db.exec("UPDATE workspace_blobs SET content='other' WHERE content='early'")
  assert.deepEqual(await send(open), head)
  await assert.rejects(send({ ...open, at: 1 }), /原数据/)
  await assert.rejects(
    send({ action: 'restore', id: 'main', version: 2, at: 1, run: 'restore' }),
    /原数据/,
  )
  assert.deepEqual(await send(open), head)
})

test('旧组织库升级保留 20000 笔用量，快照列表、历史回收和待上报队列走索引', (t) => {
  const path = join(temporary(t), 'organization.sqlite')
  const pending = `SELECT ref,completed,attempt FROM billing61_usage WHERE tenant=? AND subscription=? AND cycle=?
      AND cents>0 AND sent IS NULL AND (attempt IS NULL OR attempt>?) ORDER BY completed,ref LIMIT 10`
  const args = ['tenant', 'sub', 1, 0]
  const list = `SELECT id,name,version,updated,bytes,device FROM cloud_snapshots LEFT JOIN cloud_writers USING(id)
          WHERE owner=? ORDER BY updated DESC,cloud_snapshots.rowid DESC`
  const history =
    'SELECT rowid AS pos, sum(bytes) OVER (ORDER BY rowid DESC) AS total FROM cloud_history WHERE owner=?'
  const old = openStationDatabase(path)
  let baseline
  try {
    ledgerStore(old)
    old.exec(`
      DROP INDEX billing61_pending;
      DROP INDEX cloud_updated;
      DROP INDEX cloud_history_owner;
      INSERT INTO billing61_accounts(tenant,started) VALUES('tenant',1);
      WITH RECURSIVE ids(n) AS (VALUES(1) UNION ALL SELECT n+1 FROM ids WHERE n<20000)
      INSERT INTO billing61_usage(tenant,job,actor,completed,subscription,cycle,cents,ref,sent)
      SELECT 'tenant','job'||n,'actor',n,'sub',1,1,'ref'||n,CASE WHEN n<=19980 THEN 1 END FROM ids;
      INSERT INTO cloud_users VALUES('owner','account','display','salt','verifier');
      INSERT INTO cloud_snapshots VALUES('owner','one','first',2,100,3,'111'),('owner','two','second',1,100,3,'222');
      INSERT INTO cloud_history VALUES('owner','one',1,NULL,'first',99,3,'000');
    `)
    baseline = old.prepare(pending).all(...args)
    assert.match(queryPlan(old, pending, ...args), /TEMP B-TREE/)
    assert.match(queryPlan(old, list, 'owner'), /TEMP B-TREE/)
    assert.match(queryPlan(old, history, 'owner'), /TEMP B-TREE/)
  } finally {
    old.close()
  }
  const db = openStationDatabase(path)
  try {
    const ledger = ledgerStore(db)
    const account = { tenant: 'tenant', subscription: 'sub', starts: 1 }
    assert.equal(ledger.cycleCount(account), 20000)
    assert.deepEqual(ledger.batch(account, 0), baseline)
    assert.equal(baseline.length, 10)
    const snapshots = snapshotStore(db)
    assert.deepEqual(
      snapshots.list('owner').map((s) => s.id),
      ['two', 'one'],
    )
    assert.equal('raw' in snapshots.list('owner')[0], false)
    assert.equal('raw' in snapshots.history('owner', 'one')[0], false)
    assert.equal(snapshots.revision('owner', 'one', 1).raw, '000')
    assert.equal(snapshots.pull('owner', 'one').raw, '111')
    for (const [sql, index, params] of [
      [pending, 'billing61_pending', args],
      [list, 'cloud_updated', ['owner']],
      [history, 'cloud_history_owner', ['owner']],
    ]) {
      const plan = queryPlan(db, sql, ...params)
      assert.match(plan, new RegExp(index))
      assert.doesNotMatch(plan, /TEMP B-TREE/)
    }
    assert.throws(
      () => db.exec("INSERT INTO cloud_history VALUES('owner','missing',1,NULL,'bad',99,3,'000')"),
      /FOREIGN KEY/,
    )
    healthy(db)
  } finally {
    db.close()
  }
})

test('桌面预览保留授权时的正文，重用编码缓冲区不会篡改已预览文件或留下临时文件', async (t) => {
  const directory = temporary(t)
  const buffer = Buffer.alloc(2 * 1024 * 1024)
  const handle = createDesktop({
    directory,
    prepare: ({ name, text }, format) => {
      buffer.write(text)
      return { name, format, bytes: buffer.subarray(0, text.length) }
    },
  })
  const invoke = (command, company = 'alpha') => handle({ client, company, command })
  const preview = { action: 'preview', name: 'deliver.txt', text: 'hello', format: 'txt' }
  const first = await invoke(preview)
  const next = await invoke(preview)
  const other = await invoke({ ...preview, text: 'world' }, 'beta')
  const commit = ({ nonce }) => ({ action: 'commit', approved: true, nonce })
  await assert.rejects(invoke(commit(first), 'beta'), /授权/)
  await invoke(commit(first))
  await assert.rejects(invoke(commit(next)), /同名/)
  await invoke(commit(other), 'beta')
  for (const [company, content] of [
    ['alpha', 'hello'],
    ['beta', 'world'],
  ]) {
    const folder = join(directory, 'desktop', scope(company).slice(0, 32))
    assert.deepEqual(readdirSync(folder), [preview.name])
    assert.equal(readFileSync(join(folder, preview.name), 'utf8'), content)
  }
})

test('专用窗口替换下载和关闭时中断旧流，临时副本最终全部删除', async () => {
  const origin = 'https://example.org'
  const page = Object.assign(new EventEmitter(), { goto: async () => {}, url: () => origin + '/' })
  const context = {
    routeWebSocket: async () => {},
    route: async () => {},
    newPage: async () => page,
    on() {},
  }
  const browser = Object.assign(new EventEmitter(), {
    newContext: async () => context,
    close: async () => {},
  })
  const handle = createWindow({
    env: { CONSORS_WINDOW_ORIGINS: origin },
    lookup: async () => ['93.184.216.34'],
    load: () => ({ path: '/test', chromium: { launch: async () => browser } }),
  })
  const { ticket } = await handle({ action: 'window', op: 'open', origin, confirmed: true })
  const command = (op) => handle({ action: 'window', op, ticket, confirmed: true })
  let cancelled = 0,
    deleted = 0
  const start = (stream) =>
    page.listeners('download')[0]({
      url: () => origin + '/table.csv',
      suggestedFilename: () => 'table.csv',
      createReadStream: async () => stream,
      cancel: async () => {
        cancelled++
      },
      delete: async () => {
        deleted++
      },
    })
  const old = new PassThrough()
  const first = start(old)
  await Promise.resolve()
  const text = '字段,值\n报价,100'
  const bytes = Buffer.from(text)
  const second = start(
    Readable.from(Array.from(bytes, (_, index) => bytes.subarray(index, index + 1))),
  )
  assert.equal(old.destroyed, true)
  await Promise.all([first, second])
  assert.deepEqual(await command('receive'), { text })
  const last = new PassThrough()
  const waiting = start(last)
  await Promise.resolve()
  await command('close')
  assert.equal(last.destroyed, true)
  await waiting
  assert.equal(cancelled, 2)
  assert.equal(deleted, 3)
})

test('配置与文件字节相同时复用内容，先移除文件后保留配置，清空后才回收', async (t) => {
  const { db, send } = fixture(t)
  const script = { language: 'python', code: 'print(123)', inputs: [], packages: [] }
  const count = () => db.prepare('SELECT count(*) n FROM workspace_blobs').get().n
  await send(save(0, JSON.stringify(script)))
  await send({ action: 'program', id: 'main', version: 1, run: 'config', script })
  assert.equal(count(), 1)
  await send({ action: 'remove', id: 'main', version: 2, run: 'remove', name: 'input.txt' })
  for (let version = 3; version < 9; version++)
    await send({ action: 'program', id: 'main', version, run: 'config', script })
  assert.equal(count(), 1)
  assert.deepEqual((await send(open)).page.program, script)
  await send(erase('main', 9))
  assert.equal(count(), 0)
  healthy(db)
})
