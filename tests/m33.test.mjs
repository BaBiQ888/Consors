import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { setTimeout as delay } from 'node:timers/promises'
import { build } from 'esbuild'
import { JSDOM, VirtualConsole } from 'jsdom'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { config, gatewayPage, createHandler } from '../backend/dist/http/gateway.js'
import { openDuty } from '../backend/dist/modules/workforce/application/duty.js'
import { publicRoutes } from '../backend/dist/providers/model-routes.js'
import { load } from './load.mjs'

const [ui, domain, tools, teams, sample, m30] = await Promise.all(
  ['shared/domain/employees/models.ts', 'shared/domain/office/model.ts', 'shared/domain/employees/agent.ts', 'shared/domain/platform/backgroundTeams.ts', 'shared/domain/platform/work.ts', 'shared/domain/quality/modelCheck.ts'].map((name) => load(name)),
)
const client = 'c'.repeat(48)
const route = {
  alias: 'economy',
  baseURL: 'http://127.0.0.1:11435/private-path/v1',
  model: 'lite-2026',
  keyEnv: 'CONSORS_PROVIDER_DEMO_KEY',
  prices: [1, 2],
}
const env = {
  CONSORS_MODEL: 'lead',
  CONSORS_API_KEY: 'fake-primary-key',
  CONSORS_PROVIDER_DEMO_KEY: 'fake-secondary-key',
  CONSORS_INPUT_PER_MILLION: '4',
  CONSORS_OUTPUT_PER_MILLION: '8',
  CONSORS_MODELS: 'old-writer,unpriced',
  CONSORS_MODEL_PRICES: '{"old-writer":[3,4]}',
  CONSORS_MODEL_ROUTES: JSON.stringify([route]),
}
const redacted = /fake-primary-key|fake-secondary-key|private-path|PROVIDER_DEMO|provider-internal/
const ticket = (owner, alias = 'economy', company = 'office') =>
  m30.checkTicket({
    step: 'draft',
    company,
    owner,
    model: alias,
    profile: { ...tools.defaults(), model: alias },
    authorized: true,
  })
const req = (db, command = {}, company = 'office') =>
  db.request({ action: 'sync', client, company, ...command })
const limit = (calls, usd = 500000, target = '') => ({ action: 'limit', calls, usd, target })
const submit = (ticket) => ({ action: 'submit', ticket })
async function until(fn) {
  for (let i = 0; i < 350; i++) {
    const result = fn()
    if (result) return result
    await delay(15)
  }
  assert.fail('M33 timed out')
}

async function provider(t) {
  const state = { sends: [], code: 200, replies: [] }
  const srv = createServer(async (request, response) => {
    let body = ''
    for await (const part of request) body += part
    state.sends.push({
      path: request.url,
      key: request.headers.authorization,
      data: JSON.parse(body),
    })
    response.writeHead(state.code, { 'content-type': 'application/json' })
    response.end(
      state.code === 200
        ? JSON.stringify({
            choices: [
              {
                finish_reason: 'stop',
                message: {
                  content: state.replies.length
                    ? JSON.stringify(state.replies.shift())
                    : '本周五开放日将在白塔展厅举办。',
                },
              },
            ],
            usage: { prompt_tokens: 30, completion_tokens: 10 },
          })
        : 'provider-internal',
    )
  })
  srv.listen(0, '127.0.0.1')
  await once(srv, 'listening')
  t.after(() => {
    srv.close()
    srv.closeAllConnections()
  })
  return Object.assign(state, { origin: 'http://127.0.0.1:' + srv.address().port })
}

async function setup(t) {
  const a = await provider(t)
  const b = await provider(t)
  const variables = {
    ...env,
    CONSORS_BASE_URL: a.origin + '/v1',
    CONSORS_MODEL_ROUTES: JSON.stringify([{ ...route, baseURL: b.origin + '/private-path/v1' }]),
  }
  const settings = config(variables)
  const db = openDuty({ path: ':memory:', settings })
  t.after(() => db.close())
  return { a, b, variables, settings, db }
}

test('M33 · config denies unsafe origins, alias collisions, raw keys and invalid pricing', () => {
  const settings = config(env)
  assert.deepEqual(settings.models, ['lead', 'old-writer', 'unpriced', 'economy'])
  const rows = publicRoutes(settings)
  assert.deepEqual(
    rows.map((r) => r.prices),
    [[4, 8], [3, 4], null, [1, 2]],
  )
  assert.doesNotMatch(JSON.stringify(rows), redacted)
  const page = gatewayPage('<head></head>', settings, true)
  assert.doesNotMatch(page, redacted)
  assert.match(page, /lite-2026/)
  assert.match(page, /127.0.0.1:11435/)
  for (const invalid of [
    null,
    {},
    [null],
    [route, route],
    ...[
      { alias: 'lead' },
      { alias: 'unpriced' },
      { alias: ' duplicate ' },
      { model: '' },
      { key: 'raw-secret' },
      { keyEnv: 'CONSORS_API_KEY' },
      { keyEnv: 'CONSORS_PROVIDER_MISSING_KEY' },
      { baseURL: 'https://example.invalid?key=raw-secret' },
      { baseURL: 'http://example.invalid' },
      { baseURL: 'https://user:raw-secret@example.invalid' },
      { baseURL: 'file:///etc/foo' },
      { prices: [1] },
      { prices: [null, 2] },
      { prices: [-1, 0] },
    ].map((change) => [{ ...route, ...change }]),
  ]) {
    assert.throws(
      () => config({ ...env, CONSORS_MODEL_ROUTES: JSON.stringify(invalid) }),
      (err) => !err.message.includes('raw-secret'),
    )
  }
  assert.throws(() => config({ CONSORS_MODEL_ROUTES: env.CONSORS_MODEL_ROUTES }, true))
  assert.throws(() => config({ ...env, CONSORS_MODEL_ROUTES: 'invalid-json' }))
})

test('M33 · cost comparison skips unknown prices and protects local-only and stale profiles', () => {
  const routes = publicRoutes(config(env))
  assert.equal(ui.economical(routes, 1000, 500).alias, 'economy')
  assert.equal(ui.economical(routes, 1000, 500, 'economy').alias, 'old-writer')
  assert.equal(ui.quote(routes[3], 1000, 500), 2000)
  assert.equal(ui.quote(routes[2], 1000, 500), null)
  assert.equal(ui.quote(routes[0], -1, 500), null)
  assert.equal(ui.economical(routes, 0, 0), undefined)
  const c = domain.makeCompany('调度测试', true)
  const member = c.staff[0]
  member.agent = { model: '', tools: ['draft_markdown'], system: '需要原文' }
  const key = () => ui.approvalKey(c, member.id, 'economy', routes)
  const change = (k) => ui.switchModel(c, member.id, 'economy', routes, k)
  const old = key()
  member.agent.system = '核对授权'
  assert.throws(() => change(old), /核对/)
  assert.throws(() => change(''), /核对/)
  c.duty = { ledger: { teams: [{ members: [member.id] }], jobs: [] } }
  assert.throws(() => change(key()), /后台/)
  delete c.duty
  change(key())
  assert.deepEqual(member.agent, {
    model: 'economy',
    tools: ['draft_markdown'],
    system: '核对授权',
  })
  member.agent.model = null
  assert.throws(() => change(key()), /仅限本地/)
})

test('M33 · 全公司统一模型：固定能调用模型的员工，跳过仅本地与进行中的员工，旧核对失效', () => {
  const c = domain.makeCompany('统一模型', true)
  assert.ok(c.staff.length >= 4)
  const routes = [
    { alias: 'lead', model: 'lead', destination: 'https://a.invalid', prices: [4, 8] },
    { alias: 'economy', model: 'lite', destination: 'https://b.invalid', prices: [1, 2] },
  ]
  const [first, pinned, local, working] = c.staff
  local.agent = { ...tools.defaults(), model: null }
  pinned.agent = { ...tools.defaults(), model: 'economy' }
  c.duty = { pending: [], ack: [], ledger: { limits: { '': { calls: 10, usd: null } },
    totals: { used: 0, held: 0, amount: 0, unknown: 0 }, prices: null,
    jobs: [{ id: 'busy', owner: working.id, name: '进行中', engine: 'model', status: 'running', created: 1, updated: 1 }] } }
  const key = ui.unifyKey(c, 'economy', routes)
  assert.throws(() => ui.unifyModel(c, 'missing', routes, key), /可用模型/)
  assert.throws(() => ui.unifyModel(c, 'economy', routes, ui.unifyKey(c, 'lead', routes)), /变化/)
  const plan = ui.unifyModel(c, 'economy', routes, key)
  assert.deepEqual(plan.waiting, [working.name])
  assert.deepEqual(plan.local, [local.name])
  assert.equal(plan.changed.length, c.staff.length - 3)
  assert.equal(first.agent.model, 'economy')
  assert.equal(local.agent.model, null)
  assert.equal(tools.profileOf(working).model, '')
  assert.match(c.events[0].text, /全公司改用 economy/)
  assert.throws(() => ui.unifyModel(c, 'economy', routes, key), /变化/)
  assert.deepEqual(ui.unifyPlan(c, 'economy').changed, [])
})

test('M33 · two HTTP providers receive isolated secrets, exact models and scoped budgets, no automatic fallback', async (t) => {
  const { a, b, db } = await setup(t)
  const first = ticket('staff')
  const second = ticket('staff', 'lead')
  req(db, limit(3))
  req(db, limit(0, 100000, first.id))
  assert.equal(req(db, submit(first)).jobs[0].status, 'budget')
  assert.equal(b.sends.length, 0)
  for (const profile of [
    { ...first.profile, model: null },
    { ...first.profile, model: 'not-allowed' },
    { ...first.profile, model: 'lead' },
    { ...first.profile, tools: [] },
    { ...first.profile, endpoint: a.origin },
  ])
    assert.throws(() => req(db, submit({ ...first, profile })), { name: 'DutyError' })
  req(db, limit(1, 100000, first.id))
  req(db, { action: 'resume', id: first.id })
  await until(() => req(db).jobs[0]?.status === 'done')
  assert.equal(req(db, submit(first)).jobs[0].estimate, 50)
  assert.equal(b.sends.length, 1)
  assert.equal(a.sends.length, 0)
  assert.equal(b.sends[0].data.model, route.model)
  assert.equal(b.sends[0].path, '/private-path/v1/chat/completions')
  assert.equal(b.sends[0].key, 'Bearer ' + env.CONSORS_PROVIDER_DEMO_KEY)
  a.code = 429
  req(db, submit(second))
  await until(() => req(db).jobs.some((r) => r.id === second.id && r.status === 'failed'))
  assert.equal(a.sends[0].key, 'Bearer ' + env.CONSORS_API_KEY)
  assert.equal(a.sends[0].data.model, 'lead')
  assert.equal(a.sends.length, 1)
  assert.equal(b.sends.length, 1)
  const third = ticket('staff', 'unpriced')
  const snap = req(db, submit(third))
  assert.equal(snap.jobs.find((r) => r.id === third.id).status, 'budget')
  assert.equal(snap.totals.used, 2)
  assert.doesNotMatch(JSON.stringify(snap), redacted)
})

test('M33 · queued consent expires if provider, upstream model, key or prices change', async (t) => {
  const { variables, a, b } = await setup(t)
  const dir = await mkdtemp(join(tmpdir(), 'consors-m33-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const original = JSON.parse(variables.CONSORS_MODEL_ROUTES)[0]
  for (const patch of [
    { baseURL: b.origin + '/new/v1' },
    { model: 'version2' },
    { prices: [9, 9] },
    { keyEnv: undefined },
  ]) {
    const first = ticket('staff')
    const path = join(dir, first.id + '.sqlite')
    const db = openDuty({ path, settings: config(variables) })
    assert.equal(req(db, submit(first)).jobs[0].status, 'budget')
    db.close()
    const settings = config({
      ...variables,
      CONSORS_MODEL_ROUTES: JSON.stringify([{ ...original, ...patch }]),
    })
    const reopened = openDuty({ path, settings })
    try {
      req(reopened, limit(1))
      const row = req(reopened, { action: 'resume', id: first.id }).jobs[0]
      assert.equal(row.status, 'failed')
      assert.match(row.message, /重新授权/)
    } finally {
      reopened.close()
    }
  }
  assert.equal(a.sends.length + b.sends.length, 0)
})

test('M33 · background team distributes separate assignments, then reconciles each provider once', async (t) => {
  const { a, b, db } = await setup(t)
  const c = domain.makeCompany('软件团队', true)
  const [, lead, editor, designer] = c.staff
  editor.agent = { ...tools.defaults(), model: route.alias }
  const order = {
    lead: lead.id,
    pool: [editor.id, designer.id],
    goal: '核对行动与要点',
    engine: 'model',
    source: { id: 'notes', name: '选题.md', text: sample.sampleText },
    authorized: true,
    allowSkills: false,
  }
  const job = teams.teamTicket(c, order)
  a.replies.push(
    {
      steps: [
        { candidate: 1, task: '交稿', lines: [4], after: 0 },
        { candidate: 2, task: '封面', lines: [5], after: 0 },
      ],
    },
    { body: '周四交封面', lines: [5] },
    { revise: 0, comment: '通过', summary: '可交付' },
  )
  b.replies.push({ body: '周四交稿', lines: [4] })
  req(db, limit(4), c.id)
  req(db, { action: 'team', operation: 'create', ticket: job }, c.id)
  const result = await until(() => req(db, {}, c.id).teamDeliveries?.[0])
  assert.equal(result.run.status, 'review', result.run.message)
  const snapshot = req(db, {}, c.id)
  assert.equal(snapshot.totals.used, 4)
  assert.equal(snapshot.totals.amount, 650)
  assert.equal(a.sends.length, 3)
  assert.equal(b.sends.length, 1)
  assert.equal(b.sends[0].data.model, route.model)
  assert.equal(snapshot.jobs.find((r) => r.name === route.alias).owner, editor.id)
})

test('M33 · CLI dry-run and authorization are bound to the exact chosen alias and origin', async (t) => {
  const { a, b, variables } = await setup(t)
  const cli = (...args) =>
    promisify(execFile)(process.execPath, ['scripts/m30-check.mjs', '--model=economy', ...args], {
      env: variables,
    })
  const { stdout } = await cli()
  assert.doesNotMatch(stdout, redacted)
  assert.equal(JSON.parse(stdout).origin, b.origin)
  assert.equal(JSON.parse(stdout).calls, 0)
  await assert.rejects(cli('--case=draft', '--send-to=' + a.origin), /目的地/)
  assert.equal(a.sends.length + b.sends.length, 0)
  const receipt = await cli('--case=draft', '--send-to=' + b.origin, '--max-usd=1')
  const check = JSON.parse(receipt.stdout).results[0]
  assert.equal(check.passed, true)
  assert.equal(check.model, 'economy')
  assert.equal(check.estimate, 50)
  assert.equal(a.sends.length, 0)
  assert.equal(b.sends.length, 1)
})

test('M33 · UI explains failed calls, switches one employee or the whole company without checkboxes, never calling the new endpoint', async (t) => {
  const { a, b, settings, db } = await setup(t)
  const c = domain.makeCompany('模型路由', true)
  const [person, local] = c.staff
  local.agent = { ...tools.defaults(), model: null }
  a.code = 401
  req(db, limit(3), c.id)
  req(db, submit(ticket(person.id, 'lead', c.id)), c.id)
  await until(() => req(db, {}, c.id).jobs[0].status === 'failed')
  c.duty = { pending: [], ack: [], ledger: req(db, {}, c.id) }
  const js = await build({
    stdin: {
      loader: 'tsx',
      resolveDir: process.cwd(),
      contents: `
        import { createRoot } from 'react-dom/client'
        import { useState } from 'react'
        import Center from './frontend/modules/employees/views/ModelsPanel'
        import Verify from './frontend/modules/quality/views/ModelCheckPanel'
        function Host() {
          const [company,save]=useState(window.c)
          const [screen,navigate]=useState(33)
          function mutate(change) {
            const next = structuredClone(company)
            change(next)
            save(window.c=next)
            return true
          }
          const Current=screen===33?Center:Verify
          return <Current c={company} duty={{check:()=>{}}} mutate={mutate}
            canWrite={()=>!window.stale} navigate={navigate} />
        }
        createRoot(document.querySelector('main')).render(<Host/>)`,
    },
    bundle: true,
    format: 'iife',
    jsx: 'automatic',
    write: false,
    define: { 'process.env.NODE_ENV': '"production"' },
  })
  const errors = []
  const dom = new JSDOM(gatewayPage('<head></head><main></main>', settings, true), {
    url: settings.origin,
    runScripts: 'outside-only',
    pretendToBeVisual: true,
    virtualConsole: new VirtualConsole().on('jsdomError', (e) => errors.push(e.message)),
  })
  const w = dom.window,
    d = w.document
  const dispatch = createHandler(settings, '', fetch, db)
  Object.assign(w, { c, structuredClone, TextEncoder, TextDecoder, AbortController, AbortSignal })
  w.localStorage.setItem('consors:duty:v1', client)
  w.fetch = (path, init) =>
    dispatch(
      new Request(settings.origin + path, {
        ...init,
        headers: { ...init.headers, host: w.location.host, origin: settings.origin },
      }),
    )
  t.after(() => {
    w.close()
    assert.deepEqual(errors, [])
  })
  w.eval(js.outputFiles[0].text)
  const option = (alias) => d.querySelector('[aria-label="选择模型 ' + alias + '"]')
  const button = (name) =>
    [...d.querySelectorAll('button')].find((el) => el.textContent.trim() === name)
  const pick = (label, value) => {
    const el = d.querySelector('[aria-label="' + label + '"]')
    Object.getOwnPropertyDescriptor(w.HTMLSelectElement.prototype, 'value').set.call(el, value)
    el.dispatchEvent(new w.Event('change', { bubbles: true }))
  }
  await until(() => option('economy'))
  assert.match(d.body.textContent, /没有自动重发/)
  assert.ok(option('economy').textContent.includes(b.origin))
  assert.doesNotMatch(d.body.textContent, redacted)
  assert.doesNotMatch(d.body.textContent, /输入 Token|比价|经济备选|已核对服务地址和费用/)
  // One employee: choose and save, no checkbox. A stale page changes nothing.
  pick('选择员工模型', 'economy')
  await until(() => !button('保存').disabled)
  w.stale = true
  button('保存').click()
  await until(() => d.body.textContent.includes('存档已过期'))
  assert.equal(w.c.staff[0].agent, undefined)
  w.stale = false
  button('保存').click()
  await until(() => w.c.staff[0].agent?.model === 'economy')
  assert.equal(b.sends.length, 0)
  pick('选择模型使用人', local.id)
  await until(() => d.querySelector('[aria-label="选择员工模型"]').disabled)
  assert.match(d.body.textContent, /仅限本地 Pi/)
  // Whole company: a money cap makes an unpriced model a visible blocker.
  option('unpriced').click()
  await until(() => d.querySelector('.m33-confirm'))
  assert.match(d.querySelector('.m33-confirm').textContent, /没有单价，调用会被拒绝/)
  button('取消').click()
  await until(() => !d.querySelector('.m33-confirm'))
  option('economy').click()
  await until(() => d.querySelector('.m33-confirm'))
  const others = c.staff.length - 2
  assert.match(d.querySelector('.m33-confirm').textContent, new RegExp(others + ' 位员工改用 economy'))
  assert.match(d.querySelector('.m33-confirm').textContent, /仍用 lead/)
  button('确认切换').click()
  await until(() => d.body.textContent.includes('全公司已改用 economy'))
  assert.ok(w.c.staff.filter((s) => s.id !== local.id).every((s) => s.agent?.model === 'economy'))
  assert.equal(w.c.staff.find((s) => s.id === local.id).agent.model, null)
  assert.equal(a.sends.length, 1)
  assert.equal(b.sends.length, 0)
  req(db, submit(ticket(person.id, 'economy', c.id)), c.id)
  await until(() => b.sends.length === 1)
  assert.equal(b.sends.length, 1)
  assert.equal(b.sends[0].data.model, route.model)
  assert.doesNotMatch(d.documentElement.outerHTML, redacted)
})

test('M33 · 阻止不同供应商复用同一凭据，允许同站多模型与无密钥路由', () => {
  const another = { ...route, alias: 'third', baseURL: 'http://127.0.0.1:11436/v1' }
  const configure = (rows, changes = {}) =>
    config({ ...env, ...changes, CONSORS_MODEL_ROUTES: JSON.stringify(rows) })
  const isolated = (err) => /密钥/.test(err.message) && !redacted.test(err.message)
  assert.throws(() => configure([route, another]), isolated)
  assert.throws(
    () => configure([route], { CONSORS_PROVIDER_DEMO_KEY: ' ' + env.CONSORS_API_KEY + ' ' }),
    isolated,
  )
  assert.throws(
    () => configure([route, { ...another, keyEnv: 'CONSORS_PROVIDER_THIRD_KEY' }], {
      CONSORS_PROVIDER_THIRD_KEY: env.CONSORS_PROVIDER_DEMO_KEY,
    }),
    isolated,
  )
  const primaryAlias = configure([route], {
    CONSORS_BASE_URL: route.baseURL + '/primary',
    CONSORS_PROVIDER_DEMO_KEY: env.CONSORS_API_KEY,
  })
  assert.equal(primaryAlias.routes[0].key, primaryAlias.key)
  assert.equal(configure([route, { ...another, baseURL: route.baseURL + '/alt' }]).routes.length, 2)
  assert.equal(configure([route, { ...another, keyEnv: undefined }]).routes[1].key, undefined)
})
