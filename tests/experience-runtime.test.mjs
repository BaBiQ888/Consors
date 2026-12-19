import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { fixture, people, key, call, settings } from './work-order-fixture.mjs'
import { experienceCommand } from '../backend/dist/modules/employees/application/experience-commands.js'

const lesson = '优先核对修订日期，再引用最新版。'
const order = {
  op: 'submit',
  id: 'origin',
  owner: 'lin',
  engine: 'local',
  source: '旧材料仅在本单可见。',
  goal: '核对条目',
  employees: people.slice(0, 1),
  grants: [],
  limit: 6,
  approved: true,
}
function model(id, experience, employees = order.employees) {
  return {
    ...order,
    id,
    experience,
    engine: 'model',
    goal: id,
    source: '当期资料',
    employees,
    routes: employees.map(({ id }) => ({
      owner: id,
      model: settings.model,
      alias: settings.model,
      destination: new URL(settings.endpoint).origin,
    })),
  }
}
const completed = (id) => (tasks) => tasks.some((t) => t.id === id && t.phase === 'done')
const ref = ({ owner, session, id }) => ({ owner, session, id })
async function seed(f) {
  await f.request(order)
  const { tasks } = await f.read(completed(order.id))
  const scope = { owner: order.owner, session: tasks[0].session }
  const save = {
    op: 'remember',
    ...scope,
    source: order.id,
    approved: true,
    text: lesson,
    kind: 'manual',
  }
  const {
    entries: [row],
  } = await f.request(save)
  return { scope, save, row, grant: ref(row) }
}
function controlled(t, decide) {
  const seen = []
  const f = fixture(t, async (_url, opts) => {
    const { messages, tools } = JSON.parse(opts.body)
    const data = {
      ...JSON.parse(messages.at(-1).content),
      system: messages[0].content,
      tools: tools.map((a) => a.function.name),
    }
    seen.push(data)
    return decide(data, opts.signal)
  })
  f.ledger({ action: 'limit', target: '', calls: 20, usd: null })
  return { ...f, seen }
}

test('M75 员工自主提议，完成后仍需本人会话及用户原样确认，重复提交不新增', async (t) => {
  const f = controlled(t, ({ history }) =>
    history.length
      ? call('finish', { text: '已交付' })
      : call('propose_experience', { text: lesson }),
  )
  await f.request(model('first'))
  const {
    tasks: [task],
  } = await f.read(completed('first'))
  const scope = { owner: task.owner, session: task.session }
  const list = { op: 'experience', ...scope }
  assert.deepEqual((await f.request(list)).entries, [])
  assert.ok(!JSON.stringify(f.seen[1]).includes(lesson))
  assert.ok(!f.seen[1].tools.includes('propose_experience'))
  const save = {
    op: 'remember',
    ...scope,
    approved: true,
    source: 'first',
    kind: 'proposal',
    text: lesson,
  }
  for (const change of [
    { approved: false },
    { owner: 'he' },
    { session: 'old' },
    { text: '篡改' },
    { source: 'another' },
    { kind: 'bad' },
  ])
    await assert.rejects(f.request({ ...save, ...change }))
  const rows = await f.request(save)
  assert.equal(rows.entries.length, 1)
  assert.deepEqual(await f.request(save), rows)
  await assert.rejects(f.request({ ...list, company: 'other' }))
  await assert.rejects(f.request({ ...list, client: 'b'.repeat(48) }))
  await f.request({ op: 'remove', id: 'first', approved: true })
  f.close()
  f.open()
  assert.deepEqual(await f.request(list), rows)
  assert.ok(!JSON.stringify(await f.request()).includes(lesson))
  assert.equal(f.ledger().totals.used, 2)
})

test('M75 按需读取后可改变下一步，未选、跳过和末轮不读取，重启不复制正文', async (t) => {
  const f = controlled(t, ({ goal, history, tools }) => {
    if (goal === 'consult' && !history.length && tools.includes('recall_experience'))
      return call('recall_experience')
    if (history.some((e) => e.text === lesson)) return call('help', { text: '缺少修订日期' })
    return call('finish', { text: '普通交付' })
  })
  const { grant } = await seed(f)
  f.close()
  f.open()
  for (const id of ['skip', 'last', 'none', 'consult']) {
    const req = model(id, id === 'none' ? undefined : [grant])
    if (id === 'last') req.limit = 1
    await f.request(req)
    await f.read((tasks) =>
      tasks.some(
        (t) => t.id === id && (id === 'consult' ? t.phase === 'help' : t.phase === 'done'),
      ),
    )
  }
  assert.deepEqual(
    f.seen.map((x) => x.tools.includes('recall_experience')),
    [true, false, false, true, false],
  )
  assert.deepEqual(
    f.seen.map((x) => JSON.stringify(x).includes(lesson)),
    [false, false, false, false, true],
  )
  assert.ok(!f.seen.some((x) => x.system.includes(lesson)))
  assert.ok(!JSON.stringify(f.seen).includes(grant.id))
  assert.ok(!JSON.stringify(f.seen).includes(order.source))
  const board = await f.request()
  assert.deepEqual(board.tasks.at(-1).experienceOwners, ['lin'])
  assert.equal(board.tasks[0].experienceOwners, undefined)
  assert.equal(board.tasks.at(-1).result, '缺少修订日期')
  assert.equal(new Set(board.tasks.map((t) => t.session)).size, 1)
  assert.ok(!JSON.stringify(board).includes(lesson))
  assert.ok(!JSON.stringify(board).includes(grant.id))
  f.close()
  const db = new DatabaseSync(f.path)
  try {
    const body = db.prepare('SELECT body FROM m72_state WHERE scope=?').get(key).body
    assert.ok(body.includes(grant.id))
    assert.ok(!body.includes(lesson))
  } finally {
    db.close()
    f.open()
  }
  assert.equal(f.ledger().totals.used, 5)
})

test('M75 协作中只有选中的同事可读取，负责人只收到任务答复', async (t) => {
  const f = controlled(t, ({ employee, history }) => {
    if (employee === '阿禾') {
      if (!history.length) return call('list_employees')
      if (!history.some((h) => h.type === 'reply'))
        return call('request_review', { to: 'lin', text: '核查变动' })
      return call('finish', { text: '已汇总' })
    }
    if (!history.some((h) => h.name === 'recall_experience')) return call('recall_experience')
    return call('finish', { text: '已核实' })
  })
  const { grant } = await seed(f)
  const req = { ...model('team', [grant], people.slice(0, 2)), owner: 'he', limit: 7 }
  await f.request(req)
  await f.read(completed('team'))
  const leader = f.seen.filter((d) => d.employee === '阿禾')
  assert.ok(leader.every((x) => !x.tools.includes('recall_experience')))
  assert.ok(!JSON.stringify(leader).includes(lesson))
  assert.ok(leader.at(-1).history.some((e) => e.type === 'reply' && e.text.includes('已核实')))
  assert.ok(f.seen.some((x) => x.employee === '林夏' && x.history.some((e) => e.text === lesson)))
})

test('M75 拒绝伪造、越权和跨单重放，遗忘仅停止关联工作树，迟到回执不能重发', async (t) => {
  let abort
  const f = controlled(t, ({ goal }, signal) => {
    if (goal !== 'live') return call('finish', { text: '交付' })
    return new Promise((resolve) => {
      abort = signal
      signal.addEventListener('abort', () => resolve(call('finish', { text: '迟到' })), {
        once: true,
      })
    })
  })
  const { grant, save, scope } = await seed(f)
  for (const refs of [
    [],
    [grant, grant],
    [{ ...grant, id: 'fake' }],
    [{ ...grant, text: lesson }],
    [{ ...grant, session: 'old' }],
    [{ ...grant, owner: 'he' }],
  ])
    await assert.rejects(f.request(model('denied', refs)))
  await assert.rejects(f.request({ ...order, id: 'local', experience: [grant] }))
  await assert.rejects(f.request({ ...order, id: 'msg_' + 'a'.repeat(32) }))
  await f.request(model('live', [grant]))
  await f.read((tasks) => abort && tasks.at(-1).phase === 'thinking')
  await assert.rejects(f.request(model('live')))
  const release = f.gate('he')
  await f.request({ ...model('other', undefined, people.slice(1, 2)), owner: 'he' })
  const forget = { op: 'forget', ...grant, approved: true }
  await assert.rejects(f.request({ ...forget, approved: false }))
  assert.equal(abort.aborted, false)
  assert.deepEqual(await f.request(forget), { entries: [], forgotten: ['origin'] })
  assert.ok(abort.aborted)
  await release()
  const board = await f.read(completed('other'))
  assert.equal(board.tasks.find((t) => t.id === 'live').phase, 'uncertain')
  await assert.rejects(f.request(save))
  await assert.rejects(f.request(model('expired', [grant])))
  f.close()
  f.open()
  assert.deepEqual(await f.request({ op: 'experience', ...scope }), {
    entries: [],
    forgotten: ['origin'],
  })
  assert.equal((await f.request()).tasks.find((t) => t.id === 'live').phase, 'uncertain')
  assert.equal(f.seen.length, 2)
})

test('M75 经验列表独立读取，屏蔽分支及后代不允许另存经验', () => {
  const owner = 'lin',
    session = 's'
  const root = {
    id: 'r',
    root: 'r',
    phase: 'done',
    history: [{ type: 'reply', outcome: 'withheld', peer: owner, call: 'c' }],
  }
  const child = {
    ...root,
    id: 'child',
    owner,
    session,
    parent: 'r',
    history: [{ type: 'received', call: 'c' }],
  }
  const grand = { ...child, id: 'grand', parent: child.id }
  const store = {
    experience: { list: () => [], forgotten: () => [] },
    read: () => assert.fail('经验列表不应加载工作单'),
  }
  const d = { op: 'experience', owner, session }
  assert.deepEqual(experienceCommand({ store, d }), { entries: [], forgotten: [] })
  store.read = () => ({ tasks: [root, child, grand] })
  for (const source of ['child', 'grand'])
    assert.throws(
      () =>
        experienceCommand({
          store,
          d: { ...d, op: 'remember', source, kind: 'manual', approved: true, text: lesson },
        }),
      /可见/,
    )
})
