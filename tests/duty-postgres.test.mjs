import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { setImmediate as anotherTurn } from 'node:timers/promises'
import { config } from '../backend/dist/providers/settings.js'
import { openDuty } from '../backend/dist/modules/workforce/application/duty.js'
import { openLedger } from '../backend/dist/modules/workforce/persistence/ledger.js'
import { totals } from '../backend/dist/modules/workforce/domain/budget.js'

const scope = { client: '3'.repeat(48), company: 'workshop' }
const space = createHash('sha256')
  .update(scope.client + '|' + scope.company)
  .digest('hex')
const at = 1_600_000_000_000
const receipt = (id, other = {}) => ({
  id,
  target: 'project',
  owner: 'writer',
  kind: 'private',
  status: 'done',
  updated: at,
  ...other,
})

// Called by the isolated PostgreSQL worker with an empty duty schema.
export async function verifyDuty(database) {
  const settings = config({ CONSORS_MODEL: 'fixture' })
  let detached = 0
  let released = 0
  assert.throws(
    () =>
      openDuty({
        database: {
          ...database,
          close() {
            released++
          },
        },
        settings,
        sessions: {
          onRelease: () => () => {
            detached++
          },
        },
        clock() {
          throw Error('启动中断')
        },
      }),
    /启动中断/,
  )
  assert.equal(detached, 1)
  assert.equal(released, 1)
  const ledger = openLedger(undefined, database)
  const changes = ledger.observe()
  const checkTotals = () => {
    const jobs = ledger.list(space)
    assert.deepEqual(ledger.totals(space), totals(jobs))
    assert.deepEqual(
      ledger.totals(space, 'project'),
      totals(jobs.filter((r) => r.target === 'project')),
    )
  }
  ledger.record(space, receipt('reserved', { status: 'budget', reserved: true, reserveUSD: 26 }))
  ledger.record(space, receipt('paid', { called: at, estimate: 11 }))
  ledger.record(space, receipt('unknown', { called: at }))
  ledger.record('foreign', receipt('paid', { called: at, estimate: 33 }))
  checkTotals()
  ledger.update(space, receipt('paid', { called: at, actual: 0, estimate: 11 }))
  checkTotals()
  const revision = changes.revision(space)
  database.exec('BEGIN')
  database.prepare('DELETE FROM runs WHERE space=?').run(space)
  checkTotals()
  database.exec('ROLLBACK')
  assert.equal(changes.revision(space), revision)
  checkTotals()

  // A queued article with an author checkpoint belongs to the designer.
  const article = receipt('cover', { kind: 'article', designer: 'artist', status: 'queued' })
  ledger.store(space, article, {}, 'fixture')
  assert.equal(ledger.next([{ space, owner: 'writer' }]), undefined)
  ledger.checkpoint(space, article, { text: '草稿' })
  assert.equal(ledger.next([{ space, owner: 'writer' }]).id, 'cover')
  assert.equal(ledger.next([{ space, owner: 'artist' }]), undefined)
  assert.equal(ledger.workStatusPage(space, 'artist', 1)[0].kind, 'cover')
  ledger.finish(space, article, 'cancelled', '停止')

  // Pending calls cannot be issued a second time when the worker restarts.
  const pending = receipt('pending', { status: 'calling', called: at })
  ledger.store(space, pending, {}, 'fixture')
  ledger.record(space, receipt('autonomous', { harness: true, status: 'calling', called: at }))
  let now = new Date(2026, 11, 14, 8, 59, 59).getTime()
  let sent = 0
  const duty = openDuty({
    database,
    settings,
    clock: () => now,
    transport: async () => {
      sent++
      return Response.json({
        choices: [{ message: { content: '周五完成核对。' } }],
        usage: { prompt_tokens: 8, completion_tokens: 3 },
      })
    },
  })
  const send = (args = {}) => duty.request({ ...scope, action: 'sync', ...args })
  try {
    for (const id of ['pending', 'autonomous']) {
      const { jobs } = send({ view: 'receipt', pending: [id] })
      assert.equal(jobs[0].status, 'uncertain')
    }
    assert.equal(send({ company: 'other' }).jobs.length, 0)
    const history = send({ view: 'history', limit: 1 })
    assert.equal(history.jobs[0].id, 'autonomous')
    const page = send({ view: 'history', limit: 1, cursor: history.nextCursor })
    assert.equal(page.jobs[0].id, 'pending')

    const query = { ...scope, limit: 1 }
    const top = duty.workStatus(query).items[0]
    assert.equal(top.id, 'pending')
    const before = { id: top.id, active: 1, updated: top.updated }
    const following = duty.workStatus({ ...query, owner: 'writer', before }).items[0]
    assert.equal(following.id, 'reserved')
    assert.ok(!duty.workStatus({ ...query, limit: 51 }).items.some((r) => r.id === 'autonomous'))

    const initial = send({ since: '' })
    assert.equal(send({ since: initial.version }).unchanged, true)
    const patch = send({ action: 'bill', id: 'paid', usd: 36, since: initial.version, delta: true })
    assert.equal(patch.deltaFrom, initial.version)
    assert.deepEqual(
      patch.jobs.map((r) => r.id),
      ['unknown', 'paid', 'reserved'],
    )
    assert.equal(patch.totals.amount, 62)
    send({ action: 'limit', target: '', calls: 1, usd: null })
    send({ action: 'limit', target: '', calls: 9, usd: null })
    assert.equal(send().limits[''].calls, 9)
    const turn = {
      ...scope,
      root: 'root',
      owner: 'lead',
      alias: 'fixture',
      call: 'turn',
      bytes: 10,
    }
    const settle = duty.beginTurn(turn)
    assert.throws(() => duty.beginTurn(turn), /登记/)
    settle({ input: 1, output: 2 }, true)
    checkTotals()

    const plan = {
      action: 'schedule',
      operation: 'create',
      id: 'daily',
      input: {
        title: '交接纪要',
        prompt: '提取时间',
        owner: 'writer',
        role: '编辑',
        authorized: true,
        engine: 'extract',
        cadence: 'daily',
        time: '09:00',
        weekday: 1,
        mode: 'text',
        text: '周五交稿。',
        profile: { tools: ['build_brief'], model: null, system: '' },
      },
    }
    assert.equal(send(plan).schedules.length, 1)
    database.prepare('INSERT INTO watch_checks VALUES(?,?,?)').run(space, 'daily', 'mark')
    now += 1000
    duty.tick()
    duty.tick()
    assert.equal(send().jobs.filter((r) => r.cycle).length, 1)
    assert.equal(send({ ...plan, operation: 'revoke' }).schedules.length, 0)
    assert.equal(database.prepare('SELECT count(*) AS n FROM watch_checks').get().n, 0)
    assert.throws(() =>
      database.prepare('INSERT INTO watch_checks VALUES(?,?,?)').run('other', 'daily', 'orphan'),
    )
    send({ action: 'team', operation: 'stop', id: 'stopped' })
    send({ action: 'team', operation: 'stop', id: 'stopped' })
    assert.equal(database.prepare('SELECT count(*) AS n FROM team_runs').get().n, 1)
    await anotherTurn()
    assert.equal(send().jobs.find((r) => r.cycle).status, 'cancelled')

    // More than one read page and more than one change-log window.
    const baseline = send({ since: '' })
    database
      .prepare(
        `INSERT INTO runs(space,id,receipt)
      SELECT ?, 'extra'||n, jsonb_build_object('id','extra'||n,'updated',n,'status','done')::text
      FROM generate_series(1,513) AS n ORDER BY n`,
      )
      .run(space)
    assert.equal(database.prepare('SELECT count(*) AS n FROM duty_changes').get().n, 512)
    const full = send({ since: baseline.version, delta: true })
    assert.equal(full.deltaFrom, undefined)
    assert.equal(full.jobs.length, baseline.jobs.length + 513)
    assert.equal(send({ view: 'history', limit: 1 }).jobs[0].id, 'extra513')
    assert.equal(sent, 0)

    // M80 also needs the two-key lookup and the composite binding after ACK.
    const company = 'runtime'
    const ticket = {
      id: 'private',
      kind: 'private',
      target: 'private',
      engine: 'model',
      name: settings.model,
      role: '编辑',
      prompt: '提取时间',
      source: { id: 'doc', name: '资料.md', text: '周五完成核对。' },
      scope: { company, owner: 'writer', task: 'private', source: 'doc' },
    }
    send({ company, action: 'limit', target: '', calls: 2, usd: null })
    send({ company, action: 'submit', ticket })
    for (let n = 0; n < 50 && send({ company }).jobs[0].status !== 'done'; n++)
      await anotherTurn()
    assert.equal(send({ company, ack: [ticket.id] }).jobs[0].status, 'done')
    assert.equal(send({ company, action: 'submit', ticket }).totals.used, 1)
    assert.throws(
      () => send({ company, action: 'submit', ticket: { ...ticket, prompt: '改写' } }),
      /授权资料已更改/,
    )
    assert.equal(sent, 1)

    // A scheduled order uses an isolated grant. Its first receipt is durable
    // before the asynchronously acknowledged handoff to the employee domain.
    const accepted = []
    duty.connectSchedule({
      async request(data) {
        if (data.op === 'submit') accepted.push(data.id)
        return { accepted: true, id: data.id }
      },
    })
    const scheduleBase = send({ company, since: '' })
    const scheduled = {
      company, action: 'schedule', id: 'morning', operation: 'create',
      input: {
        mode: 'autonomous', title: '早报', engine: 'model', authorized: true,
        time: '10:00', count: 1,
        order: {
          approved: true, engine: 'model', owner: 'writer', goal: '提取日期',
          source: '独立的周期资料', limit: 3, grants: [],
          employees: [{ id: 'writer', name: '阿青', role: '编辑',
            profile: { model: '', system: '', tools: ['draft_markdown'] } }],
          routes: [{ owner: 'writer', alias: 'fixture', model: 'fixture',
            destination: new URL(settings.endpoint).origin }],
        },
      },
    }
    const created = send({ ...scheduled, since: scheduleBase.version, delta: true })
    assert.equal(created.deltaFrom, scheduleBase.version)
    assert.deepEqual(created.jobs, [])
    assert.doesNotMatch(JSON.stringify(created.schedules), /独立的周期资料/)
    const preview = { company, action: 'schedule', id: 'morning', operation: 'preview', run: 'run' }
    send(preview)
    await anotherTurn()
    send(preview)
    assert.equal(accepted.length, 1)
    assert.equal(send({ company }).schedules[0].remaining, 0)
    send({ ...preview, operation: 'revoke' })
    assert.equal(database.prepare('SELECT count(*) AS n FROM watch_checks').get().n, 0)
  } finally {
    duty.close()
  }
}
