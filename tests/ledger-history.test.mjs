import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { config, createHandler } from '../backend/dist/http/gateway.js'
import { openDuty } from '../backend/dist/modules/workforce/application/duty.js'
import { openLedger } from '../backend/dist/modules/workforce/persistence/ledger.js'
import { load } from './load.mjs'

const settings = config({ CONSORS_MODEL: 'test-model' })
const client = 'a'.repeat(48)
const company = 'office'
const space = createHash('sha256')
  .update(client + '|' + company)
  .digest('hex')
const request = (db, changes = {}) => db.request({ client, company, action: 'sync', ...changes })
const page = (db, params = {}) => request(db, { view: 'history', ...params })
const ids = ({ jobs }) => jobs.map((job) => job.id)
function seed(t, fill) {
  const dir = mkdtempSync(join(tmpdir(), 'consors-history-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const path = join(dir, 'ledger.sqlite')
  const ledger = openLedger(path)
  try {
    ledger.db.exec('BEGIN')
    fill(ledger)
    ledger.db.exec('COMMIT')
  } finally {
    ledger.close()
  }
  return path
}
function post(db) {
  const handler = createHandler(settings, '', fetch, db)
  return (changes = {}) =>
    handler(
      new Request(settings.origin + '/api/duty', {
        method: 'POST',
        headers: {
          host: new URL(settings.origin).host,
          origin: settings.origin,
          'content-type': 'application/json',
          'x-consors': settings.token,
        },
        body: JSON.stringify({ client, company, action: 'sync', view: 'history', ...changes }),
      }),
    )
}

test('M5 历史分页按公司和入队顺序定位，2 万条旧回执首屏只传 20 条摘要', async (t) => {
  const path = seed(t, (ledger) => {
    const plan = ledger.db
      .prepare(
        'EXPLAIN QUERY PLAN SELECT id,receipt FROM runs INDEXED BY duty_history WHERE space=? AND rowid<? ORDER BY rowid DESC LIMIT ?',
      )
      .all(space, 5000, 21)
      .map((row) => row.detail)
      .join(' ')
    assert.match(plan, /SEARCH runs USING INDEX duty_history.*rowid</)
    assert.doesNotMatch(plan, /TEMP B-TREE/)
    const receipt = {
      owner: 'editor',
      kind: 'private',
      target: 'project',
      engine: 'model',
      name: settings.model,
      status: 'done',
      updated: 101,
      created: 100,
      called: 100,
      estimate: null,
      actual: 0,
      usage: { input: 5, output: null, note: 'hidden usage' },
    }
    for (let i = 0; i < 20000; ++i)
      ledger.record(space, { ...receipt, id: 'r' + i, updated: i === 3 ? 1000 : 101 })
    ledger.record('other', { id: 'foreign', status: 'done', updated: 101 })
    const row = { ...receipt, id: 'newest', message: 'hidden message', profile: 'hidden profile' }
    ledger.record(space, row)
    ledger.finish(space, row, 'done', row.message, { body: 'hidden delivery' })
    t.diagnostic(plan)
  })
  const db = openDuty({ path, settings })
  t.after(() => db.close())
  const result = await post(db)()
  assert.equal(result.status, 200)
  const body = await result.text()
  const first = JSON.parse(body)
  assert.deepEqual(Object.keys(first).sort(), ['jobs', 'nextCursor'])
  assert.equal(first.jobs.length, 20)
  assert.deepEqual(ids(first).slice(0, 3), ['newest', 'r19999', 'r19998'])
  assert.equal(first.jobs[0].actual, 0)
  assert.equal(first.jobs[0].estimate, null)
  assert.deepEqual(Object.keys(first.jobs[0]).sort(), [
    'actual',
    'called',
    'estimate',
    'id',
    'kind',
    'owner',
    'reserved',
    'status',
    'target',
    'updated',
  ])
  assert.doesNotMatch(body, /hidden|foreign|result|checkpoint|ticket|binding|message|profile/)
  assert.ok(Buffer.byteLength(body) < 64 * 1024)
  t.diagnostic('2 万条历史及 1 条待收件，默认页 ' + Buffer.byteLength(body) + ' 字节')
  const second = page(db, { cursor: first.nextCursor, limit: 50 })
  assert.equal(second.jobs.length, 50)
  assert.equal(second.jobs[0].id, 'r19980')
  assert.equal(new Set([...ids(first), ...ids(second)]).size, 70)
})

test('M5 历史只读，拒绝写入与收件，翻页不改变整账版本或交付', async (t) => {
  const path = seed(t, (ledger) => {
    const row = { id: 'a', status: 'done', updated: 1, called: 1, reserveUSD: 3 }
    ledger.record(space, row)
    ledger.finish(space, row, 'done', '仅交付时读取', { text: '草稿' })
  })
  const db = openDuty({ path, settings })
  t.after(() => db.close())
  const http = post(db)
  const base = request(db, { since: '' })
  for (const changes of [
    { action: 'stop', id: 'b' },
    { action: 'bill', id: 'a', usd: 0 },
    { action: 'submit' },
    { pending: ['a'] },
    { ack: ['a'] },
    { ack: [] },
    { since: base.version },
    { delta: true },
    { limit: 0 },
    { limit: 51 },
    { limit: 1.5 },
    { limit: '1' },
    { limit: null },
  ]) {
    const res = await http(changes)
    assert.equal(res.status, 400, JSON.stringify(changes))
    assert.ok((await res.json()).error)
  }
  assert.deepEqual(ids(page(db)), ['a'])
  assert.deepEqual(request(db, { since: base.version }), { version: base.version, unchanged: true })
  const delivery = request(db, { view: 'receipt', pending: ['a'] }).jobs[0]
  assert.deepEqual(delivery.result, { text: '草稿' })
  assert.equal(delivery.actual, undefined)
})

test('M5 新入队与补账不干扰旧页，游标拒绝篡改、跨空间与重启重用', (t) => {
  const path = seed(t, (ledger) => {
    for (const id of ['a', 'b', 'c', 'd'])
      ledger.record(space, { id, status: 'done', called: 100, updated: 100, estimate: 5 })
  })
  let db = openDuty({ path, settings })
  t.after(() => db.close())
  const { nextCursor: cursor } = page(db, { limit: 2 })
  assert.ok(cursor && cursor.length <= 108)
  request(db, { action: 'stop', id: 'e' })
  request(db, { action: 'bill', id: 'a', usd: 0 })
  const older = page(db, { cursor, limit: 2 })
  assert.deepEqual(ids(older), ['b', 'a'])
  assert.equal(older.jobs[1].actual, 0)
  assert.equal(older.nextCursor, null)
  assert.deepEqual(ids(page(db)), ['e', 'd', 'c', 'b', 'a'])
  assert.deepEqual(Object.keys(page(db).jobs[0]).sort(), ['id', 'status', 'updated'])
  assert.deepEqual(page(db, { company: 'blank' }), { jobs: [], nextCursor: null })
  for (const bad of [cursor.replace(/^c/, 'b'), 'q'.repeat(109), false, '', null])
    assert.throws(() => page(db, { cursor: bad }), /历史游标已失效/)
  for (const other of [{ company: 'other' }, { client: 'c'.repeat(48) }]) {
    request(db, { ...other, action: 'stop', id: 'c' })
    assert.throws(() => page(db, { ...other, cursor }), /历史游标已失效/)
  }
  db.close()
  db = openDuty({ path, settings })
  assert.throws(() => page(db, { cursor }), /历史游标已失效/)
  assert.deepEqual(ids(page(db)), ['e', 'd', 'c', 'b', 'a'])
})

test('M5 最宽摘要满 50 条并包含游标时不超过 64 KiB', (t) => {
  const expected = []
  const path = seed(t, (ledger) => {
    for (let i = 0; i < 51; i++) {
      const id = String(i).padStart(64, 'x')
      expected.unshift(id)
      ledger.record(space, {
        id,
        status: 's'.repeat(64),
        owner: 'a'.repeat(64),
        target: 'b'.repeat(64),
        kind: 'k'.repeat(64),
        engine: 'model',
        name: '\u0001'.repeat(128),
        reserved: false,
        created: 1e15,
        updated: 1e15,
        called: 1e15,
        actual: Number.MAX_SAFE_INTEGER,
        estimate: Number.MAX_SAFE_INTEGER,
        reserveUSD: Number.MAX_SAFE_INTEGER,
        usage: { input: 1e14, output: 1e14 },
      })
    }
  })
  const db = openDuty({ path, settings })
  t.after(() => db.close())
  const first = page(db, { limit: 50 })
  assert.ok(Buffer.byteLength(JSON.stringify(first)) <= 64 * 1024)
  assert.equal(first.jobs.length, 50)
  assert.equal(first.nextCursor.length, 108)
  assert.doesNotMatch(JSON.stringify(first), /usage|engine|name|created/)
  const last = page(db, { limit: 50, cursor: first.nextCursor })
  assert.deepEqual([...ids(first), ...ids(last)], expected)
  assert.equal(last.nextCursor, null)
})

test('M29 更新团队回执不移出旧页，预留、调用、估价和实际补账均只计一次', async (t) => {
  const { makeCompany } = await load('shared/domain/office/model.ts')
  const { sampleText } = await load('shared/domain/platform/work.ts')
  const { teamTicket } = await load('shared/domain/platform/backgroundTeams.ts')
  const team = makeCompany('测试组', true)
  const [, lead, editor, designer] = team.staff
  const ticket = teamTicket(team, {
    lead: lead.id,
    pool: [editor.id, designer.id],
    goal: '核对行动与要点',
    engine: 'model',
    source: { id: 'notes', name: '选题.md', text: sampleText },
    authorized: true,
    allowSkills: false,
  })
  const gate = Promise.withResolvers()
  const response = Promise.withResolvers()
  let calls = 0
  const db = openDuty({
    path: ':memory:',
    settings,
    prices: [1, 1],
    sessions: {
      get: () => undefined,
      run: async (_, work) => {
        await gate.promise
        return work()
      },
    },
    transport: () => {
      calls++
      return response.promise
    },
  })
  t.after(() => {
    db.close()
    gate.resolve()
    response.resolve()
  })
  const send = (args = {}) => request(db, { company: team.id, ...args })
  async function until(read) {
    for (let i = 0; i < 300; ++i) {
      const value = read()
      if (value) return value
      await delay(5)
    }
    assert.fail('等待团队回执超时')
  }
  send({ action: 'limit', calls: 1, target: '', usd: null })
  send({ action: 'team', operation: 'create', ticket })
  const queued = await until(() => send().jobs.find((r) => r.status === 'queued'))
  assert.deepEqual(send().totals, { used: 0, held: 1, amount: queued.reserveUSD, unknown: 0 })
  send({ action: 'stop', id: 'marker' })
  const first = send({ view: 'history', limit: 1 })
  assert.deepEqual(ids(first), ['marker'])
  const older = () => send({ view: 'history', cursor: first.nextCursor })
  assert.deepEqual(ids(older()), [queued.id])
  gate.resolve()
  await until(() => calls)
  assert.equal(older().jobs[0].status, 'calling')
  assert.deepEqual(send().totals, { used: 1, held: 0, amount: queued.reserveUSD, unknown: 0 })
  response.resolve(
    Response.json({
      choices: [
        {
          message: {
            content: JSON.stringify({
              steps: [{ candidate: 1, task: '交稿', lines: [4], after: 0 }],
            }),
          },
        },
      ],
      usage: { prompt_tokens: 3, completion_tokens: 2 },
    }),
  )
  await until(() => older().jobs[0]?.status === 'done')
  assert.equal(calls, 1)
  assert.deepEqual(send().totals, { used: 1, held: 0, amount: 5, unknown: 0 })
  send({ action: 'bill', id: queued.id, usd: 0 })
  assert.equal(older().jobs[0].actual, 0)
  assert.deepEqual(send().totals, { used: 1, held: 0, amount: 0, unknown: 0 })
})
