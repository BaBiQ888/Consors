import assert from 'node:assert/strict'
import { test } from 'node:test'
import { openEmployeeRepository } from '../backend/dist/modules/employees/application/recovery.js'
import { employeeCommands } from '../backend/dist/modules/employees/application/commands.js'
import { people, key } from './work-order-fixture.mjs'

const [client, company] = JSON.parse(key)
const scope = { client, company, employee: people[0], app: 'library' }
const submit = { op: 'submit', id: 'book', approved: true, goal: '核对', source: '原始材料', limit: 4 }
const status = { op: 'status', id: submit.id }

function setup(t) {
  const db = openEmployeeRepository(':memory:')
  t.after(() => db.close())
  let reads = 0, kicks = 0
  const { openWork, request } = employeeCommands({
    store: { ...db, read(k) { reads++; return db.read(k) } },
    runtime: { kick() { kicks++ } },
    available: () => true,
    policy: {
      validAgent: () => true,
      validateGrants: (grants) => assert.deepEqual(grants, []),
      route: (employee) => ({ publicRoute: { owner: employee.id }, pin: 'test' }),
    },
  })
  openWork(scope, submit)
  return { db, openWork, request, counts: () => [reads, kicks] }
}

test('M86 条件读取不还原重复快照，状态变化与移除使缓存失效', (t) => {
  const { openWork, db, counts } = setup(t)
  const card = openWork(scope, status)
  assert.equal(card.phase, 'queued')
  assert.equal(card.progress, '整单 0 / 4 轮')
  assert.ok(!JSON.stringify(card).includes(submit.source))
  const check = { ...status, ifRevision: card.revision }
  for (let i = 0; i < 30; i++) assert.equal(openWork(scope, check).unchanged, true)
  assert.deepEqual(counts(), [2, 1])
  const s = db.read(key)
  s.tasks[0].phase = 'stopped'
  db.write(key, s)
  assert.equal(openWork(scope, check).phase, 'stopped')
  const removed = db.read(key)
  removed.removed = [removed.tasks[0].id]
  removed.tasks = []
  db.write(key, removed)
  assert.throws(() => openWork(scope, check), { code: 'NOT_FOUND' })
  assert.throws(() => openWork(scope, submit), { code: 'CONFLICT' })
})

test('M86 旧单同名、另一位员工和页面伪造来源均不能取得开放单权限', async (t) => {
  const { openWork, db, request } = setup(t)
  const s = db.read(key)
  assert.equal(s.tasks[0].openVersion, 1)
  assert.throws(() => openWork({ ...scope, employee: people[1] }, status), { code: 'NOT_FOUND' })
  delete s.tasks[0].openVersion
  db.write(key, s)
  for (const d of [status, submit, { ...submit, op: 'cancel' }])
    assert.throws(() => openWork(scope, d), { code: 'NOT_FOUND' })
  await assert.rejects(request({
    ...submit, client, company, id: 'ow1_' + 'f'.repeat(60), openVersion: 1,
    owner: scope.employee.id, employees: [scope.employee], grants: [], engine: 'model',
    routes: [{ owner: scope.employee.id }],
  }), /外部应用保留/)
})

test('M86 中断、未确认、未知命令和幂等重放均不多调度', (t) => {
  const { openWork, counts } = setup(t)
  assert.throws(() => openWork(scope, submit, AbortSignal.abort()), { name: 'AbortError' })
  assert.throws(() => openWork(scope, { ...submit, approved: false }), { code: 'FORBIDDEN' })
  assert.throws(() => openWork(scope, { ...submit, op: 'confirm' }), { code: 'FORBIDDEN' })
  assert.deepEqual(openWork(scope, submit), { accepted: true, id: 'book' })
  assert.equal(counts()[1], 1)
})
