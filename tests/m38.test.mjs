import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { load } from './load.mjs'
import { handleEmbeddings } from '../backend/dist/modules/tools/embeddings.js'

import { run, wait, html } from './browser-fixture.mjs'
import { config as settings, createHandler, gatewayPage } from '../backend/dist/http/gateway.js'
import { openDuty } from '../backend/dist/modules/workforce/application/duty.js'

const [m, kb, h, agent] = await Promise.all(
  ['shared/domain/office/model.ts', 'shared/domain/knowledge/library.ts', 'frontend/modules/knowledge/application/retrieval.ts', 'shared/domain/employees/agent.ts'].map((f) => load(f)),
)
const setup = () => m.makeCompany('混合检索演练', true)
const company = { kind: 'company' }
const add = (c, text, audience = company, name = '虚构.md') =>
  kb.remember(c, { name, text, audience, origin: '手写笔记' })
const config = { CONSORS_EMBEDDING_MODEL: 'demo-vector', CONSORS_EMBEDDING_KEY: 'test-only-key' }
const api = (data, transport, env = config) => handleEmbeddings(data, undefined, transport, env)

test('M38 demo finds an offline concept without any keyword hits or changing the knowledge base', () => {
  const source = setup()
  const c = h.demoCorpus(source)
  const s = c.staff[0].id
  assert.equal(source.m15?.docs.length ?? 0, 0)
  assert.deepEqual(kb.retrieve(c, s, h.demoQuestion).hits, [])
  const r = h.hybrid(c, s, h.demoQuestion)
  assert.equal(r.docs, 2)
  assert.equal(r.chunks, 5)
  assert.equal(r.lexical, 0)
  assert.equal(r.semantic, 1)
  assert.equal(r.hits.length, 1)
  const hit = r.hits[0]
  assert.deepEqual(hit.concepts, ['退款'])
  assert.ok(hit.semantic > 0 && hit.semantic < 1)
  assert.match(kb.cite(hit), /售后政策（虚构）.md · 第 2 行/)
  assert.equal(h.hybrid(c, s, 'refund').hits[0].text, hit.text)
  assert.deepEqual(h.hybrid(c, s, '请问什么时候？').hits, [])
  assert.deepEqual(h.hybrid(c, s, '天文学论文').hits, [])
  assert.throws(() => h.hybrid(c, s, ' '), /输入/)
})

test('M38 combines literal and semantic signals, deduplicates overlaps and preserves offsets', () => {
  const c = setup(),
    s = c.staff[0].id
  add(c, '费用由部门审批。\r\n审批流程\r\n批准流程\r\n审批流程')
  const hits = h.hybrid(c, s, '审批流程').hits
  assert.equal(hits.length, 3)
  assert.equal(hits[0].line, 2)
  assert.ok(hits[0].bm25 > 0)
  assert.ok(hits[0].score > hits[1].score)
  assert.ok(Math.abs(hits[0].semantic - 1) < 1e-10)
  const line = '山'.repeat(325) + '内部联络人' + '🌲'.repeat(65)
  add(c, '\n\n' + line)
  const result = h.hybrid(c, s, '联系人')
  assert.equal(result.semantic, 2)
  assert.equal(result.hits.length, 1)
  const [hit] = result.hits
  assert.equal(hit.line, 3)
  assert.ok(hit.text.isWellFormed())
  assert.equal(hit.text, line.slice(hit.column - 1, hit.column - 1 + hit.text.length))
  assert.match(h.handoff(c, result, [0]).text, /虚构.md · 第 3 行/)
  hit.text = '篡改资料'
  assert.throws(() => h.handoff(c, result, [0]), /重新检索/)
})

test('M38 scopes all statistics to authorized sources, blocks cross-scope handoff and respects staff tools', () => {
  const c = setup(),
    [a, b] = c.staff
  add(c, '发货通知')
  add(c, '配送规则', { kind: 'employee', id: a.id })
  add(c, '物流费用', { kind: 'department', dept: a.dept })
  add(c, '物流合同', { kind: 'employee', id: b.id })
  Object.defineProperty(c.m15.docs[0], 'text', {
    get: () => {
      throw Error('unauthorized')
    },
  })
  const r = h.hybrid(c, a.id, '快递')
  assert.equal(r.chunks, 3)
  assert.equal(r.hits.length, 3)
  const privateIndex = r.hits.findIndex((v) => !v.companyOnly)
  assert.throws(() => h.handoff(c, r, [privateIndex]), /全公司/)
  assert.deepEqual(h.prepareBatch(c, a.id, '快递').input, ['快递', '发货通知'])
  a.agent = { ...agent.defaults(), model: null }
  assert.ok(!h.current(c, r))
  assert.throws(() => h.prepareBatch(c, a.id, '快递'), /本地处理/)
  assert.ok(h.hybrid(c, a.id, '快递').hits.length)
  a.agent = { ...agent.defaults(), tools: [] }
  assert.throws(() => h.hybrid(c, a.id, '快递'), /原文核查/)
  c.staff.shift()
  assert.throws(() => h.hybrid(c, a.id, '快递'), /选择本公司员工/)
})

test('M38 rebuilds after edits, grants, revocation and removal, and rejects old evidence and late scores', () => {
  const c = setup(),
    [a, b] = c.staff
  const old = add(c, '退订申请须本人提交。')
  const before = h.hybrid(c, a.id, '取消')
  const preview = h.prepareBatch(c, a.id, '取消')
  const revision = structuredClone(c.m15.docs[0])
  assert.ok(!h.current(m.restore(m.backup(c), [c]), before))
  assert.throws(() => kb.updateText(c, revision, ' '), /正文/)
  assert.ok(h.current(c, before))
  const id = kb.updateText(c, revision, '书面协议由法务保管。')
  assert.notEqual(id, old)
  assert.ok(c.m15.docs[1].disabled)
  assert.throws(() => kb.updateText(c, revision, '不能覆盖'), /重新核对/)
  assert.throws(() => h.handoff(c, before, [0]), /重新检索/)
  assert.throws(() => h.hybrid(c, a.id, '取消', preview, [1]), /重新检索/)
  assert.deepEqual(h.hybrid(c, a.id, '取消').hits, [])
  const current = h.hybrid(c, a.id, '合同')
  assert.equal(current.hits[0].doc, id)
  kb.reviseAccess(c, id, { kind: 'employee', id: b.id })
  assert.equal(h.current(c, current), false)
  assert.equal(h.hybrid(c, a.id, '合同').chunks, 0)
  assert.equal(h.hybrid(c, b.id, '合同').hits[0].doc, id)
  kb.reviseAccess(c, id, company)
  assert.equal(h.hybrid(c, a.id, '合同').chunks, 1)
  kb.reviseAccess(c, id, 'disable')
  kb.reviseAccess(c, id, 'forget')
  assert.deepEqual(h.hybrid(c, b.id, '合同').hits, [])
})

test('M38 masks the actual model request, caps candidates, rechecks inputs and rejects malformed scores', () => {
  const c = setup(),
    a = c.staff[0].id
  add(
    c,
    Array.from({ length: 50 }, (_, i) => '计划 ' + i).join('\n') +
      '\n退款 13800000000 test@example.org token=abcdef https://example.org/a',
    company,
    '不应泄露文件名.md',
  )
  const q = '退费 sk-testkey'
  const batch = h.prepareBatch(c, a, q)
  assert.equal(batch.total, 51)
  assert.equal(batch.candidates.length, 24)
  assert.equal(batch.input[0], '退费 [凭据]')
  assert.equal(batch.input[1], '退款 [号码] [邮箱] [凭据] [网址]')
  assert.doesNotMatch(batch.input.join(' '), /不应泄露|test|138|abcdef/)
  const scores = Array(24).fill(0)
  for (const invalid of [[1], scores.map(() => NaN), scores.map(() => 1.1)]) {
    assert.throws(() => h.hybrid(c, a, q, batch, invalid), /不一致/)
  }
  batch.input[0] = '替换本次问题'
  assert.throws(() => h.hybrid(c, a, q, batch, scores), /过期/)
})

test('M38 makes one real loopback request only after approval, validates response indices and uses model-only cosine hits', async (t) => {
  const c = setup(),
    s = c.staff[0].id
  add(c, '树木\n地中海\n月球')
  const q = '深蓝色水域'
  const batch = h.prepareBatch(c, s, q)
  assert.deepEqual(h.hybrid(c, s, q).hits, [])
  const requests = []
  const server = createServer(async (req, res) => {
    let raw = ''
    for await (const part of req) raw += part
    requests.push({
      url: req.url,
      method: req.method,
      key: req.headers.authorization,
      body: JSON.parse(raw),
    })
    res.setHeader('Content-Type', 'application/json')
    const data = [
      [3, 4],
      [4, -3],
      [6, 8],
      [-3, -4],
    ]
      .map((embedding, index) => ({ embedding, index }))
      .reverse()
    res.end(JSON.stringify({ data, usage: { total_tokens: 12 } }))
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const env = {
    ...config,
    CONSORS_EMBEDDING_BASE_URL: 'http://127.0.0.1:' + server.address().port + '/v1/',
  }
  const send = (data) => api(data, fetch, env)
  const { input } = batch
  const preview = await send({ action: 'preview', input })
  assert.equal(requests.length, 0)
  assert.doesNotMatch(JSON.stringify(preview), /test-only-key|水域/)
  const command = { action: 'embed', input, confirmed: true, nonce: preview.nonce }
  await assert.rejects(send({ ...command, confirmed: false }), /核对/)
  assert.equal(requests.length, 0)
  const reply = await send(command)
  assert.deepEqual(reply, { scores: [0, 1, -1], dimensions: 2, tokens: 12 })
  assert.deepEqual(requests, [
    {
      url: '/v1/embeddings',
      method: 'POST',
      key: 'Bearer test-only-key',
      body: { model: 'demo-vector', input, encoding_format: 'float' },
    },
  ])
  const result = h.hybrid(c, s, q, batch, reply.scores)
  assert.equal(result.hits.length, 1)
  assert.equal(result.hits[0].text, '地中海')
  await assert.rejects(send(command), /重新预览/)
  assert.equal(requests.length, 1)
})

test('M38 gateway is opt-in, loopback-only, strict about data limits, single use and config binding', async () => {
  let calls = 0
  const blocked = async () => {
    calls++
    throw Error('unexpected request')
  }
  const input = ['问题', '资料']
  const start = { action: 'preview', input }
  assert.deepEqual(await api({ action: 'status' }, blocked, {}), { configured: false })
  await assert.rejects(api(start, blocked, {}), /未配置/)
  for (const base of [
    'https://example.org/v1',
    'http://127.0.0.1:9999@other/v1',
    'http://127.0.0.1:1000/v1',
    'http://localhost:5000/v1',
  ]) {
    await assert.rejects(
      api(start, blocked, { ...config, CONSORS_EMBEDDING_BASE_URL: base }),
      /核对/,
    )
  }
  for (const bad of [
    [input[0]],
    ['x'.repeat(241), 'a'],
    ['a', 'x'.repeat(361)],
    ['a', 'email@example.org'],
    ['a', '13800000000'],
    ['a', 'sk-fake'],
    Array(26).fill('a'),
  ]) {
    await assert.rejects(api({ action: 'preview', input: bad }, blocked), /脱敏/)
  }
  await assert.rejects(api({ ...start, url: 'https://example.com' }, blocked), /核对/)
  const { nonce } = await api(start, blocked)
  const run = { action: 'embed', input, confirmed: true, nonce }
  await assert.rejects(api({ ...run, input: ['问题', '已修改'] }, blocked), /重新预览/)
  await assert.rejects(api(run, blocked), /重新预览/)
  const fresh = await api(start, blocked)
  await assert.rejects(
    api({ ...run, nonce: fresh.nonce }, blocked, { ...config, CONSORS_EMBEDDING_MODEL: 'other' }),
    /重新预览/,
  )
  await assert.rejects(handleEmbeddings(start, AbortSignal.abort(), blocked, config), /停止/)
  assert.equal(calls, 0)
})

test('M38 gateway rejects malformed, redirected and failed replies without returning diagnostics or retrying', async () => {
  const input = ['问题', '资料']
  const a = { index: 0, embedding: [1, 2] }
  const bad = [
    [a],
    [a, a],
    [a, { index: 1, embedding: [0, 0] }],
    [a, { index: 1, embedding: [1] }],
    [a, { index: 1, embedding: ['a', 2] }],
  ]
  const responses = [
    ...bad.map((data) => Response.json({ data })),
    Response.redirect('https://example.org'),
    new Response('private diagnostics', { status: 502 }),
    null,
  ]
  for (const response of responses) {
    let calls = 0
    const { nonce } = await api({ action: 'preview', input })
    await assert.rejects(
      api({ action: 'embed', confirmed: true, input, nonce }, async (_, options) => {
        calls++
        assert.equal(options.redirect, 'error')
        if (!response) throw Error('private diagnostics')
        return response
      }),
      (error) => error.message.includes('未自动重试') && !error.message.includes('private'),
    )
    assert.equal(calls, 1)
  }
})

async function enter(ui, id) {
  await ui.click('经营工作台', 'nav button')
  const link = ui.d.querySelector('[data-module="' + id + '"]')
  assert.ok(link)
  link.click()
  await wait()
}
async function type(ui, selector, text) {
  const el = ui.d.querySelector(selector)
  assert.ok(el)
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, text)
  el.dispatchEvent(new ui.w.Event('input', { bubbles: true }))
  await wait()
}
const control = '.ws-body button'

test('M38 packaged offline UI edits M15, inspects exact source and hands only the selected line to M39', async (t) => {
  const c = setup()
  add(c, '旧版条款暂不适用。')
  const ui = await run(t, { active: c.id, companies: [c] })
  await enter(ui, 15)
  const click = (text) => ui.click(text, control)
  await click('知识台账 · 1')
  ui.d.querySelector('.m15-record summary').click()
  await wait()
  await wait()
  await click('修订正文')
  await type(ui, '[aria-label="修订知识正文"]', '其他说明。\n退款须在十日内办理。')
  await click('确认修订并停用旧版')
  assert.equal(ui.company().m15.docs.length, 2)
  assert.ok(ui.company().m15.docs[1].disabled)
  await click('检索问答')
  await click('混合检索')
  await type(ui, '[aria-label="混合检索问题"]', '退钱')
  await click('检索依据')
  assert.match(ui.d.querySelector('.m38-hit b').textContent, /第 2 行/)
  assert.ok(ui.btn('预览向量输入', control).disabled)
  await ui.click('回看原文', '.m38-hit summary')
  assert.match(ui.d.querySelector('.m38-hit details[open]').textContent, /其他说明/)
  ui.d.querySelector('[aria-label="选取摘录 1"]').click()
  await wait()
  assert.ok(ui.btn('交给代码沙箱', control).disabled)
  ui.d.querySelector('[aria-label="转交依据"] input').click()
  await wait()
  await click('交给代码沙箱')
  const text = ui.d.querySelector('[data-panel="39"] [aria-label="文件内容 1"]').value
  assert.match(text, /虚构.md · 第 2 行\n退款须在十日内办理。/)
  assert.doesNotMatch(text, /其他说明|旧版/)
})

test('M38 packaged service UI sends one approved batch and the local gateway refuses cloud and missing page tokens', async (t) => {
  const cfg = settings({}, true)
  const db = openDuty({ path: ':memory:', settings: cfg })
  t.after(() => db.close())
  const env = { ...config, CONSORS_EMBEDDING_BASE_URL: 'http://127.0.0.1:11434/v1' }
  for (const [key, value] of Object.entries(env)) {
    const before = process.env[key]
    process.env[key] = value
    t.after(() => (before === undefined ? delete process.env[key] : (process.env[key] = before)))
  }
  const calls = []
  const model = async (url, opts) => {
    const { input } = JSON.parse(opts.body)
    calls.push({ url, input })
    const data = input.map((_, index) => ({ index, embedding: index <= 1 ? [1, 0] : [0, 1] }))
    return Response.json({ data, usage: { total_tokens: 42 } })
  }
  const handle = createHandler(cfg, html, model, db)
  const wrap = (path, opts) =>
    new Request(cfg.origin + path, {
      ...opts,
      headers: { ...opts.headers, origin: cfg.origin, host: new URL(cfg.origin).host },
    })
  const req = () =>
    wrap('/api/embeddings', {
      method: 'POST',
      body: '{}',
      headers: { 'Content-Type': 'application/json' },
    })
  assert.equal((await handle(req())).status, 403)
  assert.equal(
    (await createHandler({ ...cfg, cloudOnly: true }, html, model, db)(req())).status,
    404,
  )
  const bridge = {
    html: gatewayPage(html, cfg, true),
    client: '8'.repeat(48),
    fetch: (path, opts) => handle(wrap(path, opts)),
  }
  const initial = m.firstSave()
  initial.companies[0] = h.demoCorpus(initial.companies[0])
  const ui = await run(t, initial, bridge)
  ui.w.Date.now = Date.now
  await enter(ui, 38)
  const click = (text) => ui.click(text, control)
  const openPreview = async () => {
    await click('预览向量输入')
    // The gateway must issue a fresh nonce before React can render the batch.
    for (let i = 0; i < 100 && !ui.d.querySelector('.m38-preview'); i++) await wait()
    assert.equal(ui.all('.m38-preview li').length, 6)
    assert.ok(ui.btn('调用一次并重排', control).disabled)
  }
  await ui.fill('[aria-label="混合检索问题"]', h.demoQuestion)
  await click('检索依据')
  assert.match(ui.d.querySelector('.m38-hit').textContent, /概念 · 退款/)
  await openPreview()
  await click('取消预览')
  assert.equal(ui.all('.m38-preview').length, 0)
  assert.equal(calls.length, 0)
  await openPreview()
  ui.d.querySelector('.m38-preview + label input').click()
  await wait()
  await click('调用一次并重排')
  for (let i = 0; i < 80 && !ui.d.querySelector('.m38 [role="status"]'); i++) await wait()
  assert.equal(calls.length, 1)
  assert.equal(calls[0].url, 'http://127.0.0.1:11434/v1/embeddings')
  assert.equal(calls[0].input[0], h.demoQuestion)
  assert.match(ui.d.querySelector('.m38').textContent, /42 Token/)
  assert.match(ui.d.querySelector('.m38-hit').textContent, /模型余弦 1.000/)
  assert.equal(ui.all('.m38-preview').length, 0)
})
