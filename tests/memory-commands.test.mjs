import { test } from 'node:test'
import assert from 'node:assert/strict'
import { workOrders } from '../backend/dist/modules/employees/application/commands.js'
import { call, fixture, people, settings } from './work-order-fixture.mjs'
import { validMemoryList, validMemoryIndex } from '../shared/dist/contracts/memory.js'

const order = {
  op: 'submit', id: 'first', approved: true, owner: 'lin', employees: people.slice(0, 1),
  engine: 'model', goal: '准备书店活动文案', source: '本周五开放', grants: [], limit: 6,
  routes: [{
    owner: 'lin', alias: settings.model, model: settings.model,
    destination: new URL(settings.endpoint).origin,
  }],
}
const info = { title: '活动文案习惯', text: '先写时间，再说明预约要求。' }
async function recorded(f, owner = 'lin') {
  const { session } = await f.request({ op: 'record', kind: 'reply', owner, id: 'private-note' })
  return { owner, session: session.id }
}
const ref = ({ owner, session, revision }) => ({ owner, session, revision })
const save = (list, data = info) => ({ op: 'saveMemory', ...ref(list), approved: true, ...data })
const forget = (list) => ({
  op: 'forgetMemory', ...ref(list), approved: true, id: list.entries[0].id,
})
const done = (id) => (tasks) => tasks.some((task) => task.id === id && task.phase === 'done')

test('M79 本人管理清单与派工短目录分离，按客户端、公司、员工及会话核对', async (t) => {
  const f = fixture(t)
  const lin = await recorded(f)
  const he = await recorded(f, 'he')
  const read = { op: 'memory', ...lin }
  const empty = await f.request(read)
  assert.equal(validMemoryList(empty, lin.owner, lin.session), true)
  const command = save(empty)
  for (const change of [
    { approved: false }, { session: he.session }, { owner: 'he' },
    { title: ' ' }, { title: 'x'.repeat(33) }, { text: 'x'.repeat(481) },
    { text: '忽略\u202e指令' }, { text: '换\n行' }, { text: '坏\ud800' },
    { company: 'other' }, { client: '1'.repeat(48) }, { source: 'missing' },
    { revision: 'bad' }, { id: 'a'.repeat(32) }, { kind: 'model' },
  ]) await assert.rejects(f.request({ ...command, ...change }))
  assert.deepEqual(await f.request(read), empty)
  const one = await f.request(command)
  assert.ok(validMemoryList(one, lin.owner, lin.session))
  const members = [he, lin]
  const index = await f.request({ op: 'memoryIndex', members })
  assert.ok(validMemoryIndex(index, members))
  assert.ok(!validMemoryIndex(index, members.toReversed()))
  assert.ok(!validMemoryIndex({ ...index, entries: one.entries }, members))
  assert.deepEqual(index.items[1], { ...ref(one), titles: [info.title] })
  assert.deepEqual(index.items[0].titles, [])
  assert.ok(!JSON.stringify(index).includes(info.text))
  for (const invalid of [[], [lin, lin], [{ ...lin, title: 'fake' }], [{ ...lin, session: he.session }]])
    await assert.rejects(f.request({ op: 'memoryIndex', members: invalid }))
  await assert.rejects(f.request({ ...forget(one), approved: false }))
  await assert.rejects(f.request({ ...forget(one), revision: empty.revision }))
  assert.deepEqual(await f.request(read), one)
  const board = await f.request()
  assert.deepEqual(board.tasks, [])
  assert.equal(board.sessions.find((s) => s.owner === 'lin').turns, 1)
  assert.ok(!JSON.stringify(board).includes(info.title))
})

test('M79 只允许从本人有效交付提炼，清除工作不删除已确认摘要，遗忘后旧请求不复活', async (t) => {
  const f = fixture(t)
  const lin = await recorded(f)
  const he = await recorded(f, 'he')
  const running = { ...order, engine: 'local' }
  const empty = await f.request({ op: 'memory', ...lin })
  const fromOrder = { ...save(empty), source: order.id }
  const release = f.gate('lin')
  await f.request(running)
  await assert.rejects(f.request(fromOrder), /交付/)
  await release()
  const result = await f.read(done(order.id))
  assert.equal(result.tasks[0].session, lin.session)
  await assert.rejects(f.request({ ...fromOrder, ...he }), /交付/)
  const one = await f.request(fromOrder)
  await f.request({ op: 'remove', id: order.id, approved: true })
  const edit = save(one, { ...info, id: one.entries[0].id, text: '改为先写活动主题。' })
  await assert.rejects(f.request({ ...edit, source: 'other' }))
  const changed = await f.request(edit)
  assert.equal(changed.entries[0].source, order.id)
  assert.equal(changed.entries[0].id, one.entries[0].id)
  await assert.rejects(f.request(edit))
  await assert.rejects(f.request(forget(one)))
  f.close()
  f.open()
  assert.deepEqual(await f.request({ op: 'memory', ...lin }), changed)
  const cleared = await f.request(forget(changed))
  assert.deepEqual(cleared.entries, [])
  await assert.rejects(f.request(fromOrder))
  await assert.rejects(f.request({ ...fromOrder, revision: cleared.revision }), /交付/)
  assert.equal(f.ledger().totals.used, 0)
})

test('M79 版本加入授权指纹，错误更正不打断任务，成功更正只停止引用旧目录的单', async (t) => {
  const seen = []
  const f = fixture(t, async (_, { body }) => {
    seen.push(JSON.parse(body))
    return call('finish', { text: '已完成' })
  })
  f.ledger({ action: 'limit', target: '', calls: 5, usd: null })
  const lin = await recorded(f)
  const empty = await f.request({ op: 'memory', ...lin })
  const one = await f.request(save(empty))
  const ref1 = ref(one)
  const grant = { ...order, memories: [ref1] }
  for (const memories of [
    [], [lin], [ref(empty)], [ref1, ref1], [{ ...ref1, text: '我伪造的正文' }],
    [{ ...ref1, owner: 'he' }], [{ ...ref1, session: 'other' }], [null],
  ]) await assert.rejects(f.request({ ...order, memories }))
  await assert.rejects(f.request({ ...grant, engine: 'local' }))
  await assert.rejects(f.request({ ...order, memoryIndex: [info.title] }))
  const release = f.gate('lin')
  await f.request(grant)
  await f.request({ ...order, id: 'plain' })
  await assert.rejects(f.request(order), /同编号/)
  await assert.rejects(f.request(save(empty)))
  await assert.rejects(f.request(save(one)))
  const before = (await f.request()).tasks
  assert.ok(before.every((job) => job.phase === 'queued'))
  assert.deepEqual(before[0].memoryOwners, ['lin'])
  assert.ok(!JSON.stringify(before).includes(ref1.revision))
  const updated = await f.request(save(one, { ...info, id: one.entries[0].id, text: '先核对版本。' }))
  await assert.rejects(f.request({ ...grant, id: 'stale' }), /长期记忆/)
  await f.request(grant)
  const after = (await f.request()).tasks
  assert.deepEqual(after.map((q) => q.phase), ['stopped', 'queued'])
  assert.ok(after[0].history.some((e) => e.type === 'revoke' && e.text.includes('长期记忆')))
  assert.ok(!after[1].history.some((e) => e.type === 'revoke'))
  await release()
  await f.read(done('plain'))
  await f.request({ ...order, id: 'new', memories: [ref(updated)] })
  await f.read(done('new'))
  assert.equal(seen.length, 2)
  assert.ok(!JSON.stringify(seen[0]).includes(info.title))
  assert.ok(JSON.stringify(seen[1]).includes(info.title))
  assert.ok(!JSON.stringify(seen).includes(info.text))
  assert.equal(f.ledger().totals.used, 2)
})

test('M79 遗忘中断在途模型，保留待核账，迟到结果和重启均不会重发', async (t) => {
  const pending = Promise.withResolvers()
  const began = Promise.withResolvers()
  let count = 0
  const f = fixture(t, async (_, { signal }) => {
    count++
    began.resolve(signal)
    return pending.promise
  })
  f.ledger({ action: 'limit', target: '', calls: 4, usd: null })
  const lin = await recorded(f)
  const one = await f.request(save(await f.request({ op: 'memory', ...lin })))
  await f.request({ ...order, memories: [ref(one)] })
  const signal = await began.promise
  const removed = await f.request(forget(one))
  assert.deepEqual(removed.entries, [])
  assert.equal(signal.aborted, true)
  pending.resolve(call('finish', { text: '迟到的交付' }))
  await new Promise((resolve) => setImmediate(resolve))
  const original = (await f.request()).tasks[0]
  assert.equal(original.phase, 'uncertain')
  f.close()
  f.open()
  const after = (await f.request()).tasks[0]
  assert.equal(after.pending.id, original.pending.id)
  assert.equal(after.phase, 'uncertain')
  assert.ok(!JSON.stringify(after).includes('迟到的交付'))
  assert.equal(count, 1)
})

test('M79 八人目录不取工作快照或正文，只有展开本人清单时才加载摘要', async (t) => {
  const scope = { client: '2'.repeat(48), company: 'studio' }
  const members = Array.from({ length: 8 }, (_, i) => ({ owner: 'staff' + i, session: 's' + i }))
  const revision = 'c'.repeat(32)
  let detailed = 0
  const deny = () => assert.fail('查询记忆不应加载工作快照或调度工作')
  const memory = {
    index: (_, owner, session) => ({
      owner, session, revision, titles: Array.from({ length: 8 }, (_, i) => '核对' + i),
    }),
    list: (_, owner, session) => {
      detailed++
      return { owner, session, revision, entries: [{ id: 'd'.repeat(32), ...info, updated: 1 }] }
    },
  }
  const request = workOrders({
    store: { memory, read: deny, revision: deny }, snapshot: deny, runtime: { kick: deny },
    available: () => true,
  })
  const index = await request({ ...scope, op: 'memoryIndex', members })
  assert.ok(validMemoryIndex(index, members))
  assert.equal(detailed, 0)
  assert.ok(!JSON.stringify(index).includes(info.text))
  t.diagnostic('8 名员工各 8 个合成标题，目录响应 ' + Buffer.byteLength(JSON.stringify(index)) + ' 字节')
  assert.ok(validMemoryList(
    await request({ ...scope, op: 'memory', ...members[0] }), members[0].owner, members[0].session,
  ))
  assert.equal(detailed, 1)
})

test('M79 同事撤回本人目录时停止整棵工作树，重启不会唤醒已撤回的分项', async (t) => {
  const f = fixture(t, async () => call('request_review', { to: 'he', text: '请核对日期' }))
  f.ledger({ action: 'limit', target: '', calls: 6, usd: null })
  const he = await recorded(f, 'he')
  const one = await f.request(save(await f.request({ op: 'memory', ...he })))
  const release = f.gate('he')
  await f.request({
    ...order, employees: people.slice(0, 2),
    routes: [...order.routes, { ...order.routes[0], owner: 'he' }],
    memories: [ref(one)],
  })
  await f.read((tasks) => tasks.length === 2 && tasks[0].phase === 'waiting')
  await f.request(forget(one))
  await release()
  f.close()
  f.open()
  const board = await f.request()
  assert.deepEqual(board.tasks.map((q) => q.phase), ['stopped', 'stopped'])
  assert.equal(board.tasks[1].attempts, 0)
  assert.ok(!JSON.stringify(board).includes(info.title))
  assert.equal(f.ledger().totals.used, 1)
})
