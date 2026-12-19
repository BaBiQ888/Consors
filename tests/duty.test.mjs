import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'
import { config, createHandler, httpListener } from '../backend/dist/http/gateway.js'
import { openDuty, rates } from '../backend/dist/modules/workforce/application/duty.js'
import { execute } from '../backend/dist/generated/worker.js'

const settings = config({ CONSORS_MODEL: 'test-model' })
const company = 'company1',
  client = 'a'.repeat(48)
function ticket(id, engine = 'model') {
  return {
    id,
    kind: 'private',
    engine,
    name: engine === 'model' ? settings.model : '本地摘录',
    target: 'task' + id,
    role: '秘书',
    prompt: '整理主要信息',
    source: { id: 'doc', name: '记录.md', text: '今天团队完成了一份有原文行号的稿件。' },
    scope: { company, owner: 'secretary', source: 'doc', task: 'task' + id },
  }
}
function article(id) {
  return {
    ...ticket(id),
    kind: 'article',
    target: 'doc',
    title: '核对稿件',
    decision: { route: 'feature', reason: '便于上手', evidence: '' },
    designer: { company, owner: 'artist', task: 'cover', source: 'task' + id },
  }
}
const reply = (
  text = '# 稿件标题\n\n可追溯的正文。',
  usage = { prompt_tokens: 100, completion_tokens: 20 },
) => Response.json({ choices: [{ message: { content: text } }], usage })
const limit = (calls, usd = null, target = '') => ({ action: 'limit', calls, usd, target })
const submit = (ticket) => ({ action: 'submit', ticket })
const req = (db, overrides = {}) => db.request({ client, company, action: 'sync', ...overrides })
const job = (db, id) => req(db, { pending: [id] }).jobs.find((r) => r.id === id)
async function waitFor(fn) {
  for (let i = 0; i < 160; i++) {
    const v = await fn()
    if (v) return v
    await delay(8)
  }
  assert.fail('worker did not reach expected state')
}
async function disk(t) {
  const dir = await mkdtemp(join(tmpdir(), 'consors-test-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  return join(dir, 'run.sqlite')
}
function open(t, options = {}) {
  const db = openDuty({ path: ':memory:', settings, transport: () => reply(), ...options })
  t.after(() => db.close())
  return db
}

test('M5 real loopback server accepts a job once, survives a closed client and requires the original workspace', async (t) => {
  const cfg = config({}, true),
    path = await disk(t)
  const server = createServer()
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  cfg.origin = 'http://127.0.0.1:' + server.address().port
  let release
  const gate = new Promise((resolve) => {
    release = resolve
  })
  const db = open(t, {
    settings: cfg,
    path,
    worker: async (...args) => {
      await gate
      return execute(...args)
    },
  })
  server.on(
    'request',
    httpListener(createHandler(cfg, await readFile('Consors.html', 'utf8'), fetch, db), cfg),
  )
  const page = await (await fetch(cfg.origin)).text()
  assert.match(page, /<meta name="consors-duty"/)
  assert.ok(!page.includes('<meta name="consors-gateway"'))
  const token = page.match(/<meta name="consors-duty" data-token="([^"]+)"/)[1]
  const post = (body, headers = {}, url = '/api/duty') =>
    fetch(cfg.origin + url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        origin: cfg.origin,
        'X-Consors': token,
        connection: 'close',
        ...headers,
      },
      body: JSON.stringify({ company, client, ...body }),
    })
  const task = ticket('one', 'extract')
  assert.equal((await post(submit(task), { origin: 'https://untrusted.invalid' })).status, 403)
  assert.equal((await post(submit(task), { 'X-Consors': 'bad' })).status, 403)
  assert.equal((await post(submit(task), {}, '/api/generate')).status, 404)
  assert.equal((await post(submit(task), {}, '/.consors/duty.sqlite')).status, 404)
  assert.equal((await post({ ...submit(task), company: 'other' })).status, 400)
  assert.equal((await (await post(submit(task))).json()).jobs[0].status, 'queued')
  assert.equal((await (await post(submit(task))).json()).jobs.length, 1)
  await waitFor(() => job(db, 'one').status === 'running')
  server.closeAllConnections()
  release()
  await waitFor(() => job(db, 'one').status === 'done')
  db.close()
  const fresh = open(t, { settings: cfg, path })
  assert.equal(req(fresh, { client: 'b'.repeat(48) }).jobs.length, 0)
  assert.equal(req(fresh, { company: 'other' }).jobs.length, 0)
  const delivered = job(fresh, 'one')
  assert.match(delivered.result.output.body, /〔第 1 行〕/)
  assert.equal(req(fresh, submit(task)).jobs.length, 1)
  assert.ok(!JSON.stringify(req(fresh)).includes('有原文行号的稿件'))
  req(fresh, { ack: ['one'] })
  assert.equal(job(fresh, 'one').result, undefined)
  assert.equal(job(fresh, 'one').status, 'done')
})
test('M5 company and project reservations guard queued requests, give back the difference and never auto-resume', async (t) => {
  const sent = []
  const db = open(t, {
    prices: [10, 20],
    transport: async (_url, init) => {
      sent.push(init.body)
      return reply()
    },
  })
  req(db, submit(ticket('a')))
  assert.equal(job(db, 'a').status, 'budget')
  req(db, limit(2, 100))
  req(db, { action: 'resume', id: 'a' })
  assert.match(job(db, 'a').message, /预算/)
  req(db, limit(2, 100000))
  assert.equal(job(db, 'a').status, 'budget')
  req(db, { action: 'resume', id: 'a' })
  assert.equal(req(db).totals.held, 1)
  req(db, submit(ticket('b')))
  assert.equal(job(db, 'b').status, 'budget')
  req(db, submit(ticket('a')))
  await waitFor(() => job(db, 'a').status === 'done')
  assert.equal(job(db, 'a').estimate, 1400)
  assert.equal(req(db).totals.amount, 1400)
  req(db, limit(0, null, 'taskb'))
  req(db, { action: 'resume', id: 'b' })
  assert.match(job(db, 'b').message, /项目/)
  req(db, limit(1, null, 'taskb'))
  req(db, { action: 'resume', id: 'b' })
  req(db, { action: 'resume', id: 'b' })
  req(db, submit(ticket('c')))
  assert.equal(job(db, 'c').status, 'budget')
  req(db, submit(ticket('local', 'extract')))
  await waitFor(() => job(db, 'local').status === 'done')
  assert.equal(sent.length, 2)
  assert.deepEqual(req(db).totals, { used: 2, held: 0, amount: 2800, unknown: 0 })
  req(db, { action: 'bill', id: 'b', usd: 900 })
  assert.equal(req(db).totals.amount, 2300)
})
test('M5 unknown price blocks monetary budgets and unreported usage retains reservation until reconciled', async (t) => {
  assert.equal(rates({}), null)
  assert.throws(() => rates({ CONSORS_INPUT_PER_MILLION: '1' }))
  const db = open(t)
  req(db, limit(3, 1000000))
  req(db, submit(ticket('p')))
  assert.match(job(db, 'p').message, /单价/)
  req(db, limit(3))
  req(db, { action: 'resume', id: 'p' })
  await waitFor(() => job(db, 'p').status === 'done')
  assert.equal(req(db).totals.unknown, 1)
  const priced = open(t, { prices: [1, 3], transport: () => reply('# 未知用量', {}) })
  req(priced, limit(2))
  req(priced, submit(ticket('z')))
  await waitFor(() => job(priced, 'z').status === 'done')
  assert.equal(req(priced).totals.amount, job(priced, 'z').reserveUSD)
  req(priced, { action: 'bill', id: 'z', usd: 0 })
  assert.equal(req(priced).totals.amount, 0)
})
test('M5 restart after provider dispatch marks the charge uncertain without retrying, queued local work resumes', async (t) => {
  const path = await disk(t)
  let calls = 0
  const transport = async () => {
    calls++
    return new Promise(() => {})
  }
  const db = open(t, { path, transport })
  req(db, limit(1))
  req(db, submit(ticket('a')))
  req(db, submit(ticket('local', 'extract')))
  await waitFor(() => calls === 1)
  assert.equal(job(db, 'a').status, 'calling')
  db.close()
  const fresh = open(t, { path, transport })
  assert.equal(job(fresh, 'a').status, 'uncertain')
  req(fresh, { action: 'resume', id: 'a' })
  req(fresh, submit(ticket('a')))
  req(fresh, submit(ticket('b')))
  await waitFor(() => job(fresh, 'local').status === 'done')
  assert.equal(job(fresh, 'b').status, 'budget')
  assert.equal(calls, 1)
})
test('M5 crash after checkpoint recovers only cover, invalid cover preserves paid article and usage', async (t) => {
  const path = await disk(t)
  let calls = 0
  const transport = async () => {
    calls++
    return reply()
  }
  const db = open(t, {
    path,
    transport,
    worker: async (j, signal, opts) => {
      await execute(j, signal, opts)
      return new Promise(() => {})
    },
  })
  req(db, limit(1))
  req(db, submit(article('a')))
  await waitFor(() => job(db, 'a').status === 'designing')
  db.close()
  const fresh = open(t, { path, transport })
  await waitFor(() => job(fresh, 'a').status === 'done')
  assert.equal(job(fresh, 'a').result.output.body, '稿件标题')
  assert.equal(calls, 1)
  const failed = open(t, {
    transport,
    worker: async (j, signal, opts) => {
      const modified = structuredClone(j)
      modified.designer.source = 'invalid'
      return execute(modified, signal, opts)
    },
  })
  req(failed, limit(1))
  req(failed, submit(article('x')))
  await waitFor(() => job(failed, 'x').status === 'failed')
  assert.match(job(failed, 'x').written.body, /可追溯/)
  assert.deepEqual(job(failed, 'x').usage, { input: 100, output: 20 })
})
test('M5 stale consent cannot be replayed after changing endpoints, and cancellation wins a late delivery', async (t) => {
  const path = await disk(t)
  const db = open(t, { path })
  req(db, limit(1))
  req(db, submit(ticket('a')))
  db.close()
  let finish
  const fresh = open(t, {
    path,
    settings: { ...settings, endpoint: 'http://127.0.0.1:11435/v1' },
    transport: () =>
      new Promise((resolve) => {
        finish = resolve
      }),
  })
  assert.equal(job(fresh, 'a').status, 'failed')
  assert.equal(req(fresh).totals.held, 0)
  req(fresh, { action: 'stop', id: 'b' })
  req(fresh, submit(ticket('b')))
  assert.equal(job(fresh, 'b').status, 'cancelled')
  req(fresh, submit(ticket('c')))
  await waitFor(() => finish)
  req(fresh, { action: 'stop', id: 'c' })
  finish(reply())
  await delay(15)
  assert.equal(job(fresh, 'c').status, 'cancelled')
  assert.equal(job(fresh, 'c').result, undefined)
  assert.equal(req(fresh).totals.used, 1)
})

test('M6 a fabricated model line fails once and keeps the cost, local audit needs no reserved call', async (t) => {
  let calls = 0
  const db = open(t, {
    prices: [1, 3],
    transport: async () => {
      calls++
      return Response.json({
        choices: [
          {
            finish_reason: 'tool_calls',
            message: {
              tool_calls: [
                { type: 'function', function: { name: 'cite_lines', arguments: '{"lines":["4:7"]}' } },
              ],
            },
          },
        ],
        usage: { prompt_tokens: 72, completion_tokens: 10 },
      })
    },
  })
  const audit = (id, engine) => {
    const j = ticket(id, engine)
    return {
      ...j,
      kind: 'audit',
      prompt: '谁负责封面？',
      source: { ...j.source, text: JSON.stringify([{ name: '会议.md', text: '阿禾负责封面。' }]) },
    }
  }
  req(db, limit(1))
  const invalid = audit('invalid')
  invalid.source.text = 'malformed'
  assert.throws(() => req(db, submit(invalid)), /核查资料/)
  req(db, submit(audit('bad')))
  const bad = await waitFor(() => job(db, 'bad')?.status === 'failed' && job(db, 'bad'))
  assert.match(bad.message, /行号无效/)
  assert.equal(bad.estimate, 102)
  assert.equal(bad.result, undefined)
  req(db, submit(audit('bad')))
  req(db, submit(audit('local', 'extract')))
  const local = await waitFor(() => job(db, 'local')?.status === 'done' && job(db, 'local'))
  assert.equal(local.result.output.citations[0].text, '阿禾负责封面。')
  assert.equal(req(db).totals.used, 1)
  assert.equal(calls, 1)
})
