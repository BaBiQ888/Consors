import { test } from 'node:test'
import assert from 'node:assert/strict'
import { options } from '../backend/dist/bootstrap/services.js'
import { createHandler } from '../backend/dist/http/gateway.js'
import { api } from '../shared/dist/contracts/api.js'

const identity = { client: 'a'.repeat(48), company: 'shop' }
const sync = { version: 1, source: 'duty', command: { ...identity, action: 'sync' } }
const status = {
  version: 1,
  source: 'harness',
  command: { ...identity, op: 'workStatus', ifRevision: 'r1', limit: 2 },
}

function fixture(value, args = [], installed = true) {
  const { settings } = options(args, { CONSORS_RUNTIME_ENTRIES: value })
  const { origin, token } = settings
  const calls = []
  const duty = {
    request(data) {
      calls.push(data)
      if (data.id === 'io') throw Error('/private/path')
      if (data.id === 'invalid') throw Object.assign(Error('请核对编号'), { name: 'DutyError' })
      return { jobs: [], totals: { used: 1 } }
    },
  }
  const harness = {
    request(data, signal) {
      signal.throwIfAborted()
      calls.push(data)
      return { unchanged: true, revision: data.ifRevision }
    },
  }
  const handle = createHandler(
    settings,
    null,
    fetch,
    duty,
    undefined,
    installed ? harness : undefined,
  )
  const headers = {
    host: new URL(origin).host,
    origin,
    'Content-Type': 'application/json',
    'X-Consors': token,
  }
  async function page() {
    return (await handle(new Request(origin, { headers }))).json()
  }
  async function post(data, expected = 200, path = api.agentRuntime, more = {}) {
    const result = await handle(
      new Request(origin + path, {
        method: 'POST',
        headers: { ...headers, ...more },
        body: JSON.stringify(data),
      }),
    )
    assert.equal(result.status, expected)
    return result.json()
  }
  return { calls, post, page }
}

test('M80 · 逐入口协商，旧接口保持响应形状，状态查询保留版本与分页', async () => {
  const { page, post, calls } = fixture()
  assert.deepEqual((await page()).agentRuntime, ['duty', 'harness'])
  const old = await post(status.command, 200, api.harness)
  assert.deepEqual(await post(status), {
    version: 1,
    source: 'harness',
    action: 'workStatus',
    receipt: old,
  })
  assert.deepEqual(old, { unchanged: true, revision: 'r1' })
  assert.deepEqual((await post(sync)).receipt, await post(sync.command, 200, api.duty))
  assert.deepEqual(calls, [status.command, status.command, sync.command, sync.command])
  for (const source of ['harness', 'duty']) {
    const partial = fixture(source)
    assert.deepEqual((await partial.page()).agentRuntime, [source])
    await partial.post(status, source === status.source ? 200 : 404)
    await partial.post(sync, source === sync.source ? 200 : 404)
    assert.equal(partial.calls.length, 1)
    await partial.post(status.command, 200, api.harness)
    await partial.post(sync.command, 200, api.duty)
  }
})

test('M80 · 回退、不完整服务和同步站不提供 v1，错误配置在启动前拒绝', async () => {
  for (const server of [
    fixture('legacy'),
    fixture('duty', [], false),
    fixture(undefined, ['--cloud']),
  ]) {
    assert.equal((await server.page()).agentRuntime, undefined)
    await server.post(sync, 404)
    assert.deepEqual(server.calls, [])
  }
  for (const setting of ['other', 'duty,duty', 'duty,', 'legacy,harness'])
    assert.throws(() => fixture(setting), /CONSORS_RUNTIME_ENTRIES/)
})

test('M80 · 拒绝越权、歧义、错版及超出各自字节限制的命令，拒绝前无副作用', async () => {
  const { post, calls } = fixture()
  await post(sync, 403, api.agentRuntime, { 'X-Consors': 'other' })
  await post(sync, 403, api.agentRuntime, { origin: 'https://other.invalid' })
  for (const bad of [
    null,
    {},
    { ...sync, version: '1' },
    { ...sync, version: 2 },
    { ...sync, source: 'tools' },
    { ...sync, source: 'harness' },
    { ...status, source: 'duty' },
    { ...status, authorized: true },
    { ...sync, command: { ...sync.command, op: 'stop' } },
    { ...sync, command: { ...sync.command, client: 'invalid' } },
    { ...sync, command: { ...sync.command, view: 'history', action: 'submit' } },
    { ...status, command: { ...status.command, op: 'execute' } },
  ])
    await post(bad, 400)
  await post({ ...sync, command: { ...sync.command, text: '甲'.repeat(54000) } }, 413)
  await post({ ...status, command: { ...status.command, text: 'a'.repeat(1024 * 1024) } }, 413)
  assert.deepEqual(calls, [])
})

test('M80 · 值班输入错误保持可识别，存储失败隐藏路径且不自动重试', async () => {
  const { post, calls } = fixture()
  for (const [id, code] of [
    ['io', 500],
    ['invalid', 400],
  ]) {
    const command = { ...sync.command, id }
    const result = await post({ ...sync, command }, code)
    assert.deepEqual(result, await post(command, code, api.duty))
    assert.doesNotMatch(result.error, /private/)
  }
  assert.equal(calls.length, 4)
})
