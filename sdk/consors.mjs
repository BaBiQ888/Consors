// Node ESM v1 and v2. No dependency on the platform's source tree or model provider.
import { setTimeout as delay } from 'node:timers/promises'

const fields = {
  capabilities: [],
  submit: ['id', 'goal', 'source', 'limit', 'approved'],
  status: ['id', 'ifRevision'],
  evidence: ['id', 'wakeVersion', 'revision', 'eventId', 'text', 'approved'],
  cancel: ['id', 'approved'],
  accept: ['id', 'deliveryVersion', 'approved'],
}
const errors = {
  400: 'INVALID_REQUEST', 403: 'FORBIDDEN', 404: 'NOT_FOUND',
  409: 'CONFLICT', 413: 'TOO_LARGE', 503: 'UNAVAILABLE',
}

export class ConsorsError extends Error {
  constructor(code, status = 0) {
    super(code)
    this.name = 'ConsorsError'
    this.code = code
    this.status = status
  }
}

const record = (v) => !!v && typeof v === 'object' && !Array.isArray(v)
const integer = (v, min, max) => Number.isSafeInteger(v) && v >= min && v <= max
const id = (v) => typeof v === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(v)
const digest = (v) => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v)
const valid = (condition, code = 'INVALID_REQUEST') => {
  if (!condition) throw new ConsorsError(code)
}

// Copy only scalar fields. A caller cannot override the operation, inject an
// identity or grant, or swap the subscription's work ID while it is paused.
function command(op, params) {
  valid(record(params))
  const data = { version: 1, op }
  for (const key of Object.keys(params)) {
    valid(fields[op].includes(key))
    const value = params[key]
    valid(value === undefined || ['string', 'number', 'boolean'].includes(typeof value))
    if (typeof value === 'string') valid(value.length <= 65536, 'TOO_LARGE')
    data[key] = value
  }
  if (op !== 'capabilities') valid(id(data.id))
  if (op === 'status') valid(data.ifRevision === undefined || digest(data.ifRevision))
  else if (op !== 'capabilities') valid(data.approved === true)
  if (op === 'accept') valid(digest(data.deliveryVersion))
  if (op === 'evidence')
    valid(id(data.wakeVersion) && id(data.eventId) && integer(data.revision, 0, Number.MAX_SAFE_INTEGER - 1) &&
      typeof data.text === 'string')
  if (op === 'submit')
    valid(typeof data.goal === 'string' && typeof data.source === 'string' && Number.isSafeInteger(data.limit))
  return data
}

function unpack(data, { op, id: task, ifRevision }, identity) {
  const r = data?.receipt
  const check = (ok) => valid(ok, 'INVALID_RESPONSE')
  check(data?.version === (identity ? 2 : 1) && record(r))
  if (identity) {
    check(data.app === identity.app && data.owner === identity.owner)
    if (op === 'capabilities') check(r.app === identity.app && r.owner === identity.owner)
    if (op === 'status' && !r.unchanged) check(r.owner === identity.owner)
    if (op === 'audit') {
      check(Array.isArray(r.entries) && r.entries.length <= 64)
      for (const entry of r.entries) {
        check(record(entry) && Object.keys(entry).every(k => ['at', 'work', 'op', 'outcome'].includes(k)) &&
          (entry.work === undefined || (typeof entry.work === 'string' && /^[0-9a-f]{16}$/.test(entry.work))) &&
          typeof entry.op === 'string' && integer(entry.at, 0, Number.MAX_SAFE_INTEGER) &&
          (Object.hasOwn(fields, entry.op) || ['invalid', 'audit'].includes(entry.op)) &&
          ['accepted', 'denied', 'failed'].includes(entry.outcome))
      }
      return r
    }
  }
  if (op === 'capabilities') {
    check(id(r.app) && id(r.owner) && Array.isArray(r.operations) && r.operations.every(id))
    return r
  }
  check(r.id === task)
  if (op !== 'status') {
    check(r.accepted === true)
    return r
  }
  check(digest(r.revision))
  if (r.unchanged === true) {
    check(r.revision === ifRevision)
    return { id: task, revision: r.revision, unchanged: true }
  }
  check(r.unchanged === undefined && id(r.owner) && id(r.phase))
  if (r.wake !== undefined)
    check(id(r.wake?.version) && integer(r.wake.revision, 0, Number.MAX_SAFE_INTEGER) &&
      typeof r.wake.reason === 'string' &&
      (r.wake.quiet === undefined || typeof r.wake.quiet === 'boolean') &&
      (r.wake.expires === undefined || integer(r.wake.expires, 1, Number.MAX_SAFE_INTEGER)))
  if (r.usage !== undefined)
    check(record(r.usage) && ['input', 'output', 'unknown'].every(
      (key) => integer(r.usage[key], 0, Number.MAX_SAFE_INTEGER)))
  if (r.result !== undefined) check(typeof r.result === 'string')
  if (r.deliveryVersion !== undefined) check(digest(r.deliveryVersion))
  if (r.accepted !== undefined) check(typeof r.accepted === 'boolean')
  return r
}

// A custom fetch can reject with arbitrary text or be slow to honor abort.
// Keep that detail private, and discard a response that arrives too late.
async function dispatch(send, url, init) {
  const { signal } = init
  let stop
  const abort = new Promise((_, reject) => {
    stop = () => reject(new ConsorsError('ABORTED'))
    signal.addEventListener('abort', stop, { once: true })
  })
  try {
    const pending = Promise.resolve(send(url, init)).then((response) => {
      if (signal.aborted) void response.body?.cancel().catch(() => {})
      return response
    })
    return await Promise.race([pending, abort])
  } catch {
    throw new ConsorsError('NETWORK')
  } finally {
    signal.removeEventListener('abort', stop)
  }
}

// Bound decoded bytes even when Content-Length is absent or understated.
async function receive(response, signal) {
  const limit = 256 * 1024
  if (response.status !== 200 || response.redirected || !response.body ||
      Number(response.headers.get('content-length')) > limit) {
    void response.body?.cancel().catch(() => {})
    const status = response.status
    throw new ConsorsError(errors[status] ?? 'INVALID_RESPONSE', status)
  }
  const reader = response.body.getReader()
  const cancel = () => void reader.cancel().catch(() => {})
  signal.addEventListener('abort', cancel, { once: true })
  try {
    const decoder = new TextDecoder('utf-8', { fatal: true })
    let size = 0, text = ''
    for (;;) {
      signal.throwIfAborted()
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > limit) throw new Error()
      text += decoder.decode(value, { stream: true })
    }
    return JSON.parse(text + decoder.decode())
  } catch {
    cancel()
    throw new ConsorsError('INVALID_RESPONSE')
  } finally {
    signal.removeEventListener('abort', cancel)
    reader.releaseLock()
  }
}

export function createConsors(options = {}) {
  return client(options)
}

export function createConsorsV2({ app, owner, ...options } = {}) {
  valid(id(app) && id(owner))
  return client(options, { app, owner })
}

function client({ origin, token, fetch: send = globalThis.fetch, timeoutMs = 10000, logger }, identity) {
  valid(typeof origin === 'string' && /^http:\/\/127\.0\.0\.1:[1-9]\d{3,4}$/.test(origin) &&
    integer(Number(origin.split(':').at(-1)), 1024, 65535))
  valid(digest(token) && typeof send === 'function' && integer(timeoutMs, 1, 120000))
  valid(logger === undefined || typeof logger === 'function')

  function report(op, status, code) {
    try {
      // An observer must never change an already committed command's result.
      Promise.resolve(logger?.({ op, status, code })).catch(() => {})
    } catch {}
  }

  async function request(data, signal) {
    const { op } = data
    const body = JSON.stringify(identity ? { ...data, version: 2, app: identity.app, owner: identity.owner } : data)
    valid(Buffer.byteLength(body) <= 65536, 'TOO_LARGE')
    valid(signal === undefined || signal instanceof AbortSignal)
    valid(!signal?.aborted, 'ABORTED')
    const controller = new AbortController()
    const active = controller.signal
    const stop = () => controller.abort()
    signal?.addEventListener('abort', stop, { once: true })
    const timeout = setTimeout(stop, timeoutMs)
    try {
      const response = await dispatch(send, origin + (identity ? '/api/v2/work' : '/api/v1/work'), {
        method: 'POST', signal: active, body, redirect: 'error', credentials: 'omit', cache: 'no-store',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      })
      const result = unpack(await receive(response, active), data, identity)
      active.throwIfAborted()
      report(op, 200, 'OK')
      return result
    } catch (error) {
      const failure = active.aborted ? new ConsorsError(signal?.aborted ? 'ABORTED' : 'TIMEOUT')
        : error instanceof ConsorsError ? error : new ConsorsError('NETWORK')
      report(op, failure.status, failure.code)
      throw failure
    } finally {
      clearTimeout(timeout)
      signal?.removeEventListener('abort', stop)
    }
  }

  async function* subscribe(params, { signal, intervalMs = 1000, maxPolls = 60 } = {}) {
    valid(integer(intervalMs, 100, 60000) && integer(maxPolls, 1, 3600))
    const query = command('status', params)
    for (let i = 0; i < maxPolls; i++) {
      if (i) {
        try {
          await delay(intervalMs, undefined, { signal })
        } catch {
          throw new ConsorsError('ABORTED')
        }
      }
      const snapshot = await request(query, signal)
      if (snapshot.revision === query.ifRevision) continue
      query.ifRevision = snapshot.revision
      yield snapshot
    }
  }

  const methods = Object.fromEntries(Object.keys(fields).map((op) => [
    op, async (params = {}, { signal } = {}) => request(command(op, params), signal),
  ]))
  if (identity) methods.audit = async ({ signal } = {}) => request({ op: 'audit' }, signal)
  return Object.freeze({ ...methods, subscribe })
}
