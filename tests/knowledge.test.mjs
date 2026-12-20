import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { manage } from '../backend/dist/modules/knowledge/application/catalog.js'
import { knowledgeReader, knowledgeAdmin } from '../backend/dist/modules/knowledge/adapters/sqlite.js'
import { passages, rank } from '../backend/dist/modules/knowledge/domain/retrieval.js'
import { spaceOf } from '../backend/dist/modules/employees/application/sessions.js'
import { readKnowledge, resolveKnowledge } from '../backend/dist/modules/employees/application/knowledge-tools.js'
import { chatCompletions } from '../backend/dist/modules/employees/adapters/decision-model.js'
import { call, fixture, key, people, settings } from './work-order-fixture.mjs'

const name = 'search_knowledge'
const tenant = { company: 'venue', space: spaceOf(key) }
const project = { id: 'expo', version: 'a'.repeat(64) }
const reader = { owner: 'lin', session: 'seed' }
const scope = { ...tenant, ...reader, project }
const put = {
  ...tenant, op: 'put', approved: true, id: 'guide', title: '会务规范', body: '初稿\n嘉宾签到在紫藤厅。',
  readers: [reader], project, expected: null,
}
const remove = (op, expected) => ({ ...tenant, op, approved: true, id: 'guide', expected })
const list = { ...tenant, op: 'list' }

function library(t) {
  const dir = mkdtempSync(join(tmpdir(), 'consors-kb-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const path = join(dir, 'knowledge.sqlite')
  const admin = knowledgeAdmin(path)
  return { path, reader: knowledgeReader(path), write: (data) => manage(admin, data) }
}

test('M98 A168 CLI 只接受明确授权并隐藏原文，旧版写入失败，撤销和删除失效', (t) => {
  const lib = library(t)
  function cli(data) {
    return spawnSync(process.execPath, ['backend/dist/modules/knowledge/cli.js'], {
      input: JSON.stringify(data), encoding: 'utf8', env: { CONSORS_KNOWLEDGE_DB: lib.path },
    })
  }
  const rejected = cli({ ...put, approved: false })
  assert.equal(rejected.status, 1)
  assert.doesNotMatch(rejected.stdout + rejected.stderr, /紫藤厅/)
  const result = cli(put)
  assert.equal(result.status, 0, result.stderr)
  const { revision } = JSON.parse(result.stdout)
  assert.doesNotMatch(JSON.stringify(lib.write(list)), /紫藤厅|seed/)
  const first = lib.reader.search(scope, '签到')
  assert.equal(first.reference, 'guide@' + revision + '#L2C1')
  const locate = { ...scope, op: 'locate', approved: true, reference: first.reference }
  assert.deepEqual(JSON.parse(cli(locate).stdout), first)
  assert.throws(() => lib.write(put))
  const update = lib.write({ ...put, body: '签到改至东厅。', expected: revision })
  assert.notEqual(update.revision, revision)
  assert.equal(cli(locate).status, 1)
  assert.equal(lib.reader.locate(scope, first.reference), undefined)
  assert.throws(() => lib.write(remove('revoke', revision)))
  assert.equal(lib.reader.search(scope, '签到').excerpt, '签到改至东厅。')
  lib.write(remove('revoke', update.revision))
  assert.equal(lib.reader.available(scope), false)
  assert.equal(lib.reader.search(scope, '签到'), undefined)
  const [revoked] = lib.write(list)
  assert.equal(revoked.readers, 0)
  lib.write(remove('delete', revoked.revision))
  assert.deepEqual(lib.write(list), [])
  const restored = lib.write(put)
  assert.notEqual(restored.revision, revision)
  assert.equal(lib.reader.locate(scope, first.reference), undefined)
})

test('M98 A169 公司、空间、项目版本、员工和会话全部匹配才可读取，工具不可伪造出处', (t) => {
  const lib = library(t)
  lib.write({ ...put, readers: [reader, { owner: 'he', session: 'other' }] })
  const reference = lib.reader.search(scope, '签到').reference
  assert.equal(lib.reader.locate({ ...scope, owner: 'he', session: 'other' }, reference).excerpt, '嘉宾签到在紫藤厅。')
  for (const change of [
    { company: 'mismatch' }, { space: 'b'.repeat(64) }, { project: null },
    { project: { ...project, version: 'b'.repeat(64) } }, { project: { ...project, id: 'other' } },
    { owner: 'he' }, { session: 'other' },
  ]) {
    const denied = { ...scope, ...change }
    assert.equal(lib.reader.search(denied, '签到'), undefined)
    assert.equal(lib.reader.locate(denied, reference), undefined)
  }
  const event = { type: 'tool', name, call: 'prior', text: '知识库出处 ' + reference, args: { reference } }
  const task = {
    ...reader, id: 'one', root: 'one', team: ['lin'], engine: 'model', phase: 'thinking',
    origin: { kind: 'revision', ...project }, history: [event],
  }
  const employee = { ...people[0], profile: { model: '', tools: ['draft_markdown', 'cite_lines'] } }
  const state = { company: tenant.company, employees: [employee], tasks: [task], sessions: [{ owner: 'lin', id: 'seed' }] }
  const read = () => readKnowledge(lib.reader, { key, state, task })
  const seen = read()
  assert.match(seen.input.observations.get(event), /紫藤厅/)
  assert.deepEqual(resolveKnowledge({ action: 'tool', name, args: { reference } }, [{ name }], seen.input).args, {})
  task.inviteDeadline = 1
  assert.equal(read(), undefined)
  delete task.inviteDeadline
  task.openVersion = 1
  assert.equal(read(), undefined)
  delete task.openVersion
  employee.profile.tools.pop()
  assert.equal(read(), undefined)
  employee.profile.tools.push('cite_lines')
  const [entry] = lib.write(list)
  lib.write(remove('delete', entry.revision))
  assert.throws(() => seen.verify())
  assert.equal(read(), undefined)
})

test('M98 A169 员工自主检索后按观察选择交付，工具回执不含正文和查询词，撤权后原会话不可复用', async (t) => {
  const lib = library(t)
  const turns = []
  const f = fixture(t, (_, { body }) => {
    const payload = JSON.parse(body)
    const input = JSON.parse(payload.messages.at(-1).content)
    const tool = payload.tools.find((t) => t.function.name === name)?.function
    turns.push({ input, tool })
    if (tool && !input.history.length) return call(name, { query: '嘉宾签到' })
    return call('finish', { text: input.history.at(-1)?.text.includes('紫藤厅') ? '已核实场地。' : '未找到可用依据。' })
  }, { env: { CONSORS_KNOWLEDGE_DB: lib.path } })
  f.ledger({ action: 'limit', target: '', calls: 24, usd: null })
  const { session } = await f.request({ op: 'record', owner: 'lin', kind: 'reply', id: 'seed-lin' })
  const { revision } = lib.write({ ...put, project: null, readers: [{ owner: 'lin', session: session.id }] })
  const submit = async (id) => {
    await f.request({
      id, op: 'submit', approved: true, owner: 'lin', engine: 'model', grants: [], limit: 6,
      employees: [{ ...people[0], profile: { ...people[0].profile, tools: ['draft_markdown', 'cite_lines'] } }],
      goal: '请核实场地', source: '仅限本次工作。',
      routes: [{ owner: 'lin', alias: settings.model, model: settings.model, destination: new URL(settings.endpoint).origin }],
    })
    const done = (item) => item.id === id && item.phase === 'done'
    return (await f.read((tasks) => tasks.some(done))).tasks.find(done)
  }
  const first = await submit('before')
  assert.equal(first.result, '已核实场地。')
  assert.equal(turns.length, 2)
  assert.deepEqual(turns[0].tool.parameters.required, ['query'])
  assert.doesNotMatch(JSON.stringify(turns[0]), /紫藤厅/)
  const source = JSON.parse(turns[1].input.history[0].text)
  assert.equal(source.title, put.title)
  assert.equal(first.history.find((e) => e.name === name).text, '知识库出处 ' + source.reference)
  assert.doesNotMatch(JSON.stringify(first), /嘉宾签到|紫藤厅/)
  lib.write(remove('revoke', revision))
  const after = await submit('after')
  assert.equal(after.session, first.session)
  assert.equal(after.result, '未找到可用依据。')
  assert.equal(turns.at(-1).tool, undefined)
  assert.doesNotMatch(JSON.stringify(turns.at(-1)), /紫藤厅|会务规范/)
})

test('M98 A170 合成评测比较召回前 24 条与重排首位，长行保留原始行列和 Unicode 边界', () => {
  const rows = [
    ['alpha', '签到位置', '嘉宾引导签到', '嘉宾签到'],
    ['beta', '车辆', '停车指南位置', '停车位置'],
    ['gamma', 'registration', 'desk for guests', 'guest desk'],
  ]
  let found = 0, first = 0, winner = 0
  for (const [id, title, distractor, query] of rows) {
    const docs = [
      { id: 'a', revision: 'a'.repeat(32), title, body: distractor + ' ' + query.split(' ').reverse().join(' ') },
      { id, revision: 'b'.repeat(32), title: query, body: '核对 ' + query },
    ]
    const { recalled, reranked } = rank(docs, query)
    const relevant = (p) => p.reference.startsWith(id + '@')
    found += Number(recalled.some(relevant))
    first += Number(relevant(recalled[0]))
    winner += Number(relevant(reranked[0]))
  }
  assert.deepEqual({ found, first, winner }, { found: 3, first: 0, winner: 3 })
  const body = '甲'.repeat(319) + '🚌' + '乙'.repeat(120)
  const parts = [...passages({ ...put, revision: '0'.repeat(32), body })]
  assert.equal(parts.length, 2)
  assert.match(parts[1].reference, /#L1C280$/)
  assert.equal(parts[1].excerpt, body.slice(279))
  assert.ok(parts.every((p) => p.excerpt.isWellFormed()))
})

test('M98 A170 输入、库配额与失败隔离', (t) => {
  const lib = library(t)
  for (const change of [
    { readers: [] }, { readers: [reader, reader] }, { body: '字'.repeat(4097) },
    { body: '行\n'.repeat(48) }, { unknown: true }, { project: { id: 'x' } },
  ]) assert.throws(() => lib.write({ ...put, ...change }))
  for (let i = 0; i < 32; i++) lib.write({ ...put, id: 'guide' + i })
  assert.throws(() => lib.write(put))
  assert.equal(lib.write(list).length, 32)
  writeFileSync(lib.path, 'invalid')
  assert.throws(() => lib.reader.available(scope))
})

for (const timing of ['发送前', '在途']) test('M98 A169 ' + timing + '撤权不采纳旧依据或重复计费', async (t) => {
  const lib = library(t)
  let revision
  const sent = []
  const modelAdapter = {
    ...chatCompletions,
    encode(request) {
      if (timing === '发送前' && request.input.includes('紫藤厅')) lib.write(remove('revoke', revision))
      return chatCompletions.encode(request)
    },
  }
  const f = fixture(t, (_, { body }) => {
    sent.push(body)
    if (sent.length === 1) return call(name, { query: '签到' })
    if (timing === '在途') lib.write(remove('revoke', revision))
    return call('finish', { text: '过时的交付' })
  }, { modelAdapter, env: { CONSORS_KNOWLEDGE_DB: lib.path } })
  f.ledger({ action: 'limit', target: '', calls: 24, usd: null })
  const { session } = await f.request({ op: 'record', owner: 'lin', kind: 'reply', id: 'seed' })
  revision = lib.write({ ...put, project: null, readers: [{ owner: 'lin', session: session.id }] }).revision
  await f.request({
    id: 'stale', op: 'submit', approved: true, owner: 'lin', engine: 'model', grants: [], limit: 6,
    employees: [{ ...people[0], profile: { ...people[0].profile, tools: ['draft_markdown', 'cite_lines'] } }],
    goal: '核对场地', source: '仅限本次工作。',
    routes: [{ owner: 'lin', alias: settings.model, model: settings.model, destination: new URL(settings.endpoint).origin }],
  })
  const { tasks: [task] } = await f.read(([item]) => ['help', 'done', 'uncertain'].includes(item.phase))
  assert.equal(task.phase, 'help')
  assert.equal(sent.length, timing === '发送前' ? 1 : 2)
  assert.equal(task.usage.input, sent.length * 7)
  assert.doesNotMatch(JSON.stringify(task), /过时的交付|紫藤厅/)
})

test('M98 A170 和 M38 共用离线概念，跨语言召回仍先过滤项目和会话', (t) => {
  const lib = library(t)
  lib.write({ ...put, body: '退款统一通过原渠道。' })
  for (const query of ['怎么退钱', 'refund', 'REFUND']) {
    assert.equal(lib.reader.search(scope, query).excerpt, '退款统一通过原渠道。')
    assert.equal(lib.reader.search({ ...scope, project: null }, query), undefined)
    assert.equal(lib.reader.search({ ...scope, session: 'other' }, query), undefined)
  }
  assert.equal(lib.reader.search(scope, 'refunds'), undefined)
})

test('M98 管理面板须单独启用，按当前空间和本人会话收录、换版、撤权和删除', async (t) => {
  const lib = library(t)
  const credential = 'e'.repeat(64)
  const env = { CONSORS_KNOWLEDGE_DB: lib.path, CONSORS_KNOWLEDGE_ADMIN_TOKEN: credential }
  const disabled = fixture(t, undefined, { env: { CONSORS_KNOWLEDGE_DB: lib.path } })
  const f = fixture(t, undefined, { env })
  const op = 'knowledgeAdmin'
  const run = (input) => f.request({ op, credential, input })
  await assert.rejects(disabled.request({ op, credential, input: { op: 'list' } }))
  await assert.rejects(f.request({ op, credential: '0'.repeat(64), input: { op: 'list' } }))
  await assert.rejects(run(list))
  const { session } = await f.request({ op: 'record', owner: 'lin', kind: 'reply', id: 'kb/one' })
  const readers = [{ owner: 'lin', session: session.id }]
  assert.deepEqual(await run({ op: 'list' }), { items: [], readers })
  const input = { op: 'put', title: put.title, body: put.body, id: put.id, expected: null,
    project, approved: true, readers }
  await assert.rejects(run({ ...input, readers: [reader] }))
  await assert.rejects(run({ ...input, approved: false }))
  const { revision } = await run(input)
  const view = await run({ op: 'list' })
  assert.equal(view.items[0].readers, 1)
  assert.doesNotMatch(JSON.stringify(view), /紫藤厅|e{64}/)
  await assert.rejects(run(input))
  const changed = await run({ ...input, expected: revision, body: '新版' })
  const revoke = { op: 'revoke', id: put.id, approved: true, expected: changed.revision }
  await assert.rejects(run({ ...revoke, expected: revision }))
  await run(revoke)
  const revoked = (await run({ op: 'list' })).items[0]
  assert.equal(revoked.readers, 0)
  await run({ ...revoke, op: 'delete', expected: revoked.revision })
  assert.deepEqual((await run({ op: 'list' })).items, [])
})

test('M98 本机管理页按读者显式收录、撤权，原文与凭据不进浏览器存储', async (t) => {
  const { JSDOM } = await import('jsdom')
  const { build } = await import('esbuild')
  const { fillField } = await import('./manual-input.mjs')
  const { renderPage } = await import('../shared/dist/contracts/session.js')
  const lib = library(t)
  const token = '8'.repeat(64)
  const f = fixture(t, undefined, { env: { CONSORS_KNOWLEDGE_DB: lib.path, CONSORS_KNOWLEDGE_ADMIN_TOKEN: token } })
  const { session } = await f.request({ op: 'record', owner: 'lin', kind: 'reply', id: 'kb/demo' })
  const page = renderPage('<head></head><main></main>', {
    duty: true, entryWork: 1, agentRuntime: ['harness'], token: 'demo',
  })
  const dom = new JSDOM(page, { url: 'http://127.0.0.1:4399/', runScripts: 'outside-only' })
  const w = dom.window, d = w.document
  t.after(() => w.close())
  const commands = []
  w.localStorage.setItem('consors:duty:v1', 'a'.repeat(48))
  Object.assign(w, { TextEncoder, TextDecoder, AbortController, AbortSignal,
    fetch: async (_, opts) => {
      const { command } = JSON.parse(opts.body)
      assert.equal(command.op, 'knowledgeAdmin')
      commands.push(command.input.op)
      const receipt = await f.request(command)
      return Response.json({ version: 1, source: 'harness', action: command.op, receipt })
    },
  })
  const bundle = await build({
    stdin: { loader: 'tsx', resolveDir: process.cwd(), contents: [
      "import {createRoot} from 'react-dom/client'",
      "import {ServerLibrary} from './frontend/modules/knowledge/views/ServerLibrary'",
      "import {makeCompany} from './shared/domain/office/model'",
      "const c=makeCompany('临时公司',true); c.id='venue'; c.staff[0].id='lin'",
      "createRoot(document.querySelector('main')).render(<ServerLibrary c={c}/>)",
    ].join('\n') }, bundle: true, write: false, format: 'iife', jsx: 'automatic', minify: true,
  })
  const wait = () => new Promise((resolve) => setTimeout(resolve, 40))
  w.eval(bundle.outputFiles[0].text)
  await wait()
  const button = (text) => [...d.querySelectorAll('button')].find((b) => b.textContent === text)
  const click = async (el) => {
    assert.ok(el && !el.disabled, d.body.textContent.slice(-200))
    el.click()
    await wait()
  }
  await fillField(d.querySelector('input[type=password]'), token)
  await click(button('连接知识库'))
  await fillField(d.querySelector('[aria-label="服务端资料编号"]'), 'venue1')
  await fillField(d.querySelector('[aria-label="服务端标题"]'), '会务')
  await fillField(d.querySelector('textarea'), '紫藤厅')
  assert.ok(button('确认新增资料').disabled)
  await click(d.querySelector('input[type=checkbox]'))
  await click([...d.querySelectorAll('input[type=checkbox]')].at(-1))
  await click(button('确认新增资料'))
  const who = { ...tenant, project: null, owner: 'lin', session: session.id }
  assert.equal(lib.reader.available(who), true)
  await click(button('撤销全部读者'))
  await click(d.querySelector('input[type=checkbox]'))
  await click(button('确认撤销全部读者'))
  assert.equal(lib.reader.available(who), false)
  assert.deepEqual(commands, ['list', 'put', 'list', 'revoke', 'list'])
  assert.doesNotMatch(JSON.stringify([w.localStorage, w.sessionStorage]), /紫藤厅|8{64}/)
  await click(button('断开连接'))
  assert.equal(d.querySelector('input[type=password]').value, '')
})
