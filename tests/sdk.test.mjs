import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createConsors, ConsorsError } from '../sdk/consors.mjs'

const origin = 'http://127.0.0.1:4398'
const token = 'a'.repeat(64)
const id = 'notice'
const revision = 'b'.repeat(64)
const next = 'c'.repeat(64)
const status = { id, revision, owner: 'editor', phase: 'listening' }
const submit = { id, approved: true, goal: '起草公告', source: '原始材料', limit: 6 }
const ok = (receipt) => Response.json({ version: 1, receipt })
const client = (fetch, config) => createConsors({ origin, token, fetch, ...config })

test('M86 SDK sends only fixed v1 commands and reports no credentials or work content', async () => {
  const logs = []
  const requests = []
  const caps = { app: 'news', owner: 'editor', operations: ['submit', 'status'] }
  const sdk = client(async (url, init) => {
    requests.push({ url, init })
    return ok(requests.length === 1 ? caps : { id, accepted: true })
  }, { logger: (entry) => { logs.push(entry); throw Error('observer unavailable') } })
  assert.deepEqual(await sdk.capabilities(), caps)
  const writes = {
    submit,
    evidence: { id, approved: true, wakeVersion: 'ask', revision: 0, eventId: 'reply', text: '周五' },
    cancel: { id, approved: true },
    accept: { id, approved: true, deliveryVersion: next },
  }
  for (const [op, params] of Object.entries(writes))
    assert.deepEqual(await sdk[op](params), { id, accepted: true })
  const ops = ['capabilities', ...Object.keys(writes)]
  assert.deepEqual(logs, ops.map((op) => ({ op, code: 'OK', status: 200 })))
  for (const [i, { url, init }] of requests.entries()) {
    assert.equal(url, origin + '/api/v1/work')
    assert.equal(init.method, 'POST')
    assert.equal(init.credentials, 'omit')
    assert.equal(init.redirect, 'error')
    assert.deepEqual(init.headers, { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token })
    assert.deepEqual(JSON.parse(init.body), { version: 1, op: ops[i], ...writes[ops[i]] })
  }
})

test('M86 SDK rejects scope substitution, implicit approvals and oversized UTF-8 before sending', async () => {
  for (const invalid of ['https://example.org', origin + '/path', 'http://user@127.0.0.1:4398', origin + '?'])
    assert.throws(() => createConsors({ origin: invalid, token }), ConsorsError)
  assert.throws(() => createConsors({ origin, token: 'invalid' }), ConsorsError)
  let calls = 0
  const sdk = client(() => { calls++ })
  for (const fields of [
    { approved: false }, { owner: 'other' }, { op: 'cancel' }, { version: 2 },
    { grants: [] }, { toJSON: () => ({ owner: 'other' }) }, { id: { toJSON: () => id } },
  ]) await assert.rejects(sdk.submit({ ...submit, ...fields }), { code: 'INVALID_REQUEST' })
  await assert.rejects(sdk.submit({ ...submit, source: '字'.repeat(23000) }), { code: 'TOO_LARGE' })
  await assert.rejects(sdk.subscribe({ id }, { maxPolls: Infinity }).next(), { code: 'INVALID_REQUEST' })
  await assert.rejects(sdk.subscribe({ id }, { intervalMs: 0 }).next(), { code: 'INVALID_REQUEST' })
  assert.equal(calls, 0)
})

test('M86 SDK does not replay uncertain writes or reflect server and transport text', async () => {
  const logs = []
  const codes = new Map([[400, 'INVALID_REQUEST'], [403, 'FORBIDDEN'], [404, 'NOT_FOUND'],
    [409, 'CONFLICT'], [413, 'TOO_LARGE'], [503, 'UNAVAILABLE'], [0, 'NETWORK']])
  let calls = 0
  for (const [status, code] of codes) {
    const sdk = client(async () => {
      calls++
      if (!status) throw Error(token)
      return Response.json({ error: token, code: token }, { status })
    }, { logger: (item) => logs.push(item) })
    await assert.rejects(sdk.submit(submit), (e) =>
      e instanceof ConsorsError && e.status === status && e.code === code && e.message === code)
  }
  assert.deepEqual(logs, Array.from(codes, ([status, code]) => ({ op: 'submit', status, code })))
  assert.equal(calls, codes.size)
})

test('M86 SDK rejects mismatched receipts and cancels an oversized stream without trusting headers', async () => {
  for (const reply of [
    Response.json({ version: 2, receipt: status }), ok({ ...status, id: 'other' }),
    ok({ ...status, usage: { input: -1, output: 2, unknown: 0 } }),
    ok({ ...status, wake: { version: 'v', revision: 0, reason: 'x', expires: 0 } }),
    ok({ ...status, revision: 'wrong' }), ok({ id, revision, unchanged: true }), new Response('{'),
  ]) await assert.rejects(client(() => reply).status({ id }), { code: 'INVALID_RESPONSE' })
  await assert.rejects(client(() => ok({ id, accepted: false })).submit(submit), { code: 'INVALID_RESPONSE' })
  let cancelled = false
  const stream = new ReadableStream({
    pull(controller) { controller.enqueue(new Uint8Array(65536)) },
    cancel() { cancelled = true },
  })
  await assert.rejects(client(() => new Response(stream)).status({ id }), { code: 'INVALID_RESPONSE' })
  assert.equal(cancelled, true)
  assert.equal(stream.locked, false)
})

test('M86 SDK bounded subscription resumes from the last consumed revision without suppression across jobs', async () => {
  const requests = []
  const sdk = client(async (_, { body }) => {
    requests.push(JSON.parse(body))
    if (requests.length === 1) return ok(status)
    if (requests.length === 2) throw Error('offline')
    if (requests.length === 3) return ok({ id, revision, unchanged: true })
    return ok({ ...status, phase: 'done', revision: next, result: '周五' })
  })
  const params = { id }
  const first = sdk.subscribe(params, { intervalMs: 100 })
  const snapshot = (await first.next()).value
  assert.deepEqual(snapshot, status)
  params.id = 'swapped'
  await assert.rejects(first.next(), { code: 'NETWORK' })
  const changes = []
  for await (const event of sdk.subscribe({ id, ifRevision: snapshot.revision }, { maxPolls: 2, intervalMs: 100 }))
    changes.push(event.revision)
  assert.deepEqual(changes, [next])
  assert.deepEqual(requests.map((r) => [r.id, r.ifRevision]), [
    [id, undefined], [id, revision], [id, revision], [id, revision],
  ])
  for await (const event of sdk.subscribe({ id })) {
    assert.equal(event.revision, next)
    break
  }
  assert.equal(requests.length, 5)
})

test('M86 SDK abort stops polling and request timeout releases a stalled response reader', async () => {
  let calls = 0
  const sdk = client(() => { calls++; return ok(status) })
  const controller = new AbortController()
  const watch = sdk.subscribe({ id }, { signal: controller.signal })
  await watch.next()
  const pending = watch.next()
  controller.abort(token)
  await assert.rejects(pending, { code: 'ABORTED' })
  await assert.rejects(sdk.cancel({ id, approved: true }, { signal: controller.signal }), { code: 'ABORTED' })
  assert.equal(calls, 1)
  let cancelled = false
  const stream = new ReadableStream({ cancel() { cancelled = true } })
  const stalled = client(() => new Response(stream), { timeoutMs: 25 })
  await assert.rejects(stalled.status({ id }), { code: 'TIMEOUT' })
  assert.equal(cancelled, true)
  assert.equal(stream.locked, false)
})

test('M86 SDK aborts a delayed transport, discards late responses and hides injected errors', async () => {
  const logs = []
  let resolve, cancelled = false
  const pending = new Promise((done) => { resolve = done })
  const logger = (entry) => logs.push(entry)
  const sdk = client(() => pending, { logger, timeoutMs: 25 })
  await assert.rejects(sdk.submit(submit), { code: 'TIMEOUT' })
  resolve(new Response(new ReadableStream({ cancel() { cancelled = true } })))
  await Promise.resolve()
  assert.equal(cancelled, true)
  const broken = client(() => { throw new ConsorsError(token) }, { logger })
  await assert.rejects(broken.submit(submit), { code: 'NETWORK' })
  assert.deepEqual(logs, [
    { op: 'submit', code: 'TIMEOUT', status: 0 },
    { op: 'submit', code: 'NETWORK', status: 0 },
  ])
})
