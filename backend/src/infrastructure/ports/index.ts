import type { Scope, Requests, Adapter, Adapters, Clock, ResourceName, Revision, Key, Lease } from './contract.ts'
import {
  check,
  digest,
  duration,
  label,
  maxObjectBytes,
  maxTextBytes,
  normalized,
  ResourceError,
} from './contract.ts'
import { local } from './in-process.ts'

interface Options { clock?: Clock; adapters?: Partial<Adapters>; timeoutMs?: number }

function checked<N extends ResourceName>(name: N, provider?: Adapter<N>): Adapter<N> {
  check(provider && [...methods[name], 'close'].every((op) => typeof Reflect.get(provider, op) === 'function'))
  return provider
}

function validLease(value: unknown): value is Lease {
  return !!value && typeof value === 'object' && 'until' in value && typeof value.until === 'number' &&
    'id' in value && typeof value.id === 'string' && 'revision' in value && typeof value.revision === 'string' &&
    'token' in value && typeof value.token === 'string'
}

const methods = {
  cache: ['put', 'get', 'remove'],
  objects: ['put', 'get', 'remove'],
  vectors: ['put', 'search', 'remove'],
  queue: ['offer', 'claim', 'cancel', 'complete'],
}

function objectId(id: unknown) {
  check(typeof id === 'string' && /^[a-f0-9]{64}$/.test(id))
  return id
}

function isText(x: unknown): x is string {
  return (
    typeof x === 'string' &&
    x.length <= maxTextBytes &&
    x.isWellFormed() &&
    Buffer.byteLength(x) <= maxTextBytes
  )
}

function copy(bytes: unknown) {
  check(bytes instanceof Uint8Array && bytes.length > 0 && bytes.length <= maxObjectBytes)
  return new Uint8Array(bytes)
}

function rank(rows: unknown, allowed: Set<string>, limit: number) {
  check(Array.isArray(rows) && rows.length <= limit, 'unavailable')
  return rows.map((row: unknown) => {
    check(row && typeof row === 'object' && 'id' in row && 'score' in row, 'unavailable')
    const { id, score } = row
    check(typeof id === 'string' && typeof score === 'number', 'unavailable')
    check(allowed.delete(id) && Number.isFinite(score) && Math.abs(score) <= 1, 'unavailable')
    return { id, score }
  })
}

// Return control to the caller even when an adapter ignores cancellation.
// Its slot remains occupied until the adapter settles, bounding abandoned work.
async function waitFor(result: Promise<unknown>, stop: AbortSignal, deadline: AbortController, timeoutMs: number) {
  const timer = setTimeout(() => deadline.abort(new ResourceError('unavailable')), timeoutMs)
  let cancel: () => void = () => {}
  const cancelled = new Promise((_, reject) => {
    cancel = () => reject(stop.reason)
    if (stop.aborted) cancel()
    else stop.addEventListener('abort', cancel, { once: true })
  })
  try {
    return await Promise.race([result, cancelled])
  } finally {
    clearTimeout(timer)
    stop.removeEventListener('abort', cancel)
  }
}

// Adapters are server-owned. The caller binds a trusted space and owner once.
// Each operation forwards a projection, never raw command fields or credentials.
export function openResourcePorts({ clock = Date.now, adapters = {}, timeoutMs = 5000 }: Options = {}) {
  duration(timeoutMs, 60_000)
  const controller = new AbortController()
  let pending = 0
  check(
    typeof clock === 'function' && Object.keys(adapters).every((k) => Object.hasOwn(methods, k)),
  )
  const providers: Adapters = {
    cache: Object.hasOwn(adapters, 'cache') ? checked('cache', adapters.cache) : local.cache(clock),
    objects: Object.hasOwn(adapters, 'objects') ? checked('objects', adapters.objects) : local.objects(clock),
    vectors: Object.hasOwn(adapters, 'vectors') ? checked('vectors', adapters.vectors) : local.vectors(clock),
    queue: Object.hasOwn(adapters, 'queue') ? checked('queue', adapters.queue) : local.queue(clock),
  }

  function scope({ space, owner }: Scope) {
    check(!controller.signal.aborted, 'closed')
    const identity = Object.freeze({ space: label(space), owner: label(owner) })
    async function invoke<N extends ResourceName, K extends keyof Requests[N] & string>(
      name: N, op: K, { signal }: { signal?: AbortSignal }, data: Requests[N][K],
    ) {
      check(!controller.signal.aborted, 'closed')
      check(pending < 32, 'capacity')
      const deadline = new AbortController()
      const signals = [controller.signal, deadline.signal]
      if (signal) signals.push(signal)
      const stop = AbortSignal.any(signals)
      stop.throwIfAborted()
      pending++
      let deferred = false
      try {
        const adapter: Adapter<N> = providers[name]
        let result = adapter[op](identity, { ...data, signal: stop })
        if (result && typeof result === 'object' && 'then' in result && typeof result.then === 'function') {
          const settled = Promise.resolve(result).finally(() => {
            pending--
          })
          deferred = true
          result = await waitFor(settled, stop, deadline, timeoutMs)
        }
        stop.throwIfAborted()
        if (op === 'offer') {
          check(
            typeof result === 'string' && ['queued', 'leased', 'done', 'cancelled', 'expired'].includes(result),
            'unavailable',
          )
        } else if (op === 'put' && name !== 'objects') {
          check(result === true, 'unavailable')
        } else if (['remove', 'complete', 'cancel'].includes(op)) {
          check(typeof result === 'boolean', 'unavailable')
        }
        return result
      } catch (error) {
        stop.throwIfAborted()
        if (error instanceof ResourceError) throw error
        throw new ResourceError('unavailable')
      } finally {
        if (!deferred) pending--
      }
    }
    const remove = (name: Exclude<ResourceName, 'queue'>) => async (p: Key) =>
      invoke(name, 'remove', p, { id: name === 'objects' ? objectId(p.id) : label(p.id) })
    const job = (p: Revision) => ({ id: label(p.id), revision: label(p.revision) })
    return {
      cache: {
        async put(p: Requests['cache']['put']) {
          check(isText(p.value))
          return invoke('cache', 'put', p, {
            id: label(p.id),
            value: p.value,
            ttlMs: duration(p.ttlMs),
          })
        },
        async get(p: Key) {
          const value = await invoke('cache', 'get', p, { id: label(p.id) })
          check(value === undefined || isText(value), 'unavailable')
          return value
        },
        remove: remove('cache'),
      },
      objects: {
        async put(p: Omit<Requests['objects']['put'], 'id'>) {
          const bytes = copy(p.bytes)
          const id = digest(bytes)
          const stored = await invoke('objects', 'put', p, { id, bytes, ttlMs: duration(p.ttlMs) })
          check(stored === id, 'unavailable')
          return id
        },
        async get(p: Key) {
          const id = objectId(p.id)
          const data = await invoke('objects', 'get', p, { id })
          if (data === undefined) return
          const bytes = copy(data)
          check(digest(bytes) === id, 'unavailable')
          return bytes
        },
        remove: remove('objects'),
      },
      vectors: {
        async put(p: Requests['vectors']['put']) {
          return invoke('vectors', 'put', p, {
            id: label(p.id),
            model: label(p.model),
            vector: normalized(p.vector),
            ttlMs: duration(p.ttlMs),
          })
        },
        async search(p: Omit<Requests['vectors']['search'], 'limit'> & {limit?: number}) {
          check(Array.isArray(p.allowed) && p.allowed.length <= 64)
          const allowed = new Set(Array.from(p.allowed, label))
          const limit = duration(p.limit ?? 6, 10)
          const rows = await invoke('vectors', 'search', p, {
            model: label(p.model),
            vector: normalized(p.vector),
            allowed: [...allowed],
            limit,
          })
          return rank(rows, allowed, limit)
        },
        remove: remove('vectors'),
      },
      queue: {
        async offer(p: Requests['queue']['offer']) {
          return invoke('queue', 'offer', p, { ...job(p), ttlMs: duration(p.ttlMs) })
        },
        async claim(p: Requests['queue']['claim']) {
          const lease = await invoke('queue', 'claim', p, { leaseMs: duration(p.leaseMs, 60_000) })
          if (lease === undefined) return
          check(validLease(lease) && Number.isSafeInteger(lease.until), 'unavailable')
          return { ...job(lease), token: label(lease.token), until: lease.until }
        },
        async complete(p: Requests['queue']['complete']) {
          return invoke('queue', 'complete', p, { id: label(p.id), token: label(p.token) })
        },
        async cancel(p: Requests['queue']['cancel']) {
          return invoke('queue', 'cancel', p, job(p))
        },
      },
    }
  }

  function close() {
    if (controller.signal.aborted) return
    controller.abort()
    let failed = false
    for (const adapter of new Set(Object.values(providers))) {
      try {
        adapter.close()
      } catch {
        failed = true
      }
    }
    if (failed) throw new ResourceError('unavailable')
  }

  return { scope, close }
}
