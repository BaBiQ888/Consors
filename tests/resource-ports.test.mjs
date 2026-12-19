import assert from 'node:assert/strict'
import { test } from 'node:test'
import { openResourcePorts } from '../backend/dist/infrastructure/ports/index.js'

function fixture(t, adapters = {}) {
  let now = 100
  const ports = openResourcePorts({ clock: () => now, adapters })
  t.after(ports.close)
  const scope = (space, owner) => ports.scope({ space, owner })
  return {
    ports,
    a: scope('team:one', 'editor'),
    b: scope('team:one', 'writer'),
    other: scope('team', 'one:editor'),
    tick: (ms) => (now += ms),
  }
}

test('M79.5 缓存 · 公司与员工独立，替换失败保留旧值，过期后复用限额', async (t) => {
  const { a, b, other, tick } = fixture(t)
  const entry = { id: 'draft', value: '核对地点', ttlMs: 100 }
  await a.cache.put(entry)
  assert.equal(await b.cache.get(entry), undefined)
  assert.equal(await other.cache.get(entry), undefined)
  await assert.rejects(a.cache.put({ ...entry, ttlMs: 0 }), { code: 'invalid' })
  await assert.rejects(a.cache.put({ ...entry, value: '甲'.repeat(3000) }), { code: 'invalid' })
  const large = { value: 'x'.repeat(8192), ttlMs: 30 }
  for (let i = 0; i < 31; i++) await b.cache.put({ ...large, id: String(i) })
  await b.cache.put({ ...large, value: 'y', id: 'tail' })
  await assert.rejects(a.cache.put({ ...large, id: entry.id }), { code: 'capacity' })
  assert.equal(await a.cache.get(entry), entry.value)
  await other.cache.put({ ...large, id: entry.id })
  tick(30)
  await a.cache.put({ ...large, id: entry.id })
  tick(30)
  assert.equal(await a.cache.get(entry), undefined)
})

test('M79.5 硬上限 · 多空间写满后拒绝新条目，失效条目由下次写入回收', async (t) => {
  const { ports, a, tick } = fixture(t)
  for (let i = 0; i < 256; i++) {
    const { cache } = ports.scope({ space: String(i), owner: 'editor' })
    await cache.put({ id: 'ref', value: '', ttlMs: 5 })
  }
  const entry = { id: 'ref', value: 'text', ttlMs: 5 }
  await assert.rejects(a.cache.put(entry), { code: 'capacity' })
  tick(5)
  await a.cache.put(entry)
  assert.equal(await a.cache.remove(entry), true)
  assert.equal(await a.cache.remove(entry), false)
})

test('M79.5 唤醒 · 同人租约互斥，异人独立，重试拒绝旧令牌并保留终态', async (t) => {
  const { a, b, tick } = fixture(t)
  const event = { id: 'todo', revision: '1', ttlMs: 100 }
  const lease = { leaseMs: 20 }
  assert.equal(await a.queue.offer(event), 'queued')
  const first = await a.queue.claim(lease)
  assert.equal(await a.queue.offer(event), 'leased')
  await assert.rejects(a.queue.offer({ ...event, revision: '2' }), { code: 'conflict' })
  const second = { ...event, id: 'two' }
  await a.queue.offer(second)
  assert.equal(await a.queue.claim(lease), undefined)
  await b.queue.offer(event)
  const parallel = await b.queue.claim(lease)
  assert.equal(await a.queue.complete(parallel), false)
  assert.equal(await b.queue.complete(parallel), true)
  tick(20)
  const again = await a.queue.claim(lease)
  assert.equal(again.id, first.id)
  assert.notEqual(again.token, first.token)
  assert.equal(await a.queue.complete(first), false)
  assert.equal(await a.queue.complete(again), true)
  assert.equal(await a.queue.offer(event), 'done')
  const pending = await a.queue.claim(lease)
  assert.equal(pending.id, second.id)
  assert.equal(await a.queue.cancel({ ...second, revision: '2' }), false)
  assert.equal(await a.queue.cancel(second), true)
  assert.equal(await a.queue.complete(pending), false)
  assert.equal(await a.queue.offer(second), 'cancelled')
  tick(80)
  assert.equal(await a.queue.offer(event), 'queued')
})

test('M79.5 唤醒 · 同一消息最多领取三次，租约不超过原始有效期', async (t) => {
  const { a, tick } = fixture(t)
  const event = { id: 'resume', revision: '1', ttlMs: 40 }
  await a.queue.offer(event)
  for (let i = 0; i < 3; i++) {
    assert.equal((await a.queue.claim({ leaseMs: 10 })).id, event.id)
    tick(10)
  }
  assert.equal(await a.queue.claim({ leaseMs: 10 }), undefined)
  assert.equal(await a.queue.offer(event), 'expired')
  await a.queue.offer({ ...event, id: 'new', ttlMs: 5 })
  const lease = await a.queue.claim({ leaseMs: 10 })
  assert.equal(lease.until, 135)
  tick(5)
  assert.equal(await a.queue.complete(lease), false)
})

test('M79.5 检索 · 先按当前许可、身份、模型和维度过滤，仅返回排序后的编号与分数', async (t) => {
  const { a, b, tick } = fixture(t)
  const base = { model: 'v1', vector: [1, 0], ttlMs: 100 }
  await a.vectors.put({ ...base, id: 'hidden' })
  await b.vectors.put({ ...base, id: 'theirs' })
  await a.vectors.put({ ...base, id: 'mismatch', model: 'v2' })
  await a.vectors.put({ ...base, id: 'other', vector: [1] })
  await a.vectors.put({ ...base, id: 'top', vector: [3, 4] })
  await a.vectors.put({ ...base, id: 'bottom', vector: [-2, 0] })
  const allowed = ['theirs', 'mismatch', 'other', 'bottom', 'top', 'top']
  const query = { ...base, allowed, limit: 1 }
  assert.deepEqual(await a.vectors.search(query), [{ id: 'top', score: 0.6 }])
  assert.deepEqual(await a.vectors.search({ ...base, allowed: [] }), [])
  await assert.rejects(a.vectors.search(base), { code: 'invalid' })
  await assert.rejects(a.vectors.search({ ...query, limit: 11 }), { code: 'invalid' })
  await assert.rejects(a.vectors.search({ ...query, vector: [0] }), { code: 'invalid' })
  await a.vectors.remove({ id: 'top' })
  assert.deepEqual(await a.vectors.search(query), [{ id: 'bottom', score: -1 }])
  tick(100)
  assert.deepEqual(await a.vectors.search(query), [])
})

test('M79.5 对象 · 按字节去重，隔离不同范围和读写副本，检查配额及取消', async (t) => {
  const { a, b } = fixture(t)
  const bytes = Buffer.from([1, 2, 3])
  const input = { bytes, ttlMs: 50 }
  const id = await a.objects.put(input)
  assert.equal(await a.objects.put(input), id)
  assert.equal(await b.objects.get({ id }), undefined)
  bytes.fill(0)
  const read = await a.objects.get({ id })
  read.fill(4)
  assert.deepEqual([...(await a.objects.get({ id }))], [1, 2, 3])
  await assert.rejects(a.objects.put({ bytes: Buffer.alloc(262145), ttlMs: 1 }), {
    code: 'invalid',
  })
  await assert.rejects(a.objects.remove({ id, signal: AbortSignal.abort() }), {
    name: 'AbortError',
  })
  assert.equal(await a.objects.remove({ id }), true)
  assert.equal(await a.objects.get({ id }), undefined)
})

test('M79.5 适配器替换 · 固定身份，拒绝越权检索、被替换的内容和泄露内部错误', async (t) => {
  let observed
  const fake = {
    put() {},
    remove() {},
    close() {},
    get: () => Uint8Array.of(2),
    search(identity, query) {
      observed = { identity, owner: query.owner }
      query.allowed.push('unapproved')
      return [{ id: 'unapproved', score: 1 }]
    },
  }
  const { a } = fixture(t, { vectors: fake, objects: fake })
  const query = { model: 'v', vector: [1], allowed: ['ref'], owner: 'writer' }
  await assert.rejects(a.vectors.search(query), { code: 'unavailable' })
  assert.deepEqual(observed, {
    identity: { space: 'team:one', owner: 'editor' },
    owner: undefined,
  })
  await assert.rejects(a.objects.get({ id: '0'.repeat(64) }), { code: 'unavailable' })
  fake.search = () => {
    throw Error('private endpoint')
  }
  await assert.rejects(
    a.vectors.search(query),
    (error) => error.code === 'unavailable' && !error.message.includes('private'),
  )
  assert.throws(() => openResourcePorts({ adapters: { queue: {} } }), { code: 'invalid' })
})

test('M79.5 关闭 · 限制并发，通知替换服务并拒绝迟到响应，停机后旧引用失效', async (t) => {
  let closed = 0
  const fake = {
    put() {},
    remove() {},
    close() {
      closed++
    },
    get(_, { signal }) {
      return new Promise((resolve) => {
        signal.addEventListener('abort', () => resolve('late'), { once: true })
      })
    },
  }
  const { ports, a } = fixture(t, { cache: fake })
  const read = () => a.cache.get({ id: 'x', signal: new AbortController().signal })
  const pending = Array.from({ length: 32 }, read)
  await assert.rejects(read(), { code: 'capacity' })
  ports.close()
  ports.close()
  assert.equal(closed, 1)
  const results = await Promise.allSettled(pending)
  assert.ok(results.every((p) => p.status === 'rejected' && p.reason.name === 'AbortError'))
  await assert.rejects(read(), { code: 'closed' })
  assert.throws(() => ports.scope({ space: 'team', owner: 'x' }), { code: 'closed' })
})

test('M79.5 超时 · 适配器未响应时调用者退出，迟到操作在清理前仍占用名额', async (t) => {
  let release
  const stalled = new Promise((resolve) => {
    release = resolve
  })
  const cache = { put() {}, remove() {}, close() {}, get: () => stalled }
  const ports = openResourcePorts({ adapters: { cache }, timeoutMs: 10 })
  t.after(ports.close)
  const scope = ports.scope({ space: 'office', owner: 'reviewer' })
  const get = () => scope.cache.get({ id: 'version' })
  const waiting = Array.from({ length: 32 }, get)
  const results = await Promise.allSettled(waiting)
  assert.ok(results.every((p) => p.status === 'rejected' && p.reason.code === 'unavailable'))
  await assert.rejects(get(), { code: 'capacity' })
  release('value')
  await stalled
  assert.equal(await get(), 'value')
})
