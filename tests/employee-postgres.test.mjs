import { employeeCommands } from '../backend/dist/modules/employees/application/commands.js'
import assert from 'node:assert/strict'
import { migrateEmployees } from '../backend/dist/modules/employees/adapters/postgres.js'
import { openEmployeeRepository } from '../backend/dist/modules/employees/application/recovery.js'
import { sendMessage, deliverReply } from '../backend/dist/modules/employees/application/messages.js'
import { bindWake, wakeCommand } from '../backend/dist/modules/employees/application/wake-queue.js'
import { startWait } from '../backend/dist/modules/employees/application/wake-tools.js'
import { auditTool } from '../backend/dist/modules/employees/domain/tool-audit.js'
import { readEntry } from '../backend/dist/modules/employees/application/entry.js'
import { spaceOf } from '../backend/dist/modules/employees/application/sessions.js'

const key = JSON.stringify(['sample', 'workshop'])
const space = spaceOf(key)
const at = 1_800_000_000_000
const initial = { owner: 'editor', id: 'original', turns: 4, created: at, updated: at }
const task = (id, fields = {}) => ({
  id,
  root: id,
  owner: initial.owner,
  phase: 'queued',
  engine: 'model',
  attempts: 1,
  updated: at,
  usage: { input: 0, output: 0, unknown: 0 },
  history: [],
  ...fields,
})

// The integration runner injects an isolated PostgreSQL database in a worker.
export async function verifyEmployee(database) {
  // Start with the exact previous employee schema, including a live row.
  // A failed second step must roll back its DDL and leave v1 reopenable.
  migrateEmployees({
    ...database,
    migrate(name, version, steps) {
      assert.equal(version, 3)
      database.migrate(name, 1, steps[0])
    },
  })
  const employeeVersion = () => database.prepare(
    "SELECT version FROM consors_migrations WHERE name='employees'",
  ).get().version
  assert.equal(employeeVersion(), 1)
  // Reopening the schema must retain the old inline snapshot. Startup must
  // reconcile interrupted model calls without submitting the request again.
  database.prepare('INSERT INTO m72_state(scope,body) VALUES(?,?)').run(
    key,
    JSON.stringify({
      company: 'workshop',
      sessions: [initial],
      tasks: [task('interrupted', { phase: 'thinking', session: initial.id })],
    }),
  )
  assert.throws(() => migrateEmployees({
    ...database,
    exec(sql) {
      database.exec(sql)
      if (sql.includes('employee_entry_index')) throw Error('中断升级')
    },
  }), /中断升级/)
  assert.equal(employeeVersion(), 1)
  assert.equal(database.prepare("SELECT to_regclass('employee_work_payloads') AS name").get().name, null)
  assert.equal(database.prepare('SELECT count(*) AS n FROM m72_state').get().n, 1)
  migrateEmployees({
    ...database,
    migrate(name, version, steps) {
      database.migrate(name, 2, steps.slice(0, 2))
    },
  })
  assert.equal(employeeVersion(), 2)
  assert.throws(() => migrateEmployees({
    ...database,
    exec(sql) {
      database.exec(sql)
      if (sql.includes('ADD COLUMN layer')) throw Error('中断记忆升级')
    },
  }), /中断记忆升级/)
  assert.equal(employeeVersion(), 2)
  migrateEmployees(database)
  assert.equal(employeeVersion(), 3)
  assert.throws(() => database.migrate('employees', 1, () => {}), /版本/)
  const store = openEmployeeRepository(undefined, database)
  try {
    assert.deepEqual(store.keys(), [key])
    const first = store.read(key)
    assert.deepEqual(first.sessions, [initial])
    assert.equal(first.tasks[0].phase, 'uncertain')
    assert.equal(first.tasks[0].usage.unknown, 1)
    assert.equal(store.workStatus(key, { limit: 1 }).items[0].status, 'uncertain')

    const { sessionStore: sessions, memory, experience } = store
    const scope = [space, initial.owner, initial.id]
    const next = sessions.advance(space, initial.owner, 'meeting', 'event')
    assert.deepEqual(next, { ...initial, turns: 5, lastKind: 'meeting', updated: next.updated })
    assert.deepEqual(sessions.advance(space, initial.owner, 'meeting', 'event'), next)
    const colleague = sessions.advance(space, 'assistant', 'chat')
    assert.deepEqual(sessions.list(space), [next, colleague])
    const beforeError = store.revision(key)
    assert.throws(() => sessions.advance(space, initial.owner, 'x'.repeat(33)))
    assert.equal(store.revision(key), beforeError)
    assert.deepEqual(sessions.get(space, initial.owner), next)

    const note = { title: '人数', text: '核对邀请函。', revision: '0'.repeat(32) }
    const saved = memory.save(...scope, note)
    assert.deepEqual(memory.index(...scope).titles, [note.title])
    assert.equal(memory.get(...scope, saved.revision, 1).text, note.text)
    assert.throws(() => memory.save(...scope, note), /变化/)
    assert.throws(() => memory.index(space, colleague.owner, next.id), /会话/)
    assert.deepEqual(memory.index(space, colleague.owner, colleague.id).titles, [])
    const edit = { revision: saved.revision, id: saved.entries[0].id, title: note.title }
    const typed = memory.save(...scope, { ...edit, text: note.text, layer: 'organization' })
    assert.deepEqual(memory.index(...scope).layers, ['organization'])
    const short = memory.save(...scope, { ...edit, revision: typed.revision, compress: true, text: '核函。' })
    assert.equal(memory.get(...scope, short.revision, 1).layer, 'organization')
    const forgotten = memory.forget(...scope, { revision: short.revision, id: saved.entries[0].id })
    assert.deepEqual(forgotten.entries, [])
    assert.throws(() => memory.get(...scope, saved.revision, 1), /变化/)

    const method = experience.remember(...scope, {
      source: 'draft',
      root: 'interrupted',
      text: '写出日期。',
      kind: 'manual',
    })
    assert.deepEqual(experience.list(...scope), [method])
    assert.equal(experience.forget(...scope, method.id), true)
    assert.deepEqual(experience.forgotten(...scope), ['draft'])

    // A failed deferred FK check must undo the removal trigger and restore
    // both the receipt and the previous projection, even after COMMIT fails.
    const update = store.read(key)
    update.removed = ['interrupted']
    const part = task('A', { owner: colleague.owner, parent: 'root', root: 'root' })
    update.tasks = [part]
    assert.throws(() => store.write(key, update))
    assert.deepEqual(experience.forgotten(...scope), ['draft'])
    assert.equal(store.wasRemoved(key, 'interrupted'), false)
    assert.equal(store.read(key).tasks[0].id, 'interrupted')
    assert.equal(store.workStatus(key, { limit: 1 }).items[0].id, 'interrupted')

    const origin = { kind: 'meeting', id: 'weekly', topic: 1, version: 'a'.repeat(64) }
    update.tasks.push(task('root', { origin }))
    store.write(key, update)
    assert.ok(store.hasEntry(key, origin))
    assert.ok(store.hasEntry(key, origin, 'root'))
    assert.equal(store.hasEntry(key, origin, 'A'), false)
    assert.equal(store.hasEntry(key, { ...origin, id: 'elsewhere' }), false)
    assert.deepEqual(experience.forgotten(...scope), [])
    assert.equal(store.wasRemoved(key, 'interrupted'), true)
    const page = store.workStatus(key, { limit: 1 }).items
    assert.deepEqual(
      page.map((row) => row.id),
      ['A'],
    )
    const before = { active: 1, updated: at, id: 'A' }
    const tail = store.workStatus(key, { limit: 1, before, owner: initial.owner })
    assert.deepEqual(
      tail.items.map((row) => row.id),
      ['root'],
    )
    assert.equal(tail.items[0].used, 2)

    // Persist an invitation, restore the source from the root and update
    // source counts and the indexed per-employee projection together.
    const grant = store.read(key)
    const team = [initial.owner, colleague.owner]
    grant.employees = team.map((id) => ({
      id,
      name: id,
      role: '编辑',
      profile: { model: '', tools: ['draft_markdown'] },
    }))
    const main = task('invite', { team, source: '待核对的稿件。'.repeat(40), limit: 6, origin })
    grant.tasks.push(main)
    sendMessage(
      grant,
      main,
      {
        id: 'request',
        name: 'invite_work',
        args: {
          base: 0,
          reason: '确认信息',
          requests: [{ to: colleague.owner, part: '日期', text: '哪天开馆？' }],
        },
      },
      at + 1,
    )
    store.write(key, grant)
    const lookup = (id = main.id) =>
      readEntry(store, key, {
        op: 'entry',
        company: grant.company,
        origin: { kind: 'meeting', id: 'weekly', topic: 1 },
        id,
      }).items[0]
    assert.equal(lookup().invitations.waiting, 1)
    const restored = store.read(key)
    const child = restored.tasks.find((t) => t.parent === main.id)
    assert.equal(child.source, main.source)
    const text = '建议先查核对函。'
    sendMessage(
      restored,
      child,
      {
        id: 'reply',
        name: 'respond_invite',
        args: { version: 1, decision: 'counter', text },
      },
      at + 2,
    )
    Object.assign(child, { phase: 'help', result: text })
    assert.equal(deliverReply(restored, child, at + 3), true)
    store.write(key, restored)
    assert.equal(lookup().invitations.counter, 1)
    assert.ok(!JSON.stringify(lookup()).includes(text))
    const row = store
      .workStatus(key, { limit: 8, owner: colleague.owner })
      .items.find((item) => item.id === child.id)
    assert.equal(row.status, 'reported')
    assert.equal(row.delivery, 'counter')
    // Tool observations live in the existing order snapshot. They must
    // survive reload, but are not part of a status or source summary.
    const audit = store.read(key)
    const receipt = {
      at: at + 4, type: 'tool', name: 'find', call: 'lookup', text: '检索结果', args: { query: '结果' },
      ...auditTool({ contract: { family: 'builtin', version: '1', risk: 'read', approval: 'none' } },
        'OK', '检索结果'),
    }
    const job = audit.tasks.find((t) => t.id === main.id)
    job.updated = receipt.at
    job.history.push(receipt)
    store.write(key, audit)
    const latest = () => store.read(key).tasks.find((t) => t.id === main.id).history.at(-1)
    assert.deepEqual(latest(), receipt)
    assert.doesNotMatch(JSON.stringify([lookup(), store.workStatus(key, { limit: 8 })]), /检索结果|audit/)
    receipt.audit.bytes++
    assert.throws(() => store.write(key, audit))
    assert.equal(latest().audit.bytes, Buffer.byteLength('检索结果'))
    // The ticket and indexed status belong to the same transaction. An
    // invalid edit must not erase the queued observation or advance its CAS.
    const parked = store.read(key)
    const ticket = task('bulletin', { team, source: '待确认', limit: 4, origin })
    parked.tasks.push(ticket)
    const args = { reason: '请补充通知', timeoutSeconds: 60 }
    const request = { id: 'waiting', name: 'wait_for_event', args }
    Object.assign(ticket, { phase: 'thinking', session: initial.id, pending: request })
    const result = startWait(parked, ticket, request, { now: at + 5 })
    delete ticket.pending
    ticket.history.push({ type: 'tool', name: request.name, call: request.id, args,
      at: ticket.updated, text: result })
    bindWake(parked, ticket)
    store.write(key, parked)
    assert.equal(lookup(ticket.id).wake.received, false)
    const command = { client: 'sample', company: 'workshop', id: ticket.id, op: 'wake',
      approved: true, mode: 'evidence', version: request.id, revision: 0,
      eventId: 'notification', text: '本次证据正文' }
    const queued = store.read(key)
    assert.equal(wakeCommand(queued, command, at + 6).duplicate, false)
    store.write(key, queued)
    const version = store.revision(key)
    const replay = store.read(key)
    assert.equal(wakeCommand(replay, command, at + 7).duplicate, true)
    assert.equal(lookup(ticket.id).wake.received, true)
    assert.doesNotMatch(JSON.stringify([lookup(ticket.id), store.workStatus(key, { limit: 8 })]),
      /本次证据正文|notification|请补充通知/)
    const target = replay.tasks.find((t) => t.id === ticket.id)
    delete target.wake
    assert.throws(() => store.write(key, replay))
    assert.equal(store.revision(key), version)
    assert.equal(store.read(key).tasks.find((t) => t.id === ticket.id).wake.text, command.text)
    store.remove(key)
    assert.equal(store.read(key), undefined)
    assert.deepEqual(sessions.list(space), [])
    assert.deepEqual(store.workStatus(key, { limit: 1 }).items, [])
    assert.equal(store.wasRemoved(key, 'interrupted'), false)
    const versions = database.prepare(
      'SELECT COUNT(*) AS n FROM employee_memory_versions WHERE space=?',
    )
    assert.equal(versions.get(space).n, 0)

    verifyOpenWork(store)
  } finally {
    store.close()
  }
}

function verifyOpenWork(store) {
  // Verify v1 admission and scoped reads across the actual row adapter.
  const scope = {
    client: 'a'.repeat(48), company: 'library', app: 'books',
    employee: { id: 'editor', name: '小编', role: '编辑',
      profile: { model: '', system: '', tools: ['draft_markdown'] } },
  }
  let scheduled = 0
  const { openWork } = employeeCommands({
    store, runtime: { kick() { scheduled++ } }, available: () => true,
    policy: {
      validAgent: () => true, validateGrants: (g) => assert.deepEqual(g, []),
      route: ({ id }) => ({ publicRoute: { owner: id }, pin: 'test' }),
    },
  })
  const order = { id: 'opening', op: 'submit', approved: true, goal: '核对开放日', source: '', limit: 4 }
  openWork(scope, order)
  openWork(scope, order)
  assert.equal(scheduled, 1)
  const query = { id: order.id, op: 'status' }
  const card = openWork(scope, query)
  assert.equal(card.phase, 'queued')
  assert.equal(openWork(scope, { ...query, ifRevision: card.revision }).unchanged, true)
  assert.throws(() => openWork({ ...scope, app: 'other' }, query), { code: 'NOT_FOUND' })
  store.remove(JSON.stringify([scope.client, scope.company]))
}
