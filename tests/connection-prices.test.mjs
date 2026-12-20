import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ModelConnections } from '../backend/dist/application/model-connections.js'
import { config } from '../backend/dist/providers/settings.js'
import { routeFor } from '../backend/dist/providers/model-routes.js'

const entries = [
  { alias: '主模型', model: 'chat', protocol: 'openai-responses', baseURL: 'https://example.invalid/tenant/v1',
    key: 'synthetic-credential', prices: null },
  { alias: '备用', model: 'chat', protocol: 'openai-chat', baseURL: 'http://localhost:11434/v1',
    key: '', prices: [2, 3] },
]
const signal = new AbortController().signal
function setup({ env = {}, restart = false } = {}) {
  let saved = structuredClone(entries)
  const store = {
    read: () => structuredClone(saved),
    save: next => { saved = structuredClone(next) },
  }
  const settings = config(env, true)
  const registry = new ModelConnections(settings, store, restart)
  const list = () => registry.request({ op: 'list' }, signal)
  const command = { op: 'prices', alias: entries[0].alias, approved: true, version: list().version, prices: [1, 1] }
  const run = (patch = {}, abort = signal) => registry.request({ ...command, ...patch }, abort)
  return { settings, store, list, run }
}

test('M33 单价 · 只改指定别名，保留密钥与完整请求地址，回执脱敏且旧授权失效', () => {
  const { settings, store, list, run } = setup()
  const before = list()
  const token = settings.token
  const original = routeFor(settings, entries[0].alias)
  assert.equal(before.priceUpdates, true)
  const receipt = run()
  assert.notEqual(receipt.version, before.version)
  assert.notEqual(settings.token, token)
  assert.equal(receipt.defaultAlias, entries[0].alias)
  assert.deepEqual(store.read(), [{ ...entries[0], prices: [1, 1] }, entries[1]])
  assert.deepEqual(routeFor(settings, entries[0].alias), { ...original, prices: [1, 1] })
  assert.equal(original.endpoint, entries[0].baseURL + '/responses')
  assert.equal(original.key, entries[0].key)
  assert.deepEqual(settings.prices, [1, 1])
  assert.deepEqual(receipt.connections[0], { ...before.connections[0], prices: [1, 1] })
  assert.doesNotMatch(JSON.stringify([before, receipt]), /synthetic-credential|tenant|\/responses/)
  assert.throws(() => run({ prices: null }), /已更新/)
  assert.deepEqual(list(), receipt)
  run({ version: receipt.version, alias: '备用', prices: null })
  assert.equal(routeFor(settings, '备用').prices, null)
  assert.deepEqual(settings.prices, [1, 1])
})

test('M33 单价 · 拒绝无确认、非法报价、别名越界、附带其他字段和已取消的请求', () => {
  const { settings, store, list, run } = setup({ env: { CONSORS_MODEL: '固定模型' } })
  const before = list()
  const token = settings.token
  store.save = () => assert.fail('校验失败时禁止写入')
  for (const patch of [
    { approved: false }, { version: 'old' }, { alias: '固定模型' }, { alias: 'chat' },
    { alias: '主模型 ' }, { alias: ['主模型'] }, { key: '' }, { model: 'other' },
    { baseURL: 'https://other.invalid' }, { protocol: 'anthropic' }, { entry: entries[1] },
  ]) assert.throws(() => run(patch), /配置|连接/)
  for (const prices of [undefined, [], [1], ['1', 1], [0, -1], [1, 100001], [1, Infinity], [NaN, 1], [0, 1, 2]])
    assert.throws(() => run({ prices }), /单价/)
  assert.throws(() => run({}, AbortSignal.abort()), { name: 'AbortError' })
  assert.deepEqual(list(), before)
  assert.equal(settings.token, token)
  assert.deepEqual(store.read(), entries)
})

test('M33 单价 · 写入失败不修改路由、版本或页面令牌', () => {
  const { settings, store, list, run } = setup()
  const before = list()
  const original = structuredClone(settings)
  store.save = () => { throw Error('写入失败') }
  assert.throws(() => run(), /写入失败/)
  assert.deepEqual(list(), before)
  assert.deepEqual(settings, original)
  assert.deepEqual(store.read(), entries)
})

test('M33 单价 · 独立进程保留原报价，重启后载入新单价', () => {
  const { settings, store, run } = setup({ restart: true })
  const token = settings.token
  const receipt = run({ prices: [0, 0.25] })
  assert.equal(receipt.restart, true)
  assert.equal(settings.token, token)
  assert.equal(routeFor(settings, '主模型').prices, null)
  const fresh = config({}, true)
  new ModelConnections(fresh, store, true)
  assert.deepEqual(routeFor(fresh, '主模型').prices, [0, 0.25])
  assert.equal(routeFor(fresh, '主模型').key, entries[0].key)
})
