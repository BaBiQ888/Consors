import {
  check,
  digest,
  duration,
  label,
  maxObjectBytes,
  maxTextBytes,
  normalized,
  ResourceError,
} from './contract.mjs'
import { local } from './in-process.mjs'

const methods = {
  cache: ['put', 'get', 'remove'],
  objects: ['put', 'get', 'remove'],
  vectors: ['put', 'search', 'remove'],
  queue: ['offer', 'claim', 'cancel', 'complete'],
}

function objectId(id) {
  check(typeof id === 'string' && /^[a-f0-9]{64}$/.test(id))
  return id
}

function isText(x) {
  return (
    typeof x === 'string' &&
    x.length <= maxTextBytes &&
    x.isWellFormed() &&
    Buffer.byteLength(x) <= maxTextBytes
  )
}

function copy(bytes) {
  check(bytes instanceof Uint8Array && bytes.length > 0 && bytes.length <= maxObjectBytes)
  return new Uint8Array(bytes)
}

function rank(rows, allowed, limit) {
  check(Array.isArray(rows) && rows.length <= limit, 'unavailable')
  return rows.map(({ id, score }) => {
    check(allowed.delete(id) && Number.isFinite(score) && Math.abs(score) <= 1, 'unavailable')
    return { id, score }
  })
}

// Return control to the caller even when an adapter ignores cancellation.
// Its slot remains occupied until the adapter settles, bounding abandoned work.
async function waitFor(result, stop, deadline, timeoutMs) {
  const timer = setTimeout(() => deadline.abort(new ResourceError('unavailable')), timeoutMs)
  let cancel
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
export function openResourcePorts({ clock = Date.now, adapters = {}, timeoutMs = 5000 } = {}) {
  duration(timeoutMs, 60_000)
  const controller = new AbortController()
  const providers = {}
  let pending = 0
  check(
    typeof clock === 'function' && Object.keys(adapters).every((k) => Object.hasOwn(methods, k)),
  )
  for (const [name, ops] of Object.entries(methods)) {
    const provider = Object.hasOwn(adapters, name) ? adapters[name] : local[name](clock)
    check([...ops, 'close'].every((op) => typeof provider?.[op] === 'function'))
    providers[name] = provider
  }

  function scope({ space, owner }) {
    check(!controller.signal.aborted, 'closed')
    const identity = Object.freeze({ space: label(space), owner: label(owner) })
    async function invoke(name, op, { signal } = {}, data) {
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
        let result = providers[name][op](identity, { ...data, signal: stop })
        if (typeof result?.then === 'function') {
          const settled = Promise.resolve(result).finally(() => {
            pending--
          })
          deferred = true
          result = await waitFor(settled, stop, deadline, timeoutMs)
        }
        stop.throwIfAborted()
        if (op === 'offer') {
          check(
            ['queued', 'leased', 'done', 'cancelled', 'expired'].includes(result),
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
    const remove = (name) => async (p) =>
      invoke(name, 'remove', p, { id: name === 'objects' ? objectId(p.id) : label(p.id) })
    const job = (p) => ({ id: label(p.id), revision: label(p.revision) })
    return {
      cache: {
        async put(p) {
          check(isText(p.value))
          return invoke('cache', 'put', p, {
            id: label(p.id),
            value: p.value,
            ttlMs: duration(p.ttlMs),
          })
        },
        async get(p) {
          const value = await invoke('cache', 'get', p, { id: label(p.id) })
          check(value === undefined || isText(value), 'unavailable')
          return value
        },
        remove: remove('cache'),
      },
      objects: {
        async put(p) {
          const bytes = copy(p.bytes)
          const id = digest(bytes)
          const stored = await invoke('objects', 'put', p, { id, bytes, ttlMs: duration(p.ttlMs) })
          check(stored === id, 'unavailable')
          return id
        },
        async get(p) {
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
        async put(p) {
          return invoke('vectors', 'put', p, {
            id: label(p.id),
            model: label(p.model),
            vector: normalized(p.vector),
            ttlMs: duration(p.ttlMs),
          })
        },
        async search(p) {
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
        async offer(p) {
          return invoke('queue', 'offer', p, { ...job(p), ttlMs: duration(p.ttlMs) })
        },
        async claim(p) {
          const lease = await invoke('queue', 'claim', p, { leaseMs: duration(p.leaseMs, 60_000) })
          if (lease === undefined) return
          check(Number.isSafeInteger(lease.until), 'unavailable')
          return { ...job(lease), token: label(lease.token), until: lease.until }
        },
        async complete(p) {
          return invoke('queue', 'complete', p, { id: label(p.id), token: label(p.token) })
        },
        async cancel(p) {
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
