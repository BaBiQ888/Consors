import { test } from 'node:test'
import assert from 'node:assert/strict'
import { RuntimeController } from '../backend/dist/modules/runtime/commands.js'
import { fixture, people } from './work-order-fixture.mjs'
import { readDeskScreens } from '../backend/dist/modules/employees/application/desk-screens.js'

test('M76 工位查询只返回本人交稿与状态，按客户端、公司、员工集合和工作版本隔离', async t => {
  const f = fixture(t)
  const query = { op: 'deskScreens', owners: ['lin', 'he'] }
  const empty = await f.request(query)
  assert.deepEqual(empty.items, [])
  const order = {
    op: 'submit', id: 'preview', approved: true, owner: 'lin', engine: 'local',
    goal: '核对开馆时间', source: '旧馆周一九点开门。', employees: people.slice(0, 2),
    grants: [], limit: 10,
  }
  await f.request(order)
  const [root] = (await f.read(tasks => tasks[0]?.phase === 'done')).tasks
  const data = await f.request({ ...query, ifRevision: empty.revision })
  const gateway = new RuntimeController({ request: assert.fail }, { request: f.request }, ['harness'])
  const response = await gateway.agentRuntime({ source: 'harness', version: 1, command: {
    ...query, company: 'venue', client: 'a'.repeat(48),
  } })
  assert.equal(response.action, 'deskScreens')
  assert.deepEqual(response.receipt, data)
  const row = data.items.find(r => r.owner === 'lin')
  assert.deepEqual(Object.keys(row).sort(), ['excerpt', 'label', 'owner', 'root', 'step', 'updated'])
  assert.equal(row.excerpt, root.result)
  assert.equal(row.step, '已交稿，待验收')
  assert.equal(row.label, '本地演练')
  assert.equal(row.root, root.id)
  const again = { ...query, ifRevision: data.revision }
  assert.equal((await f.request(again)).unchanged, true)
  assert.deepEqual((await f.request({ ...again, company: 'other' })).items, [])
  assert.deepEqual((await f.request({ ...again, client: 'b'.repeat(48) })).items, [])
  assert.ok((await f.request({ ...again, owners: ['he'] })).items.every(r => !r.excerpt))
  await f.request({ op: 'acceptDelivery', id: root.id, approved: true, deliveryVersion: root.deliveryVersion })
  const next = await f.request(again)
  assert.equal(next.items.find(r => r.owner === 'lin').step, '已验收')
  await assert.rejects(f.request({ ...query, owners: ['lin', 'lin'] }), /工位人员/)
  await assert.rejects(f.request({ ...query, owners: [] }), /工位人员/)
  await assert.rejects(f.request({ ...query, owners: Array.from({length:65}, (_, i) => 'e' + i) }), /工位人员/)
  await assert.rejects(f.request({ ...query, includeSource: true }), /工位人员/)
})

test('M76 进行中的分项、求助、已停止及未核账不泄露正文，增量命中不读快照', () => {
  const task = (id, phase = 'done', extra = {}) => ({
    id, root: id, updated: 10, phase, owner: 'lin', engine: 'model', result: '不可显示', ...extra,
  })
  const tasks = [
    task('prior', 'done', { updated: 1, result: '甲'.repeat(1198) + '📚尾注' }),
    task('held'), task('child', 'uncertain', { root: 'held', parent: 'held' }),
    task('stopped', 'stopped'), task('help', 'help'), task('running', 'running'),
    task('reply', 'done', { root: 'prior', parent: 'prior' }),
    task('other', 'done', { owner: 'he' }),
  ]
  let reads = 0
  const store = {
    workStatusRevision: () => 'stamp',
    read: () => { reads++; return { tasks } },
    workStatus: () => ({ revision: 'stamp', items: [{
      owner: 'lin', id: 'child', root: 'held', kind: 'harness', updated: 10, status: 'uncertain',
    }] }),
  }
  const { items, revision } = readDeskScreens(store, 'key', { owners: ['lin'] })
  assert.equal(items.length, 2)
  assert.equal(items[0].step, '待核对回执')
  assert.equal(items[0].excerpt, undefined)
  assert.equal(items[1].root, 'prior')
  assert.equal(items[1].excerpt, '甲'.repeat(1198) + '…')
  assert.doesNotMatch(JSON.stringify(items), /不可显示/)
  assert.equal(readDeskScreens(store, 'key', { owners: ['lin'], ifRevision: revision }).unchanged, true)
  assert.equal(reads, 1)
})

test('M76 仅查看的本人可取十二份交稿，历史范围参与修订值，网页拒绝越界结果', async () => {
  const {load} = await import('./load.mjs')
  const {deskReply} = await load('frontend/modules/office/application/deskWork.ts')
  const tasks = Array.from({length: 32}, (_, i) => ({
    id: 'job' + i, root: 'job' + i, updated: i + 1, phase:'done',
    owner: i % 2 ? 'lin' : 'he', engine: 'model', result: '译'.repeat(19000),
  }))
  const store = {
    workStatusRevision: () => 'unchanged',
    read: () => ({tasks}),
    workStatus: () => ({revision:'unchanged',items:[]}),
  }
  const owners = ['lin','he']
  const floor = readDeskScreens(store, 'space', {owners})
  const detail = readDeskScreens(store, 'space', {owners,historyOwner:'lin',ifRevision:floor.revision})
  assert.equal(floor.items.length, 2)
  assert.equal(detail.items.length, 13)
  assert.equal(detail.items[0].root, 'job31')
  assert.equal(detail.items[0].excerpt.length, 16000)
  assert.equal(detail.items.at(-1).excerpt.length, 1200)
  assert.equal(deskReply(detail,owners,undefined,'lin').rows.length, 13)
  assert.throws(() => deskReply(detail,owners,undefined,'he'))
  assert.throws(() => deskReply(detail,owners))
  assert.throws(() => readDeskScreens(store,'space',{owners,historyOwner:'someone'}))
  const other = readDeskScreens(store,'space',{owners,historyOwner:'he',ifRevision:detail.revision})
  assert.equal(other.items[0].excerpt.length, 1200)
  assert.ok(other.items.slice(1).every(i => i.owner === 'he'))
})
