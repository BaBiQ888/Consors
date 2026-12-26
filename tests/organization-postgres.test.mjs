import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DatabaseSync } from 'node:sqlite'
import { randomUUID } from 'node:crypto'
import { isEntry } from '../scripts/is-entry.mjs'
import { openHub } from '../backend/dist/modules/organization/application/hub.js'
import { executeDispatch } from '../backend/dist/modules/organization/application/workers.js'
import { installOrganizationPostgres } from '../backend/dist/modules/organization/persistence/schema.js'

const now = Date.UTC(2030, 6, 1, 0, 0, 1)
const snapshot = (name) =>
  JSON.stringify({
    format: 'consors-company',
    version: 1,
    company: { id: 'sample', name, staff: [], depts: [], items: [], tasks: [], events: [] },
  })
const fault = (status) => ({ name: 'CloudError', status })

// The PG runner supplies a dedicated disposable connection. No real cloud
// endpoint, worker node or payment processor is contacted by this scenario.
export async function verifyOrganization(database) {
  if (database.dialect === 'postgres') installOrganizationPostgres(database)
  const hub = openHub({ database, clock: () => now })
  try {
    const account = { username: 'owner', password: randomUUID() }
    const first = await hub.request({ action: 'register', ...account, device: '手机' })
    const second = await hub.request({ action: 'login', ...account, device: '电脑' })
    const peer = await hub.request({ action: 'register', username: 'peer', password: randomUUID() })
    const request =
      (session) =>
      (action, data = {}) =>
        hub.request({ action, session, ...data })
    const owner = request(second.session)
    const other = request(peer.session)
    const devices = (await owner('devices')).devices
    assert.deepEqual(
      devices.map((d) => d.current),
      [true, false],
    )
    assert.equal(devices[0].created, now)
    await owner('disconnect', { id: devices[1].id })
    await assert.rejects(request(first.session)('list'), fault(401))

    const { item } = await owner('push', { raw: snapshot('初稿'), base: 0 })
    await assert.rejects(other('pull', { id: item.id }), fault(404))
    const update = { id: item.id, raw: snapshot('复稿'), base: 1, retain: true }
    await owner('push', update)
    await assert.rejects(owner('push', update), fault(409))
    assert.equal((await owner('history', { id: item.id })).items.length, 1)
    assert.equal((await owner('revision', { id: item.id, version: 1 })).raw, snapshot('初稿'))
    assert.equal((await owner('pull', { id: item.id })).raw, snapshot('复稿'))
    assert.ok(!Object.hasOwn((await owner('list')).items[0], 'raw'))
    const scan = await owner('inspection', { op: 'queue', id: item.id, version: 2 })
    assert.equal(scan.job.status, 'done')
    assert.equal(scan.job.finished, now)

    const work = await owner('collab', {
      op: 'create',
      title: '名单',
      goal: '核对人数',
      text: '周五到场 6 人。',
    })
    const id = work.item.id
    await owner('collab', { op: 'invite', id, version: 1, username: 'peer', role: 'editor' })
    const invitation = (await other('collab', { op: 'list' })).invitations[0]
    await other('collab', { op: 'join', id: invitation.id })
    await owner('collab', { op: 'assign', id, username: 'peer', version: 3 })
    assert.ok((await other('inbox')).items.some((row) => row.target === id))
    const job = await other('jobs', {
      op: 'create',
      id: 'f'.repeat(32),
      title: '核对名单',
      goal: '到场人数',
      text: '周五到场 6 人。',
      confirmed: true,
      delay: 60,
      workspaceRef: { id, version: 4 },
    })
    assert.equal(job.job.status, 'queued')
    await other('jobs', { op: 'stop', id: job.job.id, confirmed: true })
    await other('collab', { op: 'submit', id, version: 4, text: '6 人' })
    const approved = await owner('collab', { op: 'approve', id, version: 5 })
    assert.equal(approved.item.delivery, '6 人')

    const command = (module, command) => owner('enterprise', { module, command })
    const org = (command) => owner('enterprise', { module: 59, command })
    const { tenant: company } = await org({ op: 'create', name: '样例组织' })
    const tenant = company.id
    await org({ op: 'department', tenant, version: 1, name: '运营组' })
    await org({ op: 'invite', tenant, version: 2, username: 'peer', role: 'operator' })
    const invited = await other('enterprise', { module: 59, command: { op: 'list' } })
    await other('enterprise', {
      module: 59,
      command: { op: 'join', invitation: invited.invitations[0].id },
    })
    const details = (await org({ op: 'get', tenant })).tenant
    assert.equal(details.departments.length, 1)
    assert.equal(details.events[0].afterRole, 'operator')

    const queue = (payload) => command(60, { tenant, ...payload })
    const submit = {
      op: 'submit',
      name: '人数',
      goal: '到场',
      text: '周五到场 6 人。',
      kind: 'summary',
      requestId: 'sample-01',
    }
    const a = await queue(submit)
    const b = await queue({ ...submit, requestId: 'sample-02' })
    assert.equal((await queue(submit)).duplicate, true)
    const { key } = await queue({ op: 'register', name: '样例节点' })
    const { task } = hub.worker({ op: 'claim', key })
    assert.equal(task.id, a.job.id)
    const finish = { op: 'complete', job: task.id, lease: task.lease, key, text: executeDispatch(task) }
    assert.throws(() => hub.worker({ ...finish, text: '不一致' }), fault(409))
    assert.equal(hub.worker(finish).duplicate, false)
    assert.equal(hub.worker(finish).duplicate, true)
    await queue({ op: 'local', job: b.job.id, approved: true })
    assert.ok((await queue({ op: 'list' })).jobs.every((row) => row.status === 'done'))
    const bill = await command(61, { tenant, op: 'summary' })
    assert.equal(bill.units, 2)
    assert.equal(bill.history[0].period, '2030-07')
    assert.equal(bill.history[0].excessCents, 0)
    await org({ op: 'revoke', tenant, version: details.version, username: 'peer' })
    await assert.rejects(
      other('enterprise', { module: 59, command: { op: 'get', tenant } }),
      fault(403),
    )
  } finally {
    hub.close()
  }
}

if (isEntry(import.meta.url))
  test('M79.5 · 组织域双库契约的 SQLite 对照', () =>
    verifyOrganization(new DatabaseSync(':memory:')))
