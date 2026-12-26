import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { workStatusQuery } from '../backend/dist/modules/employees/adapters/work-status.js'
import { readEntry } from '../backend/dist/modules/employees/application/entry.js'
import { openEmployeeRepository } from '../backend/dist/modules/employees/application/recovery.js'
import { spaceOf } from '../backend/dist/modules/employees/application/sessions.js'
import { workStatusReader } from '../backend/dist/modules/employees/application/work-status.js'
import { isEntry } from './is-entry.mjs'

const client = 'a'.repeat(48)
const company = 'storage_fixture'
const key = JSON.stringify([client, company])
const owner = 'editor'
const origin = { kind: 'chat', id: 'exhibition' }
const entry = { op: 'entry', client, company, origin }
const status = { op: 'workStatus', client, company, limit: 20 }
const warmup = 3
const samples = 30
const bytes = (data) => Buffer.byteLength(JSON.stringify(data))
const digest = (data) => createHash('sha256').update(JSON.stringify(data)).digest('hex')

// A storage fixture only. No scheduler, external transport or customer database.
function fixture() {
  const at = 1800000000000
  const session = { id: 'only', owner, turns: 63, created: at, updated: at + 32 }
  const tasks = Array.from({ length: 32 }, (_, i) => {
    const id = 'exhibit' + i
    const source = Array.from({ length: 300 }, (_, n) =>
      '合成资料 ' + (i % 8) + ' 第 ' + n + ' 项，检查通知中的日期和入场要求。').join('\n')
    const text = Array.from({ length: 300 }, (_, n) =>
      '内部观察 ' + id + ' ' + n + ' ' + digest([n, i]).slice(0, 16)).join('\n')
    const queued = i === 31
    const result = queued ? '' : '开放时间已核对。'
    const history = [{ type: 'tool', name: 'find', call: id, text, at: at + i }]
    if (!queued) history.push({ type: 'finish', text: result, at: at + i + 1 })
    return {
      id, root: id, owner, session: session.id, team: [owner], engine: 'model',
      phase: queued ? 'queued' : 'done', created: at + i, updated: at + i + 1,
      attempts: queued ? 1 : 2, limit: 8, goal: '核对通知 ' + i, source, history, result,
      origin: { ...origin, id: i % 2 ? origin.id : 'fair', version: digest(id) },
      grants: [], usage: { input: 20, output: 8, unknown: 0 },
    }
  })
  return { company, tasks, sessions: [session], employees: [], grants: [] }
}

function disk(path) {
  const size = (suffix) => statSync(path + suffix, { throwIfNoEntry: false })?.size ?? 0
  const main = size(''), wal = size('-wal'), shm = size('-shm')
  return { main, wal, shm, total: main + wal + shm }
}

function memory() {
  const { heapUsed, rss, external } = process.memoryUsage()
  return { heapUsed, rss, external }
}

function collect() {
  global.gc()
  return memory()
}

// Time the synchronous request and serialization together. Sample resource
// use after each request, outside the timed region, without keeping replies.
function measure(request, path) {
  for (let i = 0; i < warmup; i++) bytes(request())
  const before = collect()
  const peak = { ...before }
  const times = []
  let responseBytes = 0, peakDisk = 0
  for (let i = 0; i < samples; i++) {
    const start = performance.now()
    responseBytes = bytes(request())
    times.push(performance.now() - start)
    const current = memory()
    for (const field of Object.keys(current)) peak[field] = Math.max(current[field], peak[field])
    peakDisk = Math.max(peakDisk, disk(path).total)
  }
  times.sort((a, b) => a - b)
  const p95Ms = Number(times[Math.ceil(samples * 0.95) - 1].toFixed(4))
  return { p95Ms, responseBytes, peakDisk, before, peak, afterGC: collect() }
}

const listeners = () => process.eventNames().reduce((n, name) => n + process.listenerCount(name), 0)

// M84 checked the status index for existence before reading the full snapshot.
// Load the new SQL only on builds that have it, keeping the baseline runnable.
async function inspect(db) {
  const space = spaceOf(key)
  const explain = (sql, ...args) =>
    db.prepare('EXPLAIN QUERY PLAN ' + sql).all(...args).map((row) => row.detail)
  const plans = {
    status: explain(workStatusQuery(false, false), space, 21),
    byOwner: explain(workStatusQuery(true, false), space, owner, 21),
  }
  const module = new URL('../backend/dist/modules/employees/adapters/entry-index.js', import.meta.url)
  if (existsSync(module)) {
    const { entryQuery } = await import(module.href)
    plans.entry = explain(entryQuery(false), space, origin.kind, origin.id, -1)
  } else {
    plans.entry = explain(
      'SELECT 1 FROM employee_work_status WHERE space=? AND origin_kind=? AND origin_id=? AND id=root LIMIT 1',
      space, origin.kind, origin.id,
    )
    plans.snapshot = explain('SELECT body FROM m72_state WHERE scope=?', key)
  }
  return {
    plans,
    snapshotBytes: db.prepare('SELECT length(CAST(body AS BLOB)) AS n FROM m72_state WHERE scope=?').get(key).n,
  }
}

export async function checkWorkStorage() {
  assert.ok(global.gc, '请用 node --expose-gc scripts/check-work-storage.mjs 运行')
  const dir = mkdtempSync(join(tmpdir(), 'consors-storage-'))
  const path = join(dir, 'probe.sqlite')
  const connections = { opened: 0, closed: 0, peak: 0 }
  function open(factory) {
    const db = factory()
    connections.opened++
    connections.peak = Math.max(connections.peak, connections.opened - connections.closed)
    return db
  }
  function close(db) {
    db.close()
    connections.closed++
  }
  const output = { node: process.version, platform: process.platform, warmup, samples,
    connections, listeners: { before: listeners() }, disk: {}, timings: {} }
  try {
    const store = open(() => openEmployeeRepository(path))
    try {
      output.disk.empty = disk(path)
      const seed = fixture()
      output.input = { roots: seed.tasks.length, bytes: bytes(seed), digest: digest(seed) }
      store.write(key, seed)
      output.disk.seeded = disk(path)
      const readStatus = workStatusReader(store, {
        workStatusRevision: () => 'empty',
        workStatus: () => ({ items: [], revision: 'empty' }),
      })
      const page = readEntry(store, key, entry)
      assert.equal(page.items.length, 8)
      assert.equal(page.more, true)
      assert.equal(page.items[0].id, 'exhibit31')
      assert.equal(readStatus(key, status).items.length, 20)
      assert.doesNotMatch(JSON.stringify([page, readStatus(key, status)]), /合成资料|内部观察/)
      const same = { ...entry, ifRevision: page.revision }
      assert.equal(readEntry(store, key, same).unchanged, true)
      output.timings.status = measure(() => readStatus(key, status), path)
      output.timings.entry = measure(() => readEntry(store, key, entry), path)
      output.timings.unchanged = measure(() => readEntry(store, key, same), path)
      output.timings.update = measure(() => {
        const state = store.read(key)
        state.tasks.at(-1).updated++
        store.write(key, state)
        return { updated: state.tasks.at(-1).updated }
      }, path)
      output.disk.updated = disk(path)
      output.listeners.active = listeners()
      seed.tasks.at(-1).updated += samples + warmup
      assert.deepEqual(store.read(key), seed)
      assert.equal(readEntry(store, key, entry).items[0].updated, seed.tasks.at(-1).updated)
    } finally {
      close(store)
    }
    output.disk.closed = disk(path)
    const db = open(() => new DatabaseSync(path, { readOnly: true }))
    try {
      Object.assign(output, await inspect(db))
    } finally {
      close(db)
    }
    output.listeners.after = listeners()
    assert.equal(connections.opened, connections.closed)
    assert.equal(output.listeners.after, output.listeners.before)
    return output
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

if (isEntry(import.meta.url)) console.log(JSON.stringify(await checkWorkStorage(), null, 2))
