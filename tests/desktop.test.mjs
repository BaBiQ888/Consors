import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { setTimeout as pause } from 'node:timers/promises'
import { readFileSync } from 'node:fs'
import { DesktopChannel } from '../backend/dist/bootstrap/desktop-channel.js'
import { config } from '../backend/dist/providers/settings.js'
import { api } from '../shared/dist/contracts/api.js'
import { people } from './work-order-fixture.mjs'

const id = () => randomUUID().replaceAll('-', '')
const build = JSON.parse(readFileSync('package.json', 'utf8')).version
const open = (channel, key, revision, path = api.duty, body = '{}') =>
  channel.run('open', key, { revision, path, body })

test('M111 仅放行已登记的页面接口，拒绝错版、超限和机器凭证', async () => {
  const settings = config({}, true)
  let count = 0
  const channel = new DesktopChannel(settings, async req => {
    count++
    assert.equal(req.headers.get('x-consors'), settings.token)
    return Response.json({ ok: true })
  })
  const { token } = await channel.run('session', id(), {})
  assert.notEqual(settings.token, token)
  for (const path of [api.openApps, api.openWork, api.worker, api.webhook, '/', api.duty + '?q', 'https://example.invalid'])
    await assert.rejects(open(channel, id(), token, path))
  await assert.rejects(open(channel, id(), token, api.modelConnections, '汉'.repeat(6000)))
  await assert.rejects(open(channel, id(), 'stale'))
  assert.equal(count, 0)
  assert.equal((await open(channel, id(), token)).status, 200)
  settings.token = 'changed'
  await assert.rejects(open(channel, id(), token))
  assert.notEqual((await channel.run('session', id(), {})).token, token)
  assert.equal(count, 1)
})

test('M111 大回执按偏移分段，取消释放，迟到回执不能替换同号新请求', async () => {
  const long = '合成材料'.repeat(18000)
  let release
  let signal
  const channel = new DesktopChannel(config({}, true), async req => {
    if (!release) {
      signal = req.signal
      await new Promise(resolve => { release = resolve })
    }
    return Response.json({ long })
  })
  const { token } = await channel.run('session', id(), {})
  const key = id()
  const pending = open(channel, key, token)
  await channel.run('cancel', key, {})
  assert.equal(signal.aborted, true)
  let part = await open(channel, key, token)
  release()
  await assert.rejects(pending)
  assert.equal(part.done, false)
  await assert.rejects(channel.run('read', key, { offset: 0 }))
  const chunks = []
  for (;;) {
    const data = Buffer.from(part.data, 'base64')
    assert.ok(data.byteLength <= 64 * 1024)
    chunks.push(data)
    if (part.done) break
    part = await channel.run('read', key, { offset: part.offset + data.length })
  }
  assert.equal(JSON.parse(Buffer.concat(chunks)).long, long)
  await assert.rejects(channel.run('read', key, { offset: part.offset }))
  for (let i = 0; i < 16; i++) await open(channel, id(), token)
  await assert.rejects(open(channel, id(), token), /正忙/)
  channel.close()
})

async function sidecar(t) {
  const cwd = await mkdtemp(join(tmpdir(), 'consors 桌面-'))
  const instance = id()
  const child = spawn(process.execPath, [resolve('backend/dist/bootstrap/desktop.js')], {
    cwd, env: { CONSORS_DESKTOP_INSTANCE: instance },
  })
  const stopped = once(child, 'exit')
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]()
  t.after(async () => {
    if (child.exitCode === null) child.kill()
    await stopped
    await rm(cwd, { recursive: true, force: true })
  })
  let seq = 0
  async function send(kind, input = {}, overrides = {}) {
    const msg = { v: 1, instance, build, seq: ++seq, kind, id: id(), input, ...overrides }
    const body = Buffer.from(JSON.stringify(msg))
    const prefix = Buffer.alloc(4)
    prefix.writeUInt32BE(body.length)
    child.stdin.write(prefix.subarray(0, 2))
    child.stdin.write(Buffer.concat([prefix.subarray(2), body]))
    const line = await lines.next()
    if (line.done) return
    const { result, ...header } = JSON.parse(line.value)
    const { input: _, ...expected } = msg
    assert.deepEqual(header, expected)
    return result
  }
  return { send, child, stopped }
}

test('M111 错误构建版本直接关闭管道', { timeout: 10000 }, async t => {
  const { send, stopped } = await sidecar(t)
  assert.equal(await send('session', {}, { build: 'bad' }), undefined)
  assert.equal((await stopped)[0], 1)
})

test('M111 独立子进程首配、刷新、受控模型派工与一次计量，关闭父管道退出', { timeout: 20000 }, async t => {
  let requests = 0
  let resume
  const hold = new Promise(resolve => { resume = resolve })
  t.after(() => resume())
  const model = createServer(async (req, res) => {
    requests++
    req.resume()
    await hold
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ role: 'assistant', stop_reason: 'tool_use',
      content: [{ type: 'tool_use', name: 'finish', input: { text: '完成核验' } }],
      usage: { input_tokens: 8, output_tokens: 3 } }))
  }).listen(0, '127.0.0.1')
  await once(model, 'listening')
  t.after(() => { model.closeAllConnections(); model.close() })
  const { child, send, stopped } = await sidecar(t)
  assert.equal(await send('session'), null)
  const client = 'a'.repeat(48)
  const raw = JSON.stringify({ active: 'venue', companies: [{ id: 'venue', name: '活动', staff: [], tasks: [] }] })
  const binding = await send('workspace', { op: 'link', source: 'new', id: null, client, raw })
  assert.ok(binding.revision)
  let { token } = await send('session')
  const submit = (path, input) => send('open', { path, body: JSON.stringify(input), revision: token })
  const post = async (path, input) => {
    const part = await submit(path, input)
    assert.ok(part.done)
    const receipt = JSON.parse(Buffer.from(part.data, 'base64'))
    assert.equal(part.status, 200, receipt.error)
    return receipt
  }
  const { version } = await post(api.modelConnections, { op: 'list' })
  const destination = 'http://127.0.0.1:' + model.address().port
  const entry = { alias: '助手', model: 'demo', baseURL: destination + '/v1',
    key: 'sample-only', prices: [1, 3], protocol: 'anthropic' }
  const saved = await post(api.modelConnections, { op: 'save', approved: true, replace: false, version, entry })
  assert.ok(!JSON.stringify(saved).includes(entry.key))
  assert.equal(await submit(api.modelConnections, { op: 'list' }), null)
  token = (await send('session')).token
  const command = async (source, data) => (await post(api.agentRuntime, {
    version: 1, source, command: { company: 'venue', client: 'a'.repeat(48), ...data },
  })).receipt
  await command('duty', { action: 'limit', target: '', calls: 4, usd: null })
  await command('harness', { op: 'submit', id: 'one', owner: 'lin', goal: '核对', source: '', limit: 4,
    employees: [people[0]], engine: 'model', approved: true, grants: [],
    routes: [{ owner: 'lin', alias: entry.alias, model: entry.model, destination }] })
  for (let i = 0; !requests && i < 200; i++) await pause(10)
  assert.equal(requests, 1)
  const running = await send('activity', { op: 'poll' })
  assert.ok(running.running > 0)
  assert.equal(running.count, 0)
  assert.equal((await send('update', { action: 'status' })).phase, 'unavailable')
  const upgrade = await send('update', { action: 'install', binding })
  assert.equal(upgrade.active, true)
  assert.match(upgrade.error, /运行中/)
  const busy = await send('workspace', { op: 'backup', ...binding })
  assert.equal(busy.active, true)
  assert.match(busy.error, /运行中/)
  resume()
  let task
  for (let i = 0; i < 200; i++) {
    task = (await command('harness', { op: 'read' })).tasks[0]
    if (task?.phase === 'done') break
    await pause(10)
  }
  assert.equal(task.result, '完成核验')
  assert.equal(requests, 1)
  assert.equal((await command('duty', { action: 'sync' })).totals.used, 1)
  const notice = await send('activity', { op: 'poll' })
  assert.equal(notice.count, 1)
  assert.match(notice.notice, /^[0-9a-f-]{36}$/)
  assert.deepEqual(await send('activity', { op: 'poll' }), notice)
  const resolve = (company, token = notice.notice) => send('activity', { op: 'resolve', company, token })
  assert.deepEqual(await resolve('wrong'), { source: 'expired' })
  assert.deepEqual(await resolve('venue'), { source: 'harness', root: 'one', state: 'done' })
  const snapshot = await send('workspace', { op: 'backup', ...binding })
  assert.deepEqual(snapshot, { ok: true })
  const [set] = (await send('workspace', { op: 'status' })).sets
  assert.deepEqual(await send('workspace', { op: 'restore', id: binding.id, slot: set.slot }), { ok: true })
  assert.ok((await send('workspace', { op: 'link', id: binding.id, client, raw })).revision)
  token = (await send('session')).token
  const restored = (await command('harness', { op: 'read' })).tasks[0]
  assert.deepEqual(await resolve('venue'), { source: 'expired' })
  assert.equal((await send('activity', { op: 'poll' })).notice, null)
  assert.equal((await resolve('venue', 'latest')).root, 'one')
  await command('harness', { op: 'acceptDelivery', id: 'one', deliveryVersion: restored.deliveryVersion, approved: true })
  assert.equal((await send('activity', { op: 'poll' })).count, 0)
  assert.equal(restored.id, task.id)
  assert.equal(restored.result, task.result)
  assert.equal((await command('duty', { action: 'sync' })).totals.used, 1)
  assert.equal(requests, 1)
  child.stdin.end()
  assert.equal((await stopped)[0], 0)
})
