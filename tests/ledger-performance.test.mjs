import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { config, createHandler } from '../backend/dist/http/gateway.js'
import { openLedger } from '../backend/dist/modules/workforce/persistence/ledger.js'
import { openDuty } from '../backend/dist/modules/workforce/application/duty.js'
import { totals } from '../backend/dist/modules/workforce/domain/budget.js'
import { load } from './load.mjs'

const settings = config({ CONSORS_MODEL: 'test-model' })
const client = 'b'.repeat(48)
const company = 'studio'
const space = createHash('sha256')
  .update(client + '|' + company)
  .digest('hex')
const sync = (db, fields) => db.request({ client, company, action: 'sync', ...fields })
const ticket = (id) => ({
  id,
  kind: 'private',
  engine: 'model',
  name: settings.model,
  target: 'task' + id,
  role: '编辑',
  prompt: '整理记录',
  source: { id: 'doc', name: '记录.md', text: '本次票据的内容' },
  scope: { company, owner: 'editor', source: 'doc', task: 'task' + id },
})
function database(t) {
  const dir = mkdtempSync(join(tmpdir(), 'consors-ledger-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return join(dir, 'office.sqlite')
}
const explain = (db, query) =>
  db
    .prepare('EXPLAIN QUERY PLAN ' + query)
    .all()
    .map((x) => x.detail)
    .join(' / ')

test('旧账本 · 2 万条历史的预算、队首、结果与轮询响应', async (t) => {
  const path = database(t)
  const old = new DatabaseSync(path)
  const queue = `SELECT * FROM runs
    WHERE ticket IS NOT NULL AND json_extract(receipt,'$.status')='queued'
      AND space || ':' || COALESCE(json_extract(receipt,
        CASE WHEN checkpoint IS NULL THEN '$.owner' ELSE '$.designer' END), '')
        NOT IN (SELECT value FROM json_each(?))
    ORDER BY rowid LIMIT 1`
  const history = 'SELECT receipt FROM runs WHERE space=? ORDER BY rowid DESC'
  old.exec(`CREATE TABLE runs (space TEXT, id TEXT, receipt TEXT NOT NULL, ticket TEXT,
    checkpoint TEXT, result TEXT, binding TEXT, PRIMARY KEY(space,id));
    CREATE TABLE limits (space TEXT, target TEXT, value TEXT, PRIMARY KEY(space,target));
    BEGIN`)
  const insert = old.prepare('INSERT INTO runs(space,id,receipt) VALUES (?,?,?)')
  const count = 20000
  for (let i = 0; i < count; i++) {
    const r = {
      id: 'r' + i,
      target: 'p' + (i % 50),
      owner: 'editor',
      kind: 'private',
      status: 'done',
      called: i + 1,
      reserveUSD: 8,
      estimate: 7,
      updated: i,
    }
    insert.run(space, r.id, JSON.stringify(r))
  }
  old
    .prepare('INSERT INTO limits VALUES (?,?,?)')
    .run(space, '', JSON.stringify({ calls: count, usd: null }))
  old.exec('COMMIT')
  t.diagnostic('迁移前 ' + explain(old, queue) + ' / ' + explain(old, history))
  old.close()

  const ledger = openLedger(path)
  try {
    const budget = 'SELECT used,held,amount,unknown FROM duty_budget WHERE space=? AND target=?'
    const deliveries =
      'SELECT id FROM runs INDEXED BY duty_delivery WHERE space=? AND result IS NOT NULL'
    const changed = `SELECT receipt FROM runs INDEXED BY duty_updated
      WHERE space=? AND json_extract(receipt,'$.updated') IN (SELECT value FROM json_each(?))
      ORDER BY json_extract(receipt,'$.updated') DESC, rowid DESC LIMIT 257`
    const plans = [queue, history, budget, deliveries, changed].map((q) => explain(ledger.db, q))
    t.diagnostic('迁移后 ' + plans.join(' / '))
    assert.match(plans[0], /duty_queue/)
    assert.match(plans[1], /duty_history/)
    assert.doesNotMatch(plans[1], /TEMP B-TREE/)
    assert.match(plans[2], /PRIMARY KEY/)
    assert.match(plans[3], /duty_delivery/)
    assert.match(plans[4], /duty_updated/)
    assert.doesNotMatch(plans[4], /TEMP B-TREE/)
    assert.deepEqual(ledger.totals(space), { used: count, held: 0, amount: count * 7, unknown: 0 })
    assert.equal(ledger.totals(space, 'p1').used, count / 50)
    assert.equal(ledger.limitFor(space, '').calls, count)
    assert.equal(ledger.db.prepare('PRAGMA foreign_keys').get().foreign_keys, 1)
    assert.deepEqual(ledger.db.prepare('PRAGMA foreign_key_check').all(), [])
  } finally {
    ledger.close()
  }

  const duty = openDuty({ path, settings })
  t.after(() => duty.close())
  assert.throws(
    () =>
      duty.beginTurn({
        client,
        company,
        root: 'p1',
        owner: 'editor',
        call: 1,
        alias: settings.model,
        bytes: 10,
      }),
    /公司调用额度已用完/,
  )
  const handler = createHandler(settings, '', fetch, duty)
  const post = async (since, delta, command = {}) => {
    const response = await handler(
      new Request(settings.origin + '/api/duty', {
        method: 'POST',
        headers: {
          host: new URL(settings.origin).host,
          origin: settings.origin,
          'content-type': 'application/json',
          'x-consors': settings.token,
        },
        body: JSON.stringify({ client, company, action: 'sync', since, delta, ...command }),
      }),
    )
    assert.equal(response.status, 200)
    return response.text()
  }
  const legacy = await post()
  assert.equal(JSON.parse(legacy).version, undefined)
  const initial = JSON.parse(await post(''))
  assert.equal(initial.jobs.length, count)
  assert.equal(initial.jobs[0].id, 'r19999')
  const compact = await post(initial.version)
  assert.deepEqual(JSON.parse(compact), { unchanged: true, version: initial.version })
  assert.ok(Buffer.byteLength(compact) < 128)
  const before = global.gc && (global.gc(), process.memoryUsage().heapUsed)
  for (let i = 0; i < 10000; i++) {
    if (!sync(duty, { since: initial.version, delta: true }).unchanged)
      assert.fail('unchanged sync returned history')
  }
  if (before) {
    global.gc()
    t.diagnostic(
      '1 万次未变化同步 GC 后堆差值 ' + (process.memoryUsage().heapUsed - before) + ' 字节',
    )
  }
  sync(duty, { action: 'bill', id: 'r1', usd: 33 })
  const changed = await post(initial.version, true)
  const delta = JSON.parse(changed)
  assert.equal(delta.deltaFrom, initial.version)
  assert.equal(delta.jobs.length, 1)
  assert.equal(delta.jobs[0].actual, 33)
  assert.equal(delta.totals.amount, count * 7 + 26)
  assert.equal(JSON.parse(await post(initial.version)).jobs.length, count)
  assert.ok(Buffer.byteLength(changed) < 1024)
  const billed = await post(delta.version, true, { action: 'bill', id: 'r2', usd: 33 })
  assert.equal(JSON.parse(billed).deltaFrom, delta.version)
  assert.equal(JSON.parse(billed).jobs.length, 1)
  assert.equal(JSON.parse(billed).totals.amount, count * 7 + 52)
  assert.ok(Buffer.byteLength(billed) < 1024)
  const one = await post(undefined, undefined, { view: 'receipt', pending: ['r2'] })
  assert.deepEqual(JSON.parse(one), { jobs: JSON.parse(billed).jobs })
  assert.ok(Buffer.byteLength(one) < 512)
  t.diagnostic(
    '同一 /api/duty 响应体，旧协议 ' +
      Buffer.byteLength(legacy) +
      ' 字节，未变更 ' +
      Buffer.byteLength(compact) +
      ' 字节，变更一笔 ' +
      Buffer.byteLength(changed) +
      ' 字节，补账命令回包 ' +
      Buffer.byteLength(billed) +
      ' 字节，单票轮询 ' +
      Buffer.byteLength(one) +
      ' 字节',
  )
})

test('增量写入 · 当前版本也必须执行命令，过期或待收件变化时恢复完整账本', (t) => {
  const path = database(t)
  const old = openLedger(path)
  old.record(space, { id: 'archive', target: 'before', status: 'done', updated: 1 })
  old.close()
  const duty = openDuty({ path, settings, transport: () => assert.fail('不能调用模型') })
  t.after(() => duty.close())
  let version = sync(duty, { since: '' }).version
  function write(command) {
    const reply = sync(duty, { ...command, since: version, delta: true })
    assert.equal(reply.deltaFrom, version)
    assert.ok(!reply.jobs.some((j) => j.id === 'archive'))
    version = reply.version
    return reply
  }
  const submit = { action: 'submit', ticket: ticket('initial') }
  const initial = write(submit)
  assert.equal(initial.jobs[0].status, 'budget')
  const duplicate = write(submit)
  assert.equal(duplicate.version, initial.version)
  assert.deepEqual(duplicate.jobs, [])
  const limit = { action: 'limit', target: '', calls: 10, usd: null }
  const cap = write(limit)
  assert.equal(cap.limits[''].calls, 10)
  assert.deepEqual(cap.jobs, [])
  const queued = write({ action: 'resume', id: 'initial' })
  assert.equal(queued.jobs[0].status, 'queued')
  assert.equal(queued.totals.held, 1)
  const stopped = write({ action: 'stop', id: 'initial' })
  assert.equal(stopped.jobs[0].status, 'cancelled')
  assert.equal(stopped.totals.held, 0)
  for (const opts of [
    { pending: ['initial'] },
    { since: 'invalid' },
    { ack: ['initial'] },
    { delta: false },
  ]) {
    const full = sync(duty, { ...limit, since: version, delta: true, ...opts })
    assert.equal(full.deltaFrom, undefined)
    assert.equal(full.jobs.length, 2)
    version = sync(duty, { since: '' }).version
  }
})

test('单票 · 投递只读指定工作，拒绝错单，不查看或确认同号团队交付', (t) => {
  const path = database(t)
  openDuty({ path, settings }).close()
  const old = openLedger(path)
  old.record(space, { id: 'secret', target: 'other', status: 'done', updated: 1 })
  old.record(space, { id: 'speech', target: 'meeting', status: 'done', updated: 2 })
  old.db
    .prepare('UPDATE runs SET result=? WHERE space=? AND id=?')
    .run('{"output":{"body":"本轮发言"}}', space, 'speech')
  old.db
    .prepare('INSERT INTO team_runs(space,id,delivery) VALUES(?,?,?)')
    .run(space, 'speech', JSON.stringify({ company, run: { id: 'speech' } }))
  old.close()
  const duty = openDuty({ path, settings })
  t.after(() => duty.close())
  const request = (data) => sync(duty, { view: 'receipt', ...data })
  const pending = ['speech']
  const one = request({ pending })
  assert.deepEqual(Object.keys(one), ['jobs'])
  assert.equal(one.jobs.length, 1)
  assert.equal(one.jobs[0].result.output.body, '本轮发言')
  assert.deepEqual(request({ company: 'other', pending }), { jobs: [] })
  assert.throws(() => request({ pending, ack: ['speech'] }))
  assert.throws(() => request({ action: 'submit', ticket: ticket('unrelated'), pending }))
  assert.throws(() => request({ action: 'stop', id: 'unrelated', ack: pending }))
  assert.throws(() => request({ action: 'limit', target: '', calls: 5, usd: null, pending }))
  assert.equal(sync(duty).jobs.length, 2)
  assert.deepEqual(request({ ack: pending }), { jobs: [] })
  assert.equal(request({ pending }).jobs[0].result, undefined)
  assert.equal(sync(duty).teamDeliveries[0].run.id, 'speech')
  const next = request({ action: 'submit', ticket: ticket('next'), pending: ['next'] })
  assert.equal(next.jobs[0].status, 'budget')
  assert.deepEqual(request({ action: 'stop', id: 'next', ack: ['next'] }), { jobs: [] })
  assert.equal(request({ pending: ['next'] }).jobs[0].status, 'cancelled')
})

test('预算 · 业务算法与 SQLite 一致，覆盖预留、未知账单、实际零元、团队替换和回滚', (t) => {
  const ledger = openLedger(':memory:')
  t.after(() => ledger.close())
  const check = () => {
    const rows = ledger.list(space)
    assert.deepEqual(ledger.totals(space), totals(rows))
    for (const target of ['p', 'q'])
      assert.deepEqual(
        ledger.totals(space, target),
        totals(rows.filter((r) => r.target === target)),
      )
  }
  const r = { id: 'r', target: 'p', reserved: true, reserveUSD: 42 }
  ledger.record(space, r)
  ledger.record(space, { id: 'stop', status: 'cancelled' })
  ledger.record(space, { id: 'unknown', target: 'p', called: 12 })
  ledger.record('other', { id: 'r', target: 'p', called: 12, estimate: 111 })
  check()
  ledger.update(space, { ...r, called: 2, reserved: false, estimate: 7, actual: 0 })
  check()
  ledger.db
    .prepare('INSERT OR REPLACE INTO runs(space,id,receipt) VALUES(?,?,?)')
    .run(space, 'r', JSON.stringify({ ...r, target: 'q', reserved: false, called: 2, estimate: 8 }))
  check()
  const before = ledger.totals(space)
  ledger.db.exec('BEGIN')
  ledger.db.prepare('DELETE FROM runs WHERE space=?').run(space)
  check()
  ledger.db.exec('ROLLBACK')
  assert.deepEqual(ledger.totals(space), before)
  check()
  ledger.update(space, { id: 'unknown', target: 'p', called: 12, actual: 9 })
  check()
  assert.equal(ledger.totals(space).unknown, 0)
})

test('调度 · 跳过同公司忙碌员工，检查点按设计师判断，分批恢复不漏行', (t) => {
  const ledger = openLedger(':memory:')
  t.after(() => ledger.close())
  const task = { status: 'queued', owner: 'writer', designer: 'artist', id: 'first' }
  ledger.store(space, task, {}, 'binding')
  ledger.store('other', task, {}, 'binding')
  ledger.store(space, { ...task, id: 'second', owner: 'reviewer' }, {}, 'binding')
  const excluded = [{ space, owner: 'writer' }]
  assert.equal(ledger.next(excluded).space, 'other')
  ledger.checkpoint(space, task, { text: 'draft' })
  assert.equal(ledger.next(excluded).space, space)
  assert.equal(
    ledger.next([
      { space, owner: 'artist' },
      { space: 'other', owner: 'writer' },
    ]).id,
    'second',
  )
  for (let i = 0; i < 260; i++) ledger.store(space, { ...task, id: 'row' + i }, {}, 'binding')
  let recovered = 0
  for (const row of ledger.pending()) {
    if (row.checkpoint) assert.equal(row.checkpoint, 1)
    ledger.finish(row.space, JSON.parse(row.receipt), 'cancelled', 'stopped')
    recovered++
  }
  assert.equal(recovered, 263)
  assert.equal(ledger.next(), undefined)
})

test('同步版本 · pending、账单、停止、团队交付、排期与确认变化强制重读，隔离公司与重启', (t) => {
  const path = database(t)
  openDuty({ path, settings }).close()
  const seed = openLedger(path)
  seed.record(space, { id: 'r', target: 'p', status: 'done', called: 11, updated:12, estimate: 7 })
  seed.db
    .prepare('UPDATE runs SET result=? WHERE space=? AND id=?')
    .run('{"output":"ok"}', space, 'r')
  seed.db
    .prepare('INSERT INTO team_runs(space,id,delivery) VALUES(?,?,?)')
    .run(space, 'team', JSON.stringify({ company, run: { id: 'team' } }))
  seed.close()
  let duty = openDuty({ path, settings })
  t.after(() => duty.close())
  const first = sync(duty, { since: '' })
  assert.equal(first.jobs[0].result, undefined)
  assert.equal(first.teamDeliveries[0].run.id, 'team')
  sync(duty, { company: 'other', action: 'stop', id: 'r' })
  assert.equal(sync(duty, { since: first.version }).unchanged, true)
  assert.equal(sync(duty, { company: 'other', since: first.version }).jobs[0].status, 'cancelled')
  const delivered = sync(duty, { since: first.version, pending: ['r'], delta: true })
  assert.equal(delivered.deltaFrom, undefined)
  assert.deepEqual(delivered.jobs[0].result, { output: 'ok' })
  sync(duty, { action: 'limit', target: 'p', calls: 2, usd: null })
  const resent = sync(duty, { since: delivered.version, pending: ['r'], delta: true })
  assert.equal(resent.deltaFrom, delivered.version)
  assert.deepEqual(resent.jobs[0].result, { output: 'ok' })
  assert.equal(resent.teamDeliveries[0].run.id, 'team')
  const acked = sync(duty, {
    since: resent.version,
    pending: ['r'],
    ack: ['r', 'team'],
    delta: true,
  })
  assert.equal(acked.deltaFrom, undefined)
  assert.equal(acked.teamDeliveries, undefined)
  assert.equal(acked.jobs[0].result, undefined)
  assert.notEqual(acked.version, delivered.version)
  const before = sync(duty, { since: '' })
  sync(duty, { action: 'bill', id: 'r', usd: 0 })
  const billed = sync(duty, { since: before.version })
  assert.equal(billed.totals.amount, 0)
  sync(duty, { action: 'limit', target: 'p', calls: 3, usd: 0 })
  const limited = sync(duty, { since: billed.version })
  assert.equal(limited.limits.p.calls, 3)
  sync(duty, { action: 'schedule', id: 'daily', operation: 'revoke' })
  const revoked = sync(duty, { since: limited.version })
  assert.notEqual(revoked.version, limited.version)
  sync(duty, { action: 'team', id: 'otherteam', operation: 'stop' })
  const stopped = sync(duty, { since: revoked.version })
  assert.notEqual(stopped.version, revoked.version)
  sync(duty, { action: 'stop', id: 'unused' })
  assert.equal(sync(duty, { since: stopped.version }).jobs[0].status, 'cancelled')
  duty.close()
  duty = openDuty({ path, settings })
  const restarted = sync(duty, { since: first.version })
  assert.ok(restarted.version)
  assert.notEqual(restarted.version, first.version)
  assert.deepEqual(restarted.totals, billed.totals)
})

test('浏览器 · 未变化时不重存或读取全档，写入失败不会缓存版本或提前确认', async (t) => {
  const { DutyClient } = await load('frontend/modules/platform/application/duty.ts')
  const path = database(t)
  const seed = openLedger(path)
  for (const [id, updated] of [
    ['a', 1],
    ['b', 1],
    ['c', 2],
  ])
    seed.record(space, { id, target: 'p', called: 1, updated, status: 'done', estimate: 1 })
  seed.close()
  const duty = openDuty({ path, settings })
  t.after(() => duty.close())
  const calls = []
  const responses = []
  let beforeReply
  const errors = []
  let reads = 0,
    saves = 0,
    fail = true
  let local = null
  let data = { active: company, companies: [{ id: company, name: '公司' }] }
  const store = {
    read: () => data,
    notify: () => {},
    save(next) {
      saves++
      if (fail) throw Error('quota')
      data = next
    },
  }
  const globals = {
    document: { querySelector: () => ({ dataset: { token: 'test' } }) },
    localStorage: {
      getItem(key) {
        if (key === 'consors:duty:v1') return client
        reads++
        return local
      },
    },
    fetch: async (_url, options) => {
      const body = JSON.parse(options.body)
      calls.push(body)
      const response = duty.request(body)
      responses.push(response)
      const hook = beforeReply
      beforeReply = undefined
      if (hook) await hook()
      return Response.json(response)
    },
  }
  for (const [key, value] of Object.entries(globals)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis, key, { configurable: true, value })
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, key, previous)
      else delete globalThis[key]
    })
  }
  const session = new DutyClient(store, (message) => {
    if (message) errors.push(message)
  })
  const poll = () => session.request(company, { action: 'sync' })
  assert.equal(await poll(), false)
  fail = false
  assert.equal(await poll(), true)
  assert.equal(calls[1].since, '')
  assert.equal(data.companies[0].duty.ledger.version, undefined)
  assert.equal(await poll(), true)
  assert.ok(calls[2].since)
  assert.equal(saves, 2)
  assert.equal(reads, 0)
  data = structuredClone(data)
  assert.equal(await poll(), true)
  assert.equal(calls.at(-1).since, '')
  data.companies[0].duty.ack.push('r')
  assert.equal(await poll(), true)
  assert.deepEqual(calls.at(-1).ack, [])
  local = JSON.stringify(data)
  assert.equal(await poll(), true)
  assert.deepEqual(calls.at(-1).ack, ['r'])
  assert.deepEqual(data.companies[0].duty.ack, [])
  assert.equal(errors.length, 1)
  const bill = (usd) => sync(duty, { action: 'bill', id: 'a', usd })
  const jobs = () => data.companies[0].duty.ledger.jobs
  const exact = () => assert.deepEqual(jobs(), sync(duty).jobs)
  bill(7)
  assert.equal(await poll(), true)
  assert.deepEqual(
    responses.at(-1).jobs.map((x) => x.id),
    ['b', 'a'],
  )
  assert.equal(responses.at(-1).deltaFrom, calls.at(-1).since)
  assert.ok(responses.at(-1).deltaFrom)
  exact()
  bill(8)
  beforeReply = () => {
    data = structuredClone(data)
  }
  assert.equal(await poll(), true)
  assert.ok(responses.at(-2).deltaFrom)
  assert.equal(calls.at(-1).since, '')
  exact()
  bill(9)
  let release
  beforeReply = () =>
    new Promise((resolve) => {
      release = resolve
    })
  const late = poll()
  bill(10)
  assert.equal(await poll(), true)
  release()
  assert.equal(await late, true)
  exact()
  const untouched = jobs().find((job) => job.id === 'c')
  const sibling = { id: 'sibling' }
  data.companies.push(sibling)
  const write = (usd) => session.request(company, { action: 'bill', id: 'a', usd })
  const previous = jobs()
  assert.equal(await write(11), true)
  assert.equal(calls.at(-1).delta, true)
  assert.ok(responses.at(-1).deltaFrom)
  assert.equal(jobs().find((job) => job.id === 'c'), untouched)
  assert.equal(data.companies[1], sibling)
  assert.equal(previous.find((job) => job.id === 'a').actual, 10)
  exact()
  const baseline = jobs()
  assert.equal(await session.request(company, {
    action: 'limit', target: '', calls: 7, usd: null,
  }), true)
  assert.equal(jobs(), baseline)
  assert.equal(data.companies[0].duty.ledger.limits[''].calls, 7)
  beforeReply = () => {
    data = structuredClone(data)
  }
  const offset = calls.length
  assert.equal(await write(12), true)
  assert.deepEqual(calls.slice(offset).map((cmd) => cmd.action), ['bill', 'sync'])
  assert.equal(calls.at(-1).since, '')
  exact()
  const { interactiveDuty } = await load('frontend/infrastructure/transport/employees.ts')
  const projected = await interactiveDuty(
    client,
    company,
    { action: 'sync', pending: ['a'] },
    new AbortController().signal,
  )
  assert.equal(calls.at(-1).view, 'receipt')
  assert.equal(projected.jobs.length, 1)
  assert.equal(projected.jobs[0].actual, 12)
})

test('增量边界 · 事务回滚、并列过多、变更溢出或丢失时拒绝部分历史', (t) => {
  const path = database(t)
  openDuty({ path, settings }).close()
  const ledger = openLedger(path)
  t.after(() => ledger.close())
  const watch = ledger.observe()
  const change = (base) => watch.changed(space, base, watch.revision(space), new Set(), new Set())
  ledger.db.exec('BEGIN')
  ledger.record(space, { id: 'temporary', updated: 1 })
  ledger.db.exec('ROLLBACK')
  assert.equal(watch.revision(space), 0)
  for (let i = 0; i < 257; i++) ledger.record(space, { id: 'r' + i, updated: 1 })
  assert.equal(change(256), undefined)
  const before = watch.revision(space)
  ledger.update(space, { id: 'r1', updated: 2 })
  assert.deepEqual(change(before), [{ id: 'r1', updated: 2 }])
  for (let i = 0; i < 513; i++) ledger.record('other', { id: 'r' + i, updated: i })
  assert.equal(ledger.db.prepare('SELECT count(*) AS n FROM duty_changes').get().n, 512)
  assert.equal(change(before), undefined)
  const at = watch.revision(space)
  ledger.db.prepare('DELETE FROM runs WHERE space=? AND id=?').run(space, 'r1')
  assert.equal(change(at), undefined)
})
