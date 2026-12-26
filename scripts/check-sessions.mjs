import assert from 'node:assert/strict'
import { getEventListeners } from 'node:events'
import { setImmediate as tick } from 'node:timers/promises'
import { openEmployeeRepository } from '../backend/dist/modules/employees/application/recovery.js'
import { createSessions, spaceOf } from '../backend/dist/modules/employees/application/sessions.js'
import { openHarness } from '../backend/dist/modules/employees/runtime.js'
import { isEntry } from './is-entry.mjs'

// Reproducible without a provider, credentials, or access to a user's workspaces.
export async function checkSessions() {
  const client = 'a'.repeat(48),
    company = 'fixture',
    key = JSON.stringify([client, company]),
    space = spaceOf(key)
  const store = openEmployeeRepository(':memory:')
  const sessions = createSessions(store.sessionStore)
  const service = openHarness({ store, sessions, settings: {}, duty: {} })
  const call = (body) => service.request({ client, company, ...body })
  const bytes = (obj) => Buffer.byteLength(JSON.stringify(obj))
  try {
    const tasks = Array.from({ length: 32 }, (_, i) => ({
      id: 'report' + i,
      root: 'report' + i,
      owner: 'e0',
      source: '样本'.repeat(5000),
      engine: 'local',
      phase: 'done',
      team: ['e0'],
      attempts: 1,
      history: [],
      usage: { input: 0, output: 0, unknown: 0 },
    }))
    store.write(key, { company, tasks, employees: [], sessions: [], grants: [] })
    const full = await call({ op: 'read' })
    const same = await call({ op: 'read', ifRevision: full.revision })
    assert.ok(same.unchanged)
    const samples = []
    let peak = 0
    for (let round = 0; round < 5; round++) {
      const start = performance.now()
      for (let i = 0; i < 32; i++) {
        const controllers = Array.from({ length: 64 }, () => new AbortController())
        const batch = controllers.map(({ signal }, j) =>
          sessions.run({ space, owner: 'e' + (j % 16), kind: 'private', signal }, async () => {
            peak = Math.max(peak, sessions.stats().active)
            await tick()
          }),
        )
        await Promise.all(batch)
        assert.deepEqual(sessions.stats(), { active: 0, waiting: 0 })
        for (const ctrl of controllers)
          assert.equal(getEventListeners(ctrl.signal, 'abort').length, 0)
      }
      await tick()
      global.gc?.()
      const { heapUsed, rss, arrayBuffers } = process.memoryUsage()
      samples.push({
        round: round + 1,
        turns: (round + 1) * 2048,
        ms: Math.round(performance.now() - start),
        heapUsed,
        rss,
        arrayBuffers,
      })
    }
    const summary = await call({ op: 'sessions', owners: ['e0'] })
    const delta = await call({ op: 'read', ifRevision: full.revision, sessionChanges: true })
    assert.ok(delta.sessionsOnly)
    assert.equal(delta.sessions.length, 16)
    assert.ok(delta.sessions.every((s) => s.turns === 640))
    assert.equal(peak, 8)
    assert.ok(bytes(delta) < bytes(full) / 100)
    assert.ok(bytes(same) < 200)
    return {
      node: process.version,
      gc: !!global.gc,
      peak,
      ...sessions.stats(),
      bytes: {
        full: bytes(full),
        unchanged: bytes(same),
        one: bytes(summary),
        sessions: bytes(delta),
      },
      samples,
    }
  } finally {
    service.close()
    sessions.close()
    store.close()
  }
}
if (isEntry(import.meta.url)) console.log(JSON.stringify(await checkSessions(), null, 2))
