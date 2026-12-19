import { test } from 'node:test'
import assert from 'node:assert/strict'
import { config, createHandler, httpListener } from '../backend/dist/http/gateway.js'
import { Readable, Writable } from 'node:stream'
import { readFile } from 'node:fs/promises'
const env = {
  CONSORS_MODEL: 'fixture-llm',
  CONSORS_API_KEY: 'test-only-secret',
  CONSORS_BASE_URL: 'http://127.0.0.1:11434/v1',
}
const settings = config(env)
const data = { source: '用户同意采访。', role: '内容编辑', prompt: '准备初稿' }
const headers = {
  host: new URL(settings.origin).host,
  origin: settings.origin,
  'content-type': 'application/json',
  'x-consors': settings.token,
}
const request = (input = data, overrides = {}) =>
  new Request(settings.origin + '/api/generate', {
    method: 'POST',
    headers: { ...headers, ...overrides },
    body: JSON.stringify(input),
  })
const success = () =>
  Response.json({
    choices: [{ message: { content: '已经整理完成。' }, finish_reason: 'stop' }],
    usage: { prompt_tokens: 99, completion_tokens: 25 },
  })
test('model transport accepts a fixed endpoint, not credentials in URLs or public plain HTTP', () => {
  assert.throws(() => config({}))
  for (const url of [
    'http://example.org/v1',
    'https://example.org/?key=abc',
    'https://user:pwd@example.org',
    'file:///etc/test',
  ]) {
    assert.throws(() => config({ ...env, CONSORS_BASE_URL: url }))
  }
  assert.equal(
    config({ ...env, CONSORS_BASE_URL: 'https://example.org/v1/' }).endpoint,
    'https://example.org/v1/chat/completions',
  )
})
test('the offline HTML has no network access and the served page does not expose the provider key', async () => {
  const html = await readFile('Consors.html', 'utf8')
  assert.ok(html.includes("connect-src 'none'"))
  assert.ok(!html.includes('data-token="' + settings.token + '"'))
  const handle = createHandler(settings, html)
  const page = await handle(new Request(settings.origin, { headers: { host: headers.host } }))
  const doc = await page.text()
  assert.ok(doc.includes("connect-src 'self'"))
  assert.ok(doc.includes('data-token="' + settings.token + '"'))
  assert.ok(!doc.includes(env.CONSORS_API_KEY))
  assert.equal(page.headers.get('cache-control'), 'no-store')
})
test('a bad origin, host or session, an extra file path, or an unapproved target cannot generate', async () => {
  let calls = 0
  const handle = createHandler(settings, '', async () => {
    calls++
    return success()
  })
  for (const override of [
    { host: 'example.org' },
    { origin: 'https://example.org' },
    { 'x-consors': 'bad' },
    { 'content-type': 'text/plain' },
  ]) {
    assert.equal((await handle(request(data, override))).status, 403)
  }
  for (const change of [
    { source: '' },
    { source: 'x'.repeat(30001) },
    { path: 'a.md' },
    { endpoint: 'https://example.org' },
  ]) {
    assert.equal((await handle(request({ ...data, ...change }))).status, 400)
  }
  assert.equal(calls, 0)
})
test('the Node request listener passes exactly one authorized POST, fixed model and token counts', async () => {
  let calls = 0
  const handle = createHandler(settings, '', async (url, init) => {
    calls++
    assert.equal(url, settings.endpoint)
    assert.equal(init.headers.Authorization, 'Bearer ' + env.CONSORS_API_KEY)
    const req = JSON.parse(init.body)
    assert.equal(req.model, env.CONSORS_MODEL)
    assert.equal(req.messages.length, 2)
    assert.deepEqual(JSON.parse(req.messages[1].content), {
      source: data.source,
      task: data.prompt,
      role: data.role,
    })
    return success()
  })
  const req = Object.assign(Readable.from([Buffer.from(JSON.stringify(data))]), {
    headers,
    url: '/api/generate',
    method: 'POST',
  })
  const chunks = []
  const res = new Writable({
    write(chunk, encoding, done) {
      chunks.push(chunk)
      done()
    },
  })
  res.writeHead = (status) => {
    res.status = status
  }
  await httpListener(handle, settings)(req, res)
  const response = JSON.parse(Buffer.concat(chunks).toString('utf8'))
  assert.equal(calls, 1)
  assert.equal(res.status, 200)
  assert.deepEqual(response, { body: '已经整理完成。', usage: { input: 99, output: 25 } })
})
test('upstream errors and incomplete responses never appear as completed work or expose response bodies', async () => {
  for (const response of [
    new Response('secret-provider-message', { status: 401 }),
    Response.json({ choices: [{ message: { content: '半句话' }, finish_reason: 'length' }] }),
    Response.json({ choices: [] }),
  ]) {
    const handle = createHandler(settings, '', async () => response)
    const r = await handle(request())
    assert.equal(r.status, 502)
    assert.doesNotMatch(await r.text(), /secret-provider-message|半句话/)
  }
  const handle = createHandler(settings, '', async () =>
    Response.json({ choices: [{ message: { content: '未计费' } }] }),
  )
  const result = await (await handle(request())).json()
  assert.deepEqual(result.usage, { input: null, output: null })
})
test('a single gateway does not launch duplicate concurrent paid calls', async () => {
  let finish
  const handle = createHandler(
    settings,
    '',
    () =>
      new Promise((r) => {
        finish = r
      }),
  )
  const first = handle(request())
  await new Promise((r) => setTimeout(r, 5))
  assert.equal((await handle(request())).status, 409)
  finish(success())
  assert.equal((await first).status, 200)
})
