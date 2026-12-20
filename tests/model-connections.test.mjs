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

async function editor(t, origin, token, address) {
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
    fetch: (url, init) => fetch(origin + url, { ...init, headers: { ...init.headers, origin } }) })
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
})
