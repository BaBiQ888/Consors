import { test } from 'node:test'
import assert from 'node:assert/strict'
import { workStatusReader } from '../backend/dist/modules/employees/application/work-status.js'
import { fixture, settings, key, people, call } from './work-order-fixture.mjs'

const query = { op: 'workStatus', limit: 1 }
function order(id) {
  return {
    op: 'submit',
    approved: true,
    engine: 'model',
    id,
    owner: 'lin',
    limit: 4,
    employees: people.slice(0, 1),
    source: '只在明确读取后才能使用的材料',
    goal: '核对营业时间',
    grants: [],
    routes: [
      {
        owner: 'lin',
        alias: settings.model,
        model: settings.model,
        destination: new URL(settings.endpoint).origin,
      },
    ],
    origin: { kind: 'chat', id: 'origin_417' },
  }
}

test('M76 来源不带来读权，重放不重复派工和记账，重启后仍定位同一工作单', async (t) => {
  const sent = []
  const f = fixture(t, async (_url, { body }) => {
    sent.push(body)
    return call('finish', { text: '受控交付内容' })
  })
  const data = order('one')
  f.ledger({ action: 'limit', target: '', calls: 5, usd: null })
  for (const change of [
    { approved: false },
    { engine: 'local' },
    { routes: [] },
    { origin: { ...data.origin, source: '夹带' } },
    { origin: { kind: 'anything', id: 'other' } },
  ])
    await assert.rejects(f.request({ ...data, ...change }))
  assert.equal(sent.length, 0)
  await f.request(data)
  await f.read((tasks) => tasks[0]?.phase === 'done')
  await f.request(data)
  await assert.rejects(
    f.request({ ...data, origin: { kind: 'meeting', id: 'origin_417' } }),
    /同编号/,
  )
  assert.equal(sent.length, 1)
  assert.doesNotMatch(sent[0], /origin_417|明确读取/)
  assert.equal(f.ledger().totals.used, 1)
  const first = await f.request(query)
  assert.equal(first.items.length, 1)
  assert.equal(first.more, false)
  assert.equal(first.items[0].source, 'harness')
  assert.equal(first.items[0].root, 'one')
  assert.deepEqual(first.items[0].origin, data.origin)
  assert.match(first.items[0].progress, /1 \/ 4/)
  assert.doesNotMatch(
    JSON.stringify(first),
    /核对营业时间|受控交付|明确读取|fixture|session|history|grants|routes/,
  )
  f.close()
  f.open()
  const after = await f.request(query)
  assert.deepEqual(after.items, first.items)
  assert.deepEqual((await f.request()).tasks[0].origin, data.origin)
  assert.equal(sent.length, 1)
})

test('M76 两库同编号都可达，翻页不能跨公司、身份、筛选条件、进程或版本', async (t) => {
  const f = fixture(t)
  f.ledger({ action: 'limit', target: '', calls: 0, usd: null })
  f.ledger({
    action: 'submit',
    ticket: {
      kind: 'private',
      id: 'shared',
      engine: 'model',
      target: 'source1',
      role: '编辑',
      prompt: '旧私聊正文',
      name: settings.model,
      source: { id: 'doc', name: '私有文件', text: '不应返回' },
      scope: { company: 'venue', owner: 'he', task: 'source1', source: 'doc' },
    },
  })
  await f.request({ ...order('shared'), engine: 'local', origin: undefined, routes: [], limit: 8 })
  await f.read((tasks) => tasks[0]?.phase === 'done')
  const page = await f.request(query)
  const cursor = page.nextCursor
  const second = await f.request({ ...query, cursor })
  assert.deepEqual(
    [page, second].map(({ items: [r] }) => [r.source, r.id, r.state]),
    [
      ['duty', 'shared', 'budget'],
      ['harness', 'shared', 'done'],
    ],
  )
  assert.equal(page.items[0].target, 'source1')
  assert.equal(second.nextCursor, null)
  assert.equal(second.revision, page.revision)
  assert.doesNotMatch(JSON.stringify(page), /旧私聊正文|私有文件|不应返回/)
  const { revision } = page
  assert.deepEqual(await f.request({ ...query, ifRevision: revision }), {
    version: 1,
    revision,
    unchanged: true,
  })
  for (const scope of [{ company: 'other' }, { client: 'c'.repeat(48) }, { owner: 'other' }]) {
    assert.deepEqual((await f.request({ ...query, ...scope, ifRevision: revision })).items, [])
    await assert.rejects(f.request({ ...query, cursor, ...scope }), /刷新/)
  }
  for (const opt of [
    { limit: 2 },
    { owner: 'he' },
    { cursor: cursor + 'a' },
    { cursor: cursor.slice(0, -1) + (cursor.endsWith('z') ? 'a' : 'z') },
    { ifRevision: revision },
  ])
    await assert.rejects(f.request({ ...query, cursor, ...opt }))
  assert.deepEqual((await f.request({ ...query, owner: 'lin' })).items, second.items)
  f.close()
  f.open()
  await assert.rejects(f.request({ ...query, cursor }), /刷新/)
  const next = await f.request(query)
  f.ledger({ action: 'stop', id: 'shared' })
  await assert.rejects(f.request({ ...query, cursor: next.nextCursor }), /刷新/)
})

test('M76 同时刻按编号和来源稳定归并，未变化不读列表，每个来源只取一条余量', (t) => {
  const seen = []
  function side(source, ids) {
    return {
      workStatusRevision: () => source,
      workStatus(...input) {
        const { limit, before } = input.at(-1)
        seen.push(limit)
        const items = ids
          .filter((id) => !before || id > before.id)
          .slice(0, limit)
          .map((id) => ({
            id,
            root: id,
            kind: source === 'harness' ? 'harness' : 'reply',
            status: 'done',
            updated: 9,
            owner: 'lin',
            text: '秘密',
          }))
        return { revision: source, items }
      },
    }
  }
  const read = workStatusReader(
    side('harness', ['A', 'Z', 'a', 'b']),
    side('duty', ['A', 'B', 'Z', 'a']),
  )
  let result = read(key, query)
  const unchanged = read(key, { ...query, ifRevision: result.revision })
  assert.equal(unchanged.unchanged, true)
  assert.deepEqual(seen, [2, 2])
  const rows = []
  for (let i = 0; i < 8; i++) {
    assert.equal(result.items.length, 1)
    rows.push(result.items[0].id + result.items[0].source[0])
    assert.doesNotMatch(JSON.stringify(result), /秘密/)
    if (!result.more) break
    result = read(key, { ...query, cursor: result.nextCursor })
  }
  assert.deepEqual(rows, ['Ad', 'Ah', 'Bd', 'Zd', 'Zh', 'ad', 'ah', 'bh'])
  assert.equal(result.more, false)
  assert.deepEqual(seen, Array(16).fill(2))
  const sample = Array.from({ length: 51 }, (_, i) => String(i + 10))
  const max = workStatusReader(side('harness', sample), side('duty', sample))(key, {
    ...query,
    limit: 50,
  })
  assert.equal(max.items.length, 50)
  assert.deepEqual(seen.slice(-2), [51, 51])
  t.diagnostic(
    '合成样本 JSON 字节数 · 50 条 ' +
      Buffer.byteLength(JSON.stringify(max)) +
      '，无变化 ' +
      Buffer.byteLength(JSON.stringify(unchanged)),
  )
})

test('M76 拒绝额外字段、非法筛选与读期间版本变化，无状态接口时不回退到全表', () => {
  const read = workStatusReader(
    { workStatusRevision: () => 1, workStatus: () => ({ revision: 2, items: [] }) },
    { workStatusRevision: () => 1, workStatus: () => ({ revision: 1, items: [] }) },
  )
  for (const filter of [
    { limit: 0 },
    { limit: 51 },
    { limit: '2' },
    { limit: 1.5 },
    { owner: '../' },
    { preview: true },
    { ifRevision: 1 },
    { ifRevision: 'wrong' },
  ])
    assert.throws(() => read(key, { ...query, ...filter }), /筛选/)
  assert.throws(() => read(key, query), /刷新/)
  assert.throws(() => workStatusReader({}, {})(key, query), /不支持/)
})
