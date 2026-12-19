import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { copyFileSync, mkdtempSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import { apply, quota } from '../backend/dist/generated/workspace.js'
import { accessWorkspace } from '../backend/dist/modules/tools/workspace-store.js'
import { createWorkspace } from '../backend/dist/modules/tools/workspace.js'

const open = { id: 'main', action: 'open' }
const client = 'f'.repeat(48)
const scope = createHash('sha256').update(client + '\nalpha').digest('hex')
const text = '档'.repeat(3200)
const bytes = Buffer.byteLength(text)
const save = (version, body) => ({
  id: 'main', action: 'save', run: 'edit', kind: 'input', version,
  file: { name: 'part0.txt', text: body },
})

function sample() {
  const pages = Array.from({ length: quota.versions }, (_, i) => ({
    version: quota.versions - i,
    time: 1700000000000 - i,
    action: '保存文件',
    program: null,
    files: Array.from({ length: quota.files }, (_, j) => ({
      name: 'part' + j + '.txt', text, run: 'file' + j, kind: j % 2 ? 'output' : 'input',
    })),
  }))
  return { schema: 1, books: [{ id: 'main', name: '资料', pages }] }
}

// Count just the bytes of file bodies crossing the SQLite driver. The public
// response must retain all file names, metadata and text in original order.
function observe(db) {
  const stats = { read: 0, bound: 0, plans: [] }
  const traced = {
    exec: (sql) => db.exec(sql),
    prepare(sql) {
      const stmt = db.prepare(sql)
      if (/INSERT INTO workspace_blobs|FROM workspace_blobs WHERE .*content=\?/i.test(sql)) {
        const method = sql.startsWith('INSERT') ? 'run' : 'get'
        return {
          [method](...args) {
            stats.bound += Buffer.byteLength(args.at(-1))
            return stmt[method](...args)
          },
        }
      }
      if (sql.includes('SELECT digest,content FROM workspace_blobs')) {
        return {
          all(...args) {
            const plan = db.prepare('EXPLAIN QUERY PLAN ' + sql).all(...args)
            stats.plans.push(plan.map((p) => p.detail).join('\n'))
            const rows = stmt.all(...args)
            for (const row of rows) stats.read += Buffer.byteLength(row.content)
            return rows
          },
        }
      }
      return stmt
    },
  }
  return { stats, send: (cmd) => accessWorkspace(traced, scope, cmd) }
}

test('M85 工作区同页 12 项、6 版共用正文，按页查询和追加只传输变化内容', (t) => {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())
  const all = sample()
  db.exec('CREATE TABLE storage(scope TEXT PRIMARY KEY, body TEXT NOT NULL)')
  db.prepare('INSERT INTO storage VALUES (?,?)').run(scope, JSON.stringify(all))
  const { stats, send } = observe(db)
  const expected = apply(all, open)
  assert.deepEqual(send(open), expected)
  assert.equal(stats.bound, bytes)
  assert.equal(db.prepare('SELECT count(*) n FROM workspace_files').get().n, 72)
  assert.equal(db.prepare('SELECT count(*) n FROM workspace_blobs').get().n, 1)
  const legacy = db.prepare(
    `SELECT name,kind,run,digest,content FROM workspace_files JOIN workspace_blobs USING(scope,digest)
     WHERE scope=? AND book=? AND version=? ORDER BY position`,
  ).all(scope, 'main', expected.head)
  const original = legacy.reduce((n, row) => n + Buffer.byteLength(row.content), 0)
  assert.equal(original, quota.files * bytes)
  assert.deepEqual(send(open), expected)
  assert.equal(stats.read, bytes)
  assert.equal(stats.plans.length, 1)
  assert.match(stats.plans[0], /SEARCH workspace_blobs USING PRIMARY KEY/)
  const bound = stats.bound
  const restored = send({ id: 'main', action: 'restore', at: 1, version: 6, run: 'restore' })
  assert.deepEqual(restored.page.files, expected.page.files)
  assert.equal(stats.bound, bound)
  const updated = send(save(7, '新资料'))
  assert.equal(updated.page.files[0].text, '新资料')
  assert.equal(stats.bound - bound, Buffer.byteLength('新资料'))
  assert.deepEqual(send(open), updated)
  assert.equal(db.prepare('SELECT count(*) n FROM workspace_blobs').get().n, 2)
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), [])
  t.diagnostic(JSON.stringify({
    joinedBodyBytes: original, distinctBodyBytes: bytes,
    responseBytes: Buffer.byteLength(JSON.stringify(expected)), plan: stats.plans[0],
  }))
})

function office(t) {
  const directory = mkdtempSync(join(tmpdir(), 'consors-files-'))
  t.after(() => rmSync(directory, { recursive: true, force: true }))
  const file = join(directory, 'workspace.sqlite')
  const service = createWorkspace({ directory })
  const send = (command, company = 'alpha') => service({ command, company, client })
  function access(work) {
    const db = new DatabaseSync(file)
    try {
      return work(db)
    } finally {
      db.close()
    }
  }
  return { directory, file, send, access }
}

test('M85 引用追加失败回滚，跨公司独立回收，停服备份恢复历史与当前版', async (t) => {
  const { directory, file, send, access } = office(t)
  const first = await send(save(0, text))
  const other = await send(save(0, text), 'beta')
  const count = () => access((db) => db.prepare('SELECT count(*) n FROM workspace_blobs').get().n)
  assert.equal(count(), 2)
  access((db) => db.exec(`CREATE TRIGGER interrupt_file BEFORE INSERT ON workspace_files
    BEGIN SELECT RAISE(ABORT, 'interrupted'); END;`))
  await assert.rejects(send(save(1, '不应保留')))
  access((db) => db.exec('DROP TRIGGER interrupt_file'))
  assert.deepEqual(await send(open), first)
  assert.equal(count(), 2)
  const second = await send(save(1, '调整后'))
  assert.equal(count(), 3)
  const copy = join(directory, 'backup.sqlite')
  copyFileSync(file, copy)
  await send({ id: 'main', action: 'erase', version: 2, confirmed: true, run: 'clear' })
  assert.equal(count(), 1)
  assert.deepEqual(await send(open, 'beta'), other)
  copyFileSync(copy, file)
  assert.deepEqual(await send(open), second)
  assert.deepEqual((await send({ ...open, at: 1 })).page, first.page)
  assert.equal(count(), 3)
  access((db) => assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []))
  t.diagnostic(JSON.stringify({ backupBytes: statSync(copy).size }))
})

test('M85 共用正文的文件仍逐个检查，跨请求不信任旧内容或缺损引用', async (t) => {
  const { send, access } = office(t)
  await send(save(0, text))
  await send({ ...save(1, text), file: { name: 'part1.txt', text } })
  assert.equal((await send(open)).page.files.length, 2)
  access((db) => db.exec("UPDATE workspace_files SET kind='error' WHERE name='part1.txt'"))
  await assert.rejects(send(open))
  access((db) => {
    db.exec("UPDATE workspace_files SET kind='input' WHERE name='part1.txt'")
    db.prepare('UPDATE workspace_blobs SET content=?').run('错'.repeat(3200))
  })
  await assert.rejects(send(save(2, text)))
  access((db) => {
    db.prepare('UPDATE workspace_blobs SET content=?').run(text)
    db.exec('PRAGMA foreign_keys=OFF; DELETE FROM workspace_blobs;')
  })
  await assert.rejects(send(open))
})
