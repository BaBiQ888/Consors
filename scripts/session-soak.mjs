import assert from 'node:assert/strict'
import { getEventListeners } from 'node:events'
import { mkdtempSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { setImmediate as tick, setTimeout as pause } from 'node:timers/promises'
import { parseArgs } from 'node:util'
import { openEmployeeRepository } from '../backend/dist/modules/employees/application/recovery.js'
import { createSessions, spaceOf } from '../backend/dist/modules/employees/application/sessions.js'
import { isEntry } from './is-entry.mjs'

const space = spaceOf(JSON.stringify(['b'.repeat(48), 'session-soak']))
const owners = Array.from({ length: 8 }, (_, i) => 'employee-' + i)

function options(args) {
  const { values } = parseArgs({
    args,
    options: {
      batches: { type: 'string', default: '8' },
      'pause-ms': { type: 'string', default: '25' },
      seconds: { type: 'string', default: '30' },
    },
  })
  function integer(key, min, max) {
    const value = values[key]
    if (!/^\d+$/.test(value) || Number(value) < min || Number(value) > max)
      throw Error('--' + key + ' 必须为 ' + min + ' 至 ' + max + ' 的整数。')
    return Number(value)
  }
  return {
    batches: integer('batches', 1, 8192),
    pauseMs: integer('pause-ms', 0, 60000),
    seconds: integer('seconds', 1, 86400),
  }
}

// The first turn yields to the event loop so every cancellation targets a
// queued item. No additional batch starts until all promises have settled.
async function batch(sessions, ids, number) {
  const running = new Set()
  const controls = []
  const cancel = []
  const jobs = []
  function controller() {
    const control = new AbortController()
    controls.push(control)
    return control
  }
  for (const owner of owners) {
    async function decide(row) {
      assert.ok(!running.has(owner), '同一员工同时开始多个决策')
      running.add(owner)
      if (!ids.has(owner)) ids.set(owner, row.id)
      assert.equal(row.id, ids.get(owner))
      await tick()
      running.delete(owner)
    }
    jobs.push(sessions.run({ space, owner, kind: 'private', signal: controller().signal }, decide))
    const control = controller()
    const pending = sessions.run({ space, owner, kind: 'agent', signal: control.signal }, decide)
    cancel.push(control)
    jobs.push(assert.rejects(pending, (err) => err === control.signal.reason))
    const event = { space, owner, kind: 'reply', id: 'meeting-' + number }
    jobs.push(sessions.record({ ...event, signal: controller().signal }))
    jobs.push(sessions.record({ ...event, signal: controller().signal }))
    jobs.push(sessions.run({ space, owner, kind: 'revision', signal: controller().signal }, decide))
  }
  const peak = sessions.stats()
  for (const control of cancel) control.abort()
  const waiting = sessions.stats().waiting
  const results = await Promise.allSettled(jobs)
  for (const result of results) if (result.status === 'rejected') throw result.reason
  assert.equal(peak.active, owners.length)
  assert.equal(peak.waiting, 4 * owners.length)
  assert.equal(waiting, peak.waiting - cancel.length)
  assert.deepEqual(sessions.stats(), { active: 0, waiting: 0 })
  const listeners = controls.reduce(
    (sum, control) => sum + getEventListeners(control.signal, 'abort').length,
    0,
  )
  assert.equal(listeners, 0, '本批存在未移除的取消监听器')
  for (const owner of owners) {
    const row = sessions.get(space, owner)
    assert.equal(row.id, ids.get(owner))
    assert.equal(row.turns, 3 * number)
    assert.equal(row.lastKind, 'revision')
  }
  return { peakActive: peak.active, peakWaiting: peak.waiting, listeners }
}

function files(path) {
  const size = (suffix) => statSync(path + suffix, { throwIfNoEntry: false })?.size ?? 0
  return { db: size(''), wal: size('-wal'), shm: size('-shm'), journal: size('-journal') }
}

function inspectClosedStore(path, batches) {
  const db = new DatabaseSync(path, { readOnly: true })
  try {
    const rows = db
      .prepare('SELECT owner, count(*) AS n FROM employee_events WHERE space=? GROUP BY owner')
      .all(space)
    assert.equal(rows.length, batches ? owners.length : 0)
    for (const row of rows) assert.equal(row.n, Math.min(batches, 128))
    return {
      retainedEvents: rows.reduce((sum, row) => sum + row.n, 0),
      pageSize: db.prepare('PRAGMA page_size').get().page_size,
      pages: db.prepare('PRAGMA page_count').get().page_count,
      freePages: db.prepare('PRAGMA freelist_count').get().freelist_count,
    }
  } finally {
    db.close()
  }
}

export async function sessionSoak(args = [], signal) {
  const limit = options(args)
  const root = mkdtempSync(join(tmpdir(), 'consors-session-soak-'))
  const path = join(root, 'employees.sqlite')
  const start = performance.now()
  const remaining = () => limit.seconds * 1000 - (performance.now() - start)
  const samples = []
  const ids = new Map()
  let batches = 0
  let stats = { peakActive: 0, peakWaiting: 0, listeners: 0 }
  function sample() {
    global.gc?.()
    const { rss, heapUsed, external, arrayBuffers } = process.memoryUsage()
    samples.push({
      batches,
      ms: Math.round(performance.now() - start),
      rss,
      heapUsed,
      external,
      arrayBuffers,
      bytes: files(path),
    })
  }
  try {
    const store = openEmployeeRepository(path)
    const sessions = createSessions(store.sessionStore)
    try {
      sample()
      const interval = Math.ceil(limit.batches / 8)
      while (batches < limit.batches && !signal?.aborted && remaining() > 0) {
        stats = await batch(sessions, ids, batches + 1)
        batches++
        if (batches === 1 || batches % interval === 0) sample()
        if (batches < limit.batches && limit.pauseMs && remaining() > 0) {
          try {
            await pause(Math.min(limit.pauseMs, remaining()), undefined, { signal })
          } catch (error) {
            if (!signal?.aborted || error.name !== 'AbortError') throw error
          }
        }
      }
      if (samples.at(-1).batches !== batches) sample()
    } finally {
      sessions.close()
      store.close()
    }
    const sqlite = inspectClosedStore(path, batches)
    return {
      node: process.version,
      forcedGc: !!global.gc,
      limit,
      stoppedBy: signal?.aborted ? 'signal' : batches === limit.batches ? 'batches' : 'seconds',
      employees: ids.size,
      batches,
      turns: batches * owners.length * 3,
      cancelled: batches * owners.length,
      duplicates: batches * owners.length,
      ...stats,
      ...sessions.stats(),
      samples,
      sqlite: { ...sqlite, afterClose: files(path) },
    }
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

if (isEntry(import.meta.url)) {
  const controller = new AbortController()
  const stop = (name) => {
    process.exitCode = name === 'SIGINT' ? 130 : 143
    controller.abort()
  }
  process.on('SIGINT', stop)
  process.on('SIGTERM', stop)
  try {
    console.log(JSON.stringify(await sessionSoak(process.argv.slice(2), controller.signal), null, 2))
  } finally {
    process.off('SIGINT', stop)
    process.off('SIGTERM', stop)
  }
}
