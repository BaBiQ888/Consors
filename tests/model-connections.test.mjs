import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fork } from 'node:child_process'
import { once } from 'node:events'
import { chmodSync, mkdtempSync, rmSync, statSync, symlinkSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'
import { build } from 'esbuild'
import { JSDOM } from 'jsdom'
import { ModelConnections } from '../backend/dist/application/model-connections.js'
import { modelFile } from '../backend/dist/infrastructure/storage/model-connections.js'
import { config } from '../backend/dist/providers/settings.js'
import { routeFor } from '../backend/dist/providers/model-routes.js'
import { api } from '../shared/dist/contracts/api.js'
import { people } from './work-order-fixture.mjs'

const secret = 'sample-only-credential'
const entry = { alias: '助手', model: 'demo', baseURL: 'https://proxy.invalid/v1', protocol: 'anthropic',
  key: secret, prices: [1, 3] }
const signal = new AbortController().signal
function directory(t) {
  const dir = mkdtempSync(join(tmpdir(), 'consors-connections-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}
function setup(t, env = {}, restart = false) {
  const file = join(directory(t), '.consors-models.local.json')
  const store = modelFile(file)
  const settings = config(env, true)
  const connections = new ModelConnections(settings, store, restart)
  const list = () => connections.request({ op: 'list' }, signal)
  const run = data => connections.request({ approved: true, version: list().version, ...data }, signal)
  const save = (v = {}, replace = false) => run({ op: 'save', entry: { ...entry, ...v }, replace })
  return { settings, list, run, save, store, file }
}

test('M33 · 原子写入、重读、替换、默认别名和删除，旧配置不覆盖新选择', t => {
  const { settings, list, run, save, store, file } = setup(t)
  const { version } = list()
  const token = settings.token
  const receipt = save()
  assert.notEqual(settings.token, token)
  assert.equal(settings.model, entry.alias)
  assert.equal(receipt.connections[0].hasKey, true)
  assert.ok(!JSON.stringify(receipt).includes(secret))
  if (process.getuid) assert.equal(statSync(file).mode & 0o777, 0o600)
  assert.throws(() => run({ op: 'remove', alias: entry.alias, version }), /已更新/)
  assert.throws(() => save({ alias: 'b', baseURL: 'https://other.invalid/v1' }), /不能共用/)
  assert.throws(() => save(), /已存在/)
  for (const invalid of [{ key: 'k\nv' }, { protocol: 'bad' }, { model: secret },
    { prices: [1, -1] }, { baseURL: 'http://other.invalid' }, { extra: 'not allowed' }])
    assert.throws(() => save(invalid, true))
  const restored = config({}, true)
  new ModelConnections(restored, store, false)
  assert.deepEqual(routeFor(restored, entry.alias), routeFor(settings, entry.alias))
  save({ baseURL: 'https://other.invalid', key: '' }, true)
  assert.equal(routeFor(settings, entry.alias).key, undefined)
  save({ alias: 'b' })
  assert.throws(() => run({ op: 'remove', alias: entry.alias }), /默认/)
  run({ op: 'default', alias: 'b' })
  run({ op: 'remove', alias: entry.alias })
  assert.equal(settings.model, 'b')
  run({ op: 'remove', alias: 'b' })
  assert.equal(settings.model, '')
  assert.deepEqual(store.read(), [])
})

test('M33 · 启动配置只读，独立进程待重启，拒绝无确认、非私有文件和链接', t => {
  const env = { CONSORS_MODEL: 'env', CONSORS_API_KEY: 'other-credential' }
  const { settings, list, run, save, store, file } = setup(t, env, true)
  assert.throws(() => save({ alias: 'env' }))
  assert.throws(() => run({ op: 'save', entry, approved: false, replace: false }))
  assert.equal(save().restart, true)
  assert.deepEqual(settings.models, ['env'])
  assert.throws(() => run({ op: 'default', alias: entry.alias }))
  const next = config(env, true)
  new ModelConnections(next, store, true)
  assert.deepEqual(next.models, ['env', entry.alias])
  if (!process.getuid) return
  const before = list()
  chmodSync(file, 0o644)
  assert.throws(() => store.read(), /无法读写/)
  assert.throws(() => run({ op: 'remove', alias: entry.alias }), /无法读写/)
  assert.deepEqual(list(), before)
  chmodSync(file, 0o600)
  symlinkSync(file, file + '.link')
  assert.throws(() => modelFile(file + '.link').read(), /无法读写/)
})

async function mountEditor(t, origin, token, transport) {
  const { outputFiles } = await build({
    stdin: { loader: 'tsx', resolveDir: process.cwd(), contents: `
      import {createRoot} from 'react-dom/client'
      import ModelConnections from './frontend/modules/employees/views/ModelConnections'
      createRoot(document.querySelector('main')).render(<ModelConnections first />)
    ` },
    bundle: true, write: false, jsx: 'automatic', format: 'iife', define: { 'process.env.NODE_ENV': '"production"' },
  })
  const { window: w } = new JSDOM('<meta name="consors-duty" data-token="' + token + '"><main></main>',
    { url: origin, runScripts: 'outside-only', pretendToBeVisual: true })
  t.after(() => w.close())
  Object.assign(w, { AbortController, AbortSignal, TextDecoder, TextEncoder,
    fetch: transport })
  w.eval(outputFiles[0].text)
  const one = selector => w.document.querySelector(selector)
  const view = () => one('main').textContent
  for (let n = 0; n < 200 && !one('select'); n++) await pause(10)
  assert.ok(one('select'), view())
  assert.equal(one('select').options.length, 5)
  function fill(label, value) {
    const el = [...w.document.querySelectorAll('label')].find(l => l.textContent.startsWith(label)).control
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, value)
    el.dispatchEvent(new w.Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }))
  }
  async function click(text) {
    const button = [...w.document.querySelectorAll('button')].find(b => b.textContent === text)
    assert.ok(button && !button.disabled, text + ' 不可用')
    button.click()
    await pause(8)
  }
  return { w, one, view, fill, click }
}

async function editor(t, origin, token, address) {
  const { w, one, view, fill } = await mountEditor(t, origin, token,
    (url, init) => fetch(origin + url, { ...init, headers: { ...init.headers, origin } }))
  fill('API Key', 'old-secret')
  fill('接口协议', entry.protocol)
  assert.equal(one('input[type=password]').value, '')
  fill('模型 ID', entry.model)
  fill('连接名称', entry.alias)
  fill('Base URL', address)
  fill('API Key', entry.key)
  fill('输入单价', '1')
  fill('输出单价', '3')
  await pause(5)
  assert.ok(view().includes(address + '/messages'), view())
  assert.equal(one('button.ws-primary').disabled, true)
  one('input[type=checkbox]').click()
  await pause(5)
  one('button.ws-primary').click()
  for (let n = 0; n < 200 && !view().includes('连接已保存'); n++) await pause(10)
  assert.match(view(), /连接已保存/)
  assert.ok(!one('input[type=password]') && !w.localStorage.length && !view().includes(secret))
}

async function savedEditor(t, legacy = false) {
  const { list, save, store, run } = setup(t)
  save({ prices: null })
  const commands = []
  const ui = await mountEditor(t, 'http://127.0.0.1:4400', 'f'.repeat(48), async (_, init) => {
    const data = JSON.parse(init.body)
    commands.push(data)
    const receipt = data.op === 'list' ? list() : run(data)
    if (legacy) delete receipt.priceUpdates
    return Response.json(receipt)
  })
  return { ...ui, commands, store }
}

test('M33 · 旧服务编辑仅填单价时指出缺少完整地址，补齐后可用确认文字勾选', async t => {
  const { click, fill, view, one, commands } = await savedEditor(t, true)
  await click('修改')
  fill('输入单价', '1')
  fill('输出单价', '1')
  await pause(8)
  const approve = () => one('.m33-approve input')
  assert.equal(approve().disabled, true)
  assert.match(one('.m33-blocker').textContent, /Base URL/)
  assert.doesNotMatch(view(), /tenant|sample-only-credential/)
  assert.equal(one('button.ws-primary').disabled, true)
  fill('Base URL', 'http://example.invalid/v1')
  await pause(8)
  assert.match(one('.m33-blocker').textContent, /HTTPS/)
  fill('Base URL', entry.baseURL)
  await pause(8)
  assert.match(one('.m33-blocker').textContent, /API Key/)
  fill('API Key', entry.key)
  await pause(8)
  one('.m33-approve').click()
  await pause(8)
  assert.equal(approve().checked, true)
  assert.equal(one('button.ws-primary').disabled, false)
  fill('输入单价', '2')
  await pause(8)
  assert.equal(approve().checked, false)
  assert.equal(one('button.ws-primary').disabled, true)
  assert.deepEqual(commands, [{ op: 'list' }])
})

test('M33 · 只改单价时不回填密钥或地址，确认后仅提交本连接的报价', async t => {
  const { click, fill, view, one, commands, store } = await savedEditor(t)
  await click('修改单价')
  assert.equal(one('input[type=password]'), null)
  assert.doesNotMatch(view(), /proxy.invalid\/v1|sample-only-credential/)
  fill('输入单价', '1')
  await pause(8)
  assert.match(one('.m33-blocker').textContent, /两项/)
  assert.equal(one('button.ws-primary').disabled, true)
  fill('输出单价', '1')
  await pause(8)
  assert.equal(one('button.ws-primary').disabled, true)
  one('.m33-approve').click()
  await pause(8)
  await click('保存单价')
  assert.match(view(), /单价已保存/)
  assert.equal(commands.length, 2)
  assert.deepEqual(commands[1], { op: 'prices', version: commands[1].version,
    alias: entry.alias, approved: true, prices: [1, 1] })
  assert.ok(commands[1].version)
  assert.deepEqual(store.read(), [{ ...entry, prices: [1, 1] }])
})

test('M33 · 重新配置时可直接改为只更新报价，沿用已输入的单价', async t => {
  const { click, fill, view, one, store } = await savedEditor(t)
  await click('修改')
  fill('输入单价', '0')
  fill('输出单价', '0.3')
  await pause(8)
  await click('只改单价，沿用原连接')
  assert.equal(one('input[type=password]'), null)
  one('.m33-approve input').click()
  await pause(8)
  await click('保存单价')
  assert.match(view(), /单价已保存/)
  assert.deepEqual(store.read(), [{ ...entry, prices: [0, 0.3] }])
})

test('M33 · 有密钥的连接不能因空白输入意外移除密钥，主动移除仍需确认', async t => {
  const { click, fill, one, store, commands } = await savedEditor(t, true)
  await click('修改')
  await click('去填写')
  assert.equal(one('input:focus').value, '')
  fill('Base URL', entry.baseURL)
  await pause(8)
  assert.equal(one('.m33-approve input').disabled, true)
  one('label.ws-muted input[type=checkbox]').click()
  await pause(8)
  assert.equal(one('button.ws-primary').disabled, true)
  one('.m33-approve span').click()
  await pause(8)
  await click('保存模型连接')
  assert.equal(commands.length, 2)
  assert.deepEqual(store.read(), [{ ...entry, prices: null, key: '' }])
})

test('M33 / M71 · 本机工作台首配 → 刷新 → SQLite 员工决策 → 预算结算', { timeout: 18000 }, async t => {
  const dir = directory(t)
  const requests = []
  const upstream = createServer(async (req, res) => {
    let body = ''
    for await (const data of req) body += data
    requests.push({ url: req.url, headers: req.headers, body: JSON.parse(body) })
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ role: 'assistant', stop_reason: 'tool_use',
      content: [{ type: 'tool_use', name: 'finish', input: { text: '完成核验' } }],
      usage: { input_tokens: 8, output_tokens: 3 } }))
  }).listen(0, '127.0.0.1')
  await once(upstream, 'listening')
  t.after(() => { upstream.closeAllConnections(); upstream.close() })
  const address = 'http://127.0.0.1:' + upstream.address().port + '/private/v1'
  const server = createServer().listen(0, '127.0.0.1')
  await once(server, 'listening')
  const port = server.address().port
  await new Promise(resolve => server.close(resolve))
  const origin = 'http://127.0.0.1:' + port
  const child = fork(new URL('../backend/dist/start.js', import.meta.url), ['--api-only'], {
    silent: true, cwd: dir, env: { CONSORS_API_PORT: String(port), CONSORS_STORAGE: 'sqlite' },
  })
  const exit = once(child, 'exit')
  t.after(async () => { child.kill(); await exit })
  assert.equal(await Promise.race([once(child, 'message').then(([msg]) => msg), exit]), 'ready')
  const session = async () => (await fetch(origin)).json()
  const post = (path, data, token, site = origin) => fetch(origin + path, { method: 'POST',
    headers: { 'Content-Type': 'application/json', origin: site, 'X-Consors': token }, body: JSON.stringify(data) })
  const old = await session()
  const list = { op: 'list' }
  assert.equal((await post(api.modelConnections, list, old.token, 'https://other.invalid')).status, 403)
  assert.equal((await post(api.modelConnections, { padding: 'a'.repeat(17000) }, old.token)).status, 413)
  await editor(t, origin, old.token, address)
  assert.equal(requests.length, 0)
  assert.equal((await post(api.modelConnections, list, old.token)).status, 403)
  const current = await session()
  assert.equal(current.model, entry.alias)
  const inventory = await (await post(api.modelConnections, list, current.token)).json()
  assert.doesNotMatch(JSON.stringify([inventory, current]), /sample-only-credential|private\/v1/)
  const scope = { client: 'a'.repeat(48), company: 'venue' }
  async function command(source, data) {
    const res = await post(api.agentRuntime, { version: 1, source, command: { ...scope, ...data } }, current.token)
    const result = await res.json()
    assert.equal(res.status, 200, result.error)
    return result.receipt
  }
  await command('duty', { action: 'limit', target: '', calls: 4, usd: null })
  await command('harness', { op: 'submit', id: 'one', owner: 'lin', goal: '核对', source: '', limit: 4,
    employees: [people[0]], engine: 'model', approved: true, grants: [],
    routes: [{ owner: 'lin', alias: entry.alias, model: entry.model, destination: new URL(address).origin }] })
  let task
  for (let i = 0; i < 200; i++) {
    task = (await command('harness', { op: 'read' })).tasks[0]
    if (task?.phase === 'done') break
    await pause(10)
  }
  assert.equal(task.phase, 'done', task.result)
  assert.equal(task.result, '完成核验')
  assert.deepEqual(task.usage, { input: 8, output: 3, unknown: 0 })
  assert.equal(requests.length, 1)
  assert.equal(requests[0].url, '/private/v1/messages')
  assert.equal(requests[0].headers['x-api-key'], secret)
  assert.equal(requests[0].body.model, entry.model)
  assert.ok(requests[0].body.tools.some(f => f.name === 'finish'))
  const ledger = await command('duty', { action: 'sync' })
  assert.deepEqual(ledger.totals, { used: 1, held: 0, amount: 17, unknown: 0 })
  assert.deepEqual(ledger.prices, [1, 3])

  // Change only the quote through the live HTTP handler. Keep the old receipt.
  const pricing = await mountEditor(t, origin, current.token,
    (url, init) => fetch(origin + url, { ...init, headers: { ...init.headers, origin } }))
  await pricing.click('修改单价')
  pricing.fill('输出单价', '1')
  await pause(5)
  pricing.one('.m33-approve span').click()
  await pause(5)
  await pricing.click('保存单价')
  for (let i = 0; i < 200 && !pricing.view().includes('单价已保存'); i++) await pause(10)
  assert.match(pricing.view(), /单价已保存/)
  assert.equal((await post(api.modelConnections, list, current.token)).status, 403)
  const updated = await session()
  const snapshot = await (await post(api.modelConnections, list, updated.token)).json()
  assert.deepEqual(snapshot.connections[0].prices, [1, 1])
  assert.equal(snapshot.connections[0].hasKey, true)
  assert.doesNotMatch(JSON.stringify(snapshot), /sample-only-credential|private\/v1/)
  const [stored] = modelFile(join(dir, '.consors-models.local.json')).read()
  assert.deepEqual(stored, { ...entry, baseURL: address, prices: [1, 1] })
  const after = await (await post(api.duty, { ...scope, action: 'sync' }, updated.token)).json()
  assert.deepEqual(after.totals, ledger.totals)
  assert.deepEqual(after.prices, [1, 1])
  assert.equal(requests.length, 1)
})
