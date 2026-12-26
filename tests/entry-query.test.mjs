import assert from 'node:assert/strict'
import { test } from 'node:test'
import { workOrders } from '../backend/dist/modules/employees/application/commands.js'
import { openEmployeeRepository } from '../backend/dist/modules/employees/application/recovery.js'
import { spaceOf } from '../backend/dist/modules/employees/application/sessions.js'
import { call, fixture, key, people, settings } from './work-order-fixture.mjs'

const [client, company] = JSON.parse(key)
const version = 'a'.repeat(64)
const origin = { kind: 'chat', id: 'workshop' }
const bound = { ...origin, version }
const entry = { op: 'entry', origin }
const submit = {
  op: 'submit',
  id: 'decision',
  owner: 'lin',
  approved: true,
  engine: 'model',
  origin: bound,
  goal: '核实开业时间',
  source: '只供核对的原文',
  employees: people.slice(0, 1),
  routes: [
    {
      owner: 'lin',
      alias: settings.model,
      model: settings.model,
      destination: new URL(settings.endpoint).origin,
    },
  ],
  grants: [],
  limit: 5,
}

const root = (id, extra = {}) => ({
  id,
  root: id,
  origin: bound,
  goal: '核对时间',
  result: '周五开放',
  owner: 'lin',
  source: '不传原文',
  engine: 'model',
  attempts: 2,
  phase: 'done',
  created: 1,
  updated: 2,
  limit: 8,
  usage: { input: 9, output: 5, unknown: 0 },
  history: [{ type: 'finish', text: '不传对话' }],
  ...extra,
})

function projection(t) {
  const db = openEmployeeRepository(':memory:')
  t.after(() => db.close())
  let reads = 0
  const request = workOrders({
    store: {
      ...db,
      read(scope) {
        reads++
        return db.read(scope)
      },
    },
    available: () => true,
    snapshot: assert.fail,
    runtime: { kick: assert.fail },
  })
  return {
    read: (fields = {}) => request({ ...entry, client, company, ...fields }),
    save: (...tasks) => db.write(key, { company, sessions: [], tasks }),
    db,
    reads: () => reads,
  }
}

test('M81 来源查询按公司、入口和指定编号隔离，最近八单有界，版本命中不读取正文', async (t) => {
  const p = projection(t)
  const jobs = Array.from({ length: 10 }, (_, i) => root('r' + i))
  p.save(...jobs, root('other', { origin: { ...bound, kind: 'private' } }))
  const page = await p.read()
  assert.equal(page.version, 1)
  assert.equal(page.more, true)
  assert.deepEqual(
    page.items.map((t) => t.id),
    jobs
      .slice(-8)
      .reverse()
      .map((t) => t.id),
  )
  assert.doesNotMatch(JSON.stringify(page), /不传原文|不传对话|other/)
  const ifRevision = page.revision
  p.db.sessionStore.advance(spaceOf(key), 'lin', 'reply', 'script')
  assert.deepEqual(await p.read({ ifRevision }), {
    version: 1,
    revision: ifRevision,
    unchanged: true,
  })
  for (const changes of [
    { company: 'other' },
    { client: 'b'.repeat(48) },
    { id: 'other' },
    { origin: { ...origin, kind: 'meeting' } },
    { origin: { ...origin, id: 'other' } },
  ]) {
    const other = await p.read({ ...changes, ifRevision })
    assert.notEqual(other.revision, ifRevision)
    assert.deepEqual(other.items, [])
  }
  assert.equal(p.reads(), 0)
  const single = await p.read({ id: 'r0', ifRevision })
  assert.deepEqual(
    single.items.map((t) => t.id),
    ['r0'],
  )
  assert.equal(single.more, false)
  p.db.remove(key)
  assert.deepEqual((await p.read({ ifRevision })).items, [])
  assert.equal(p.reads(), 0)
})

test('M81 分项待审批、待核账时只提示待办和累计用量，不能提前验收', async (t) => {
  const p = projection(t)
  const child = root('peer', {
    origin: undefined,
    owner: 'he',
    root: 'lead',
    parent: 'lead',
    goal: '不传分工',
    result: '不传同事答复',
    phase: 'approval',
    updated: 4,
    pending: { id: 'pending', name: 'mcp_lookup', args: { text: '不传参数' } },
  })
  p.save(root('lead'), child)
  const {
    items: [first],
    revision,
  } = await p.read()
  assert.equal(first.open, true)
  assert.equal(first.deliveryVersion, undefined)
  assert.equal(first.used, 4)
  assert.equal(first.limit, 8)
  assert.deepEqual(first.usage, { input: 18, output: 10, unknown: 0 })
  assert.deepEqual(first.attention, { id: 'peer', owner: 'he', phase: 'approval' })
  assert.match(first.next, /批准/)
  assert.doesNotMatch(JSON.stringify(first), /不传|mcp_lookup/)
  p.save(root('lead'), { ...child, phase: 'uncertain' })
  const {
    items: [next],
  } = await p.read({ ifRevision: revision })
  assert.equal(next.attention.phase, 'uncertain')
  assert.match(next.next, /核对/)
  assert.equal(next.deliveryVersion, undefined)
  p.save(root('lead'), { ...child, phase: 'stopped', pending: undefined })
  const {
    items: [done],
  } = await p.read()
  assert.equal(done.open, false)
  assert.equal(done.attention, undefined)
  assert.match(done.deliveryVersion, /^[a-f0-9]{64}$/)
})

test('M81 同会议不同议题独立，缺版本的旧转派和超长正文不提供入口采用凭证', async (t) => {
  const p = projection(t)
  const meeting = { kind: 'meeting', id: 'board' }
  const topic = { ...meeting, topic: 0 }
  p.save(
    root('old', { origin: meeting }),
    root('first', { origin: { ...topic, version }, result: '稿'.repeat(30000) }),
    root('second', { origin: { ...meeting, version, topic: 1 }, result: '稿'.repeat(30001) }),
  )
  const previous = await p.read({ origin: meeting })
  assert.deepEqual(
    previous.items.map((t) => t.id),
    ['old'],
  )
  assert.equal(previous.items[0].deliveryVersion, undefined)
  const one = await p.read({ origin: topic, ifRevision: previous.revision })
  assert.deepEqual(
    one.items.map((t) => t.id),
    ['first'],
  )
  assert.equal(one.items[0].result.length, 30000)
  assert.ok(one.items[0].deliveryVersion)
  const two = await p.read({ origin: { ...meeting, topic: 1 }, ifRevision: one.revision })
  assert.deepEqual(
    two.items.map((t) => t.id),
    ['second'],
  )
  assert.equal(two.items[0].truncated, true)
  assert.equal(two.items[0].result, '')
  assert.equal(two.items[0].deliveryVersion, undefined)
  for (const invalid of [
    { origin: bound },
    { origin: { ...origin, topic: 0 } },
    { origin: { ...meeting, topic: 4 } },
    { id: '../a' },
    { ifRevision: 5 },
    { source: 'extra' },
    { owner: 'lin' },
  ])
    await assert.rejects(p.read(invalid))
  assert.throws(() => p.save(root('bad', { origin: topic })))
})

test('M81 原入口提交和验收使用短回执，重启后仍可核对，不重发或重复扣费', async (t) => {
  let sent = 0
  const f = fixture(t, async () => {
    sent++
    return call('finish', { text: '周五开放' })
  })
  f.ledger({ action: 'limit', target: '', calls: 5, usd: null })
  const { id } = submit
  const receipt = { accepted: true, id }
  assert.deepEqual(await f.request(submit), receipt)
  const board = await f.read((tasks) => tasks[0]?.phase === 'done')
  const page = await f.request(entry)
  const [item] = page.items
  assert.equal(item.deliveryVersion, board.tasks[0].deliveryVersion)
  assert.equal(item.origin.version, version)
  assert.equal(item.result, '周五开放')
  const accept = { op: 'acceptDelivery', id, approved: true, deliveryVersion: item.deliveryVersion }
  await assert.rejects(f.request({ ...accept, deliveryVersion: '0'.repeat(64) }))
  assert.deepEqual(await f.request(accept), { ...receipt, deliveryVersion: item.deliveryVersion })
  f.close()
  f.open()
  const after = await f.request({ ...entry, ifRevision: page.revision })
  assert.equal(after.items[0].review.decision, 'accepted')
  assert.equal(after.items[0].deliveryVersion, item.deliveryVersion)
  assert.deepEqual(await f.request(submit), receipt)
  await assert.rejects(f.request({ ...submit, origin: { ...bound, version: 'b'.repeat(64) } }))
  assert.equal(sent, 1)
  assert.equal(f.ledger().totals.used, 1)
})

test('M81 停单精确匹配原工作、公司、议题和版本，撤回后排队决策不得发送', async (t) => {
  const f = fixture(t)
  const release = f.gate('lin')
  const topic = { kind: 'meeting', id: 'board', topic: 0 }
  const boundTopic = { ...topic, version }
  const { id } = submit
  const stop = { op: 'stop', id, origin: boundTopic }
  try {
    await assert.rejects(f.request({ ...submit, origin: topic }))
    await f.request({ ...submit, origin: boundTopic })
    for (const invalid of [
      { company: 'other' },
      { origin: topic },
      { origin: { ...boundTopic, topic: 1 } },
      { origin: { ...boundTopic, version: 'b'.repeat(64) } },
      { origin: bound },
    ])
      await assert.rejects(f.request({ ...stop, ...invalid }))
    assert.equal((await f.request({ ...entry, origin: topic })).items[0].phase, 'queued')
    assert.deepEqual(await f.request(stop), { accepted: true, id })
  } finally {
    await release()
  }
  const [item] = (await f.request({ ...entry, origin: topic })).items
  assert.equal(item.phase, 'stopped')
  assert.equal(item.open, false)
  assert.equal(f.ledger().totals.used, 0)
})

// The controlled model only sees this order's tool observations. Each source
// submits the same goal and uses the same authorized employee and tool set.
for (const kind of ['private', 'team', 'meeting', 'revision', 'chat', 'schedule']) {
  test('M81 ' + kind + ' · 充分证据交稿，缺失求助，矛盾先查证再求助', async (t) => {
    const seen = []
    const f = fixture(t, async (_, { body }) => {
      seen.push(body)
      const { history } = JSON.parse(JSON.parse(body).messages.at(-1).content)
      const last = history.at(-1)
      if (!last) return call('read_source')
      if (last.name === 'find' && last.text.includes('周六'))
        return call('help', { text: '两份日期冲突，请确认最终通知。' })
      if (!last.text.includes('周五')) return call('help', { text: '请补充日期。' })
      if (last.text.includes('周六')) return call('find', { query: '周六' })
      return call('finish', { text: '周五开放' })
    })
    f.ledger({ action: 'limit', target: '', calls: 10, usd: null })
    const scope = { kind, id: 'local_origin', ...(kind === 'meeting' ? { topic: 2 } : {}) }
    const samples = [
      ['enough', '通知：周五开放。', 'done', '周五开放', 2],
      ['missing', '通知：开放时间另行公布。', 'help', '请补充日期。', 2],
      [
        'conflict',
        '通知甲：周五开放。\n通知乙：周六开放。',
        'help',
        '两份日期冲突，请确认最终通知。',
        3,
      ],
    ]
    for (const [id, source, phase, text, turns] of samples) {
      const order = { ...submit, id, source, origin: { ...scope, version } }
      assert.deepEqual(await f.request(order), { accepted: true, id })
      const board = await f.read((tasks) => tasks.some((j) => j.id === id && j.phase === phase))
      const [row] = (await f.request({ op: 'entry', origin: scope, id })).items
      assert.equal(row.result, text)
      assert.equal(row.used, turns)
      assert.equal(row.open, false)
      assert.equal(row.phase, phase)
      assert.equal(!!row.deliveryVersion, phase === 'done')
      assert.equal(board.sessions.length, 1)
      assert.equal(board.tasks.find((j) => j.id === id).session, board.sessions[0].id)
      const status = (await f.request({ op: 'workStatus' })).items.find((j) => j.id === id)
      assert.equal(status.state, phase)
      assert.equal(status.origin.kind, kind)
      assert.equal(status.origin.id, scope.id)
      assert.match(status.progress, new RegExp('整单 ' + turns + ' / 5'))
    }
    assert.equal(f.ledger().totals.used, 7)
    assert.equal(seen.length, 7)
    assert.ok(seen.every((input) => !input.includes('local_origin') && !input.includes(version)))
    assert.ok(seen.at(-1).includes('周六'))
  })
}

test('M81 原入口只预览本单审批，确认和核账复核来源版本、根单和调用', async () => {
  const { board } = await import('../backend/dist/modules/employees/adapters/board.js')
  const pending = { id: 'pending', name: 'mcp_lookup', args: { text: '核对日期' } }
  const child = root('peer', { origin: undefined, root: 'lead', parent: 'lead', phase: 'approval', pending })
  const state = { company, sessions: [], employees: [], tasks: [
    root('lead'), child, root('other', { phase: 'approval', pending: { ...pending, id: 'outside' } }),
  ] }
  const calls = []
  const request = workOrders({
    store: { read: () => state },
    available: () => true,
    snapshot: (data) => board(data, { key, preview: (_, _task, p) => {
      assert.equal(p.id, pending.id)
      return { origin: 'https://example.invalid', label: '合成服务', tool: 'read' }
    } }),
    runtime: {
      confirm: (...args) => calls.push(args),
      stopMany: (_key, ids, fn) => { assert.deepEqual(ids, ['peer']); fn(state) },
    },
  })
  const read = { client, company, op: 'entryPending', id: 'lead', origin: bound }
  await assert.rejects(request({ ...read, origin: { ...bound, id: 'other' } }))
  const result = await request(read)
  assert.equal(result.pending.destination.tool, 'read')
  assert.equal(result.pending.args.text, '核对日期')
  assert.doesNotMatch(JSON.stringify(result), /不传|outside|source|history/)
  const decision = { ...read, op: 'confirm', root: 'lead', id: 'peer', call: pending.id, allow: false }
  await assert.rejects(request({ ...decision, origin: { ...bound, version: 'b'.repeat(64) } }))
  await assert.rejects(request({ ...decision, root: 'other' }))
  await assert.rejects(request({ ...decision, call: 'old' }))
  assert.deepEqual(await request(decision), { accepted: true, id: 'peer', call: 'pending' })
  assert.equal(calls.length, 1)
  child.phase = 'uncertain'
  const resolve = { ...decision, op: 'resolve', approved: true }
  await assert.rejects(request({ ...resolve, approved: false }))
  assert.equal((await request(resolve)).accepted, true)
  assert.equal(child.phase, 'stopped')
  await assert.rejects(request(resolve))
})
