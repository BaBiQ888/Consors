import type { Clock, Scope, Key, Vector, Adapter, Status } from './contract.ts'
import { randomUUID } from 'node:crypto'
import { check } from './contract.ts'

interface Job {
  id: string
  revision: string
  state: Status
  attempts: number
  token: string | null
  until: number
}

// The number of distinct spaces is bounded by the number of entries. No
// permanent tenant registries, per-key timers or background sweeps are needed.
function table<T>(clock: Clock, maxBytes: number, maxPerSpace: number) {
  const rows = new Map<string, Scope & {expires: number; value: T; bytes: number}>()
  const key = ({ space, owner }: Scope, id: string) => JSON.stringify([space, owner, id])
  function live(k: string, now: number) {
    const row = rows.get(k)
    if (row && row.expires <= now) rows.delete(k)
    else return row
  }
  return {
    get: (scope: Scope, id: string) => live(key(scope, id), clock())?.value,
    remove: (scope: Scope, { id }: Key) => !!live(key(scope, id), clock()) && rows.delete(key(scope, id)),
    put(scope: Scope, id: string, value: T, ttlMs: number, bytes: number) {
      const k = key(scope, id)
      const now = clock()
      let total = bytes,
        used = bytes,
        count = 1
      for (const other of rows.keys()) {
        const row = live(other, now)
        if (!row || other === k) continue
        total += row.bytes
        if (row.space === scope.space) {
          used += row.bytes
          count++
        }
      }
      check(
        (rows.has(k) || rows.size < 256) && count <= 64 && used <= maxPerSpace && total <= maxBytes,
        'capacity',
      )
      rows.set(k, { ...scope, expires: now + ttlMs, value, bytes })
      return true
    },
    *entries({ space, owner }: Scope, now: number) {
      for (const k of rows.keys()) {
        const row = live(k, now)
        if (row?.space === space && row.owner === owner) yield row
      }
    },
    close: () => rows.clear(),
  }
}

const MiB = 1024 * 1024

function cache(clock: Clock): Adapter<'cache'> {
  const rows = table<string>(clock, MiB, MiB / 4)
  return {
    put: (scope, { id, value, ttlMs }) =>
      rows.put(scope, id, value, ttlMs, Buffer.byteLength(value)),
    get: (scope, { id }) => rows.get(scope, id),
    remove: rows.remove,
    close: rows.close,
  }
}

function objects(clock: Clock): Adapter<'objects'> {
  const rows = table<Uint8Array>(clock, 8 * MiB, 2 * MiB)
  return {
    put(scope, { id, bytes, ttlMs }) {
      rows.put(scope, id, bytes, ttlMs, bytes.length)
      return id
    },
    get: (scope, { id }) => rows.get(scope, id),
    remove: rows.remove,
    close: rows.close,
  }
}

function vectors(clock: Clock): Adapter<'vectors'> {
  const rows = table<Vector>(clock, 4 * MiB, MiB)
  return {
    put: (scope, { id, model, vector, ttlMs }) =>
      rows.put(scope, id, { model, vector }, ttlMs, vector.length * 8),
    search(scope, { model, vector, allowed, limit }) {
      const results = []
      for (const id of allowed) {
        const row = rows.get(scope, id)
        if (!row || row.model !== model || row.vector.length !== vector.length) continue
        const dot = row.vector.reduce((score, v, i) => score + v * (vector[i] ?? 0), 0)
        results.push({ id, score: Math.max(-1, Math.min(1, dot)) })
      }
      return results.sort((a, b) => b.score - a.score).slice(0, limit)
    },
    remove: rows.remove,
    close: rows.close,
  }
}

// Only references to idempotent internal wake-ups belong here. A lease
// expiring cannot tell us whether an external side effect went through.
function queue(clock: Clock): Adapter<'queue'> {
  const rows = table<Job>(clock, 128 * 1024, 32 * 1024)
  function state(job: Job, now: number) {
    if (job.state === 'leased' && job.until <= now) {
      job.token = null
      job.state = job.attempts >= 3 ? 'expired' : 'queued'
    }
    return job.state
  }
  return {
    offer(scope, { id, revision, ttlMs }) {
      const old = rows.get(scope, id)
      if (old) {
        check(old.revision === revision, 'conflict')
        return state(old, clock())
      }
      const job: Job = { id, revision, state: 'queued', attempts: 0, token: null, until: 0 }
      rows.put(scope, id, job, ttlMs, Buffer.byteLength(id) + Buffer.byteLength(revision))
      return job.state
    },
    claim(scope, { leaseMs }) {
      const now = clock()
      let first: { value: Job; expires: number } | undefined
      for (const row of rows.entries(scope, now)) {
        const status = state(row.value, now)
        if (status === 'leased') return
        if (status === 'queued') first ??= row
      }
      if (!first) return
      const job = first.value
      job.state = 'leased'
      job.token = randomUUID()
      job.until = Math.min(now + leaseMs, first.expires)
      job.attempts++
      return { id: job.id, revision: job.revision, token: job.token, until: job.until }
    },
    complete(scope, { id, token }) {
      const job = rows.get(scope, id)
      if (!job || state(job, clock()) !== 'leased' || job.token !== token) return false
      job.state = 'done'
      job.token = null
      return true
    },
    cancel(scope, { id, revision }) {
      const job = rows.get(scope, id)
      if (!job || job.revision !== revision || !['queued', 'leased'].includes(state(job, clock())))
        return false
      job.state = 'cancelled'
      job.token = null
      return true
    },
    close: rows.close,
  }
}

export const local = { cache, objects, vectors, queue }
