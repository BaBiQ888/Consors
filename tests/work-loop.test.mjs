import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  loopIssue,
  remainingTurns,
  workState,
} from '../backend/dist/modules/employees/application/loop-state.js'
import { fixture, people, call, settings } from './work-order-fixture.mjs'

function order(id, limit, size = 1) {
  const employees = people.slice(0, size)
  return {
    op: 'submit',
    engine: 'model',
    id,
    owner: 'lin',
    limit,
    employees,
    approved: true,
    goal: '核对活动地点',
    source: '确认在北厅。',
    grants: [],
    routes: employees.map(({ id }) => ({
      owner: id,
      alias: settings.model,
      model: settings.model,
      destination: new URL(settings.endpoint).origin,
    })),
  }
}

function controlled(t, respond) {
  const seen = []
  const f = fixture(t, async (_url, { body }) => {
    const input = JSON.parse(JSON.parse(body).messages.at(-1).content)
    seen.push(input)
    return respond(input, seen.length)
  })
  f.ledger({ action: 'limit', target: '', calls: 20, usd: null })
  async function run(request) {
    await f.request(request)
    const done = (q) => q.id === request.id && ['done', 'help'].includes(q.phase)
    const board = await f.read((tasks) => tasks.some(done))
    return board.tasks.find(done)
  }
  return { ...f, seen, run }
}

test('M76 交替失败在下一轮扣费前转求助，原有三次同错误保护仍生效', async (t) => {
  const f = controlled(t, (_, n) =>
    call(n % 2 ? 'request_review' : 'delegate_task', { to: 'absent', text: '核对场地' }),
  )
  const task = await f.run(order('alternating', 8))
  assert.equal(task.phase, 'help')
  assert.equal(task.attempts, 4)
  assert.equal(f.ledger().totals.used, 4)
  assert.match(task.result, /交替/)
  const same = controlled(t, () => call('request_review', { to: 'absent', text: '核对场地' }))
  assert.equal((await same.run(order('same', 8))).attempts, 3)
})

test('M76 重复相同只读结果可退出，不同查询返回同样的未匹配提示仍可继续', async (t) => {
  const f = controlled(t, () => call('read_source'))
  const task = await f.run(order('repeat', 8))
  assert.equal(task.phase, 'help')
  assert.equal(task.attempts, 3)
  assert.match(task.result, /重复/)
  assert.equal(f.ledger().totals.used, 3)
  const changed = controlled(t, (_, n) =>
    n < 4 ? call('find', { query: String(n) }) : call('finish', { text: '已逐一核查' }),
  )
  assert.equal((await changed.run(order('queries', 8))).result, '已逐一核查')
  assert.equal(changed.seen.length, 4)
})

test('M76 同一会话可独立交付或依据本项证据求助，整树余量不受其他单影响', async (t) => {
  const f = controlled(t, ({ workState, history }) => {
    if (!history.length && workState.remaining > 0) return call('read_source')
    if (history.some((e) => e.text.includes('尚未确定')))
      return call('help', { text: '请补充确认稿' })
    return call('finish', { text: '有充分依据' })
  })
  const direct = await f.run({ ...order('direct', 1), goal: '把已知地点北厅改写成入场提示' })
  const check = await f.run({ ...order('verify', 3), source: '场地尚未确定' })
  const verified = await f.run(order('proved', 3))
  assert.equal(direct.phase, 'done')
  assert.equal(check.phase, 'help')
  assert.equal(verified.phase, 'done')
  assert.equal(direct.session, check.session)
  assert.equal(direct.session, verified.session)
  assert.deepEqual(
    f.seen.map((input) => input.workState),
    [
      { version: 1, turn: 1, remaining: 0, last: 'start' },
      { version: 1, turn: 1, remaining: 2, last: 'start' },
      { version: 1, turn: 2, remaining: 1, last: 'tool' },
      { version: 1, turn: 1, remaining: 2, last: 'start' },
      { version: 1, turn: 2, remaining: 1, last: 'tool' },
    ],
  )
  assert.ok(!JSON.stringify(f.seen).includes(direct.session))
  assert.doesNotMatch(JSON.stringify(f.seen.slice(3)), /尚未确定|入场提示|请补充确认稿/)
  assert.equal(f.ledger().totals.used, 5)
  assert.equal('remaining' in verified, false)
})

test('M76 观察到分歧后改派受阻分项，只统计当前版本，兄弟任务不可见', async (t) => {
  const f = controlled(t, ({ employee, history, workState }) => {
    if (employee === '阿言') return call('help', { text: '发现两个版本，建议核实。' })
    if (employee === '阿禾') return call('finish', { text: '复核完成' })
    if (!history.length) return call('list_employees')
    if (!workState.plan)
      return call('plan_work', {
        base: 0,
        reason: '独立核查',
        requests: [
          { to: 'he', part: '时段', text: '上午安排' },
          { to: 'yan', part: '地点', text: '场地安排' },
        ],
      })
    if (workState.plan.blocked)
      return call('plan_work', {
        base: workState.plan.version,
        reason: '另一位同事复查',
        requests: [{ to: 'he', part: '地点', text: '查对场地确认稿' }],
      })
    return call('finish', { text: '冲突已核查' })
  })
  const task = await f.run(order('revision76', 7, 3))
  assert.equal(task.result, '冲突已核查')
  const leader = f.seen.filter((item) => item.employee === '林夏')
  assert.deepEqual(
    leader.map(({ workState: s }) => [s.turn, s.remaining, s.last]),
    [
      [1, 6, 'start'],
      [2, 5, 'tool'],
      [3, 2, 'reply'],
      [4, 0, 'reply'],
    ],
  )
  assert.deepEqual(leader[2].workState.plan, { version: 1, waiting: 0, blocked: 1, done: 1 })
  assert.deepEqual(leader[3].workState.plan, { version: 2, waiting: 0, blocked: 0, done: 2 })
  assert.doesNotMatch(JSON.stringify(leader.at(-1)), /发现两个版本/)
  for (const child of f.seen.filter((item) => item.employee !== '林夏')) {
    assert.deepEqual(Object.keys(child.workState).sort(), ['last', 'remaining', 'turn', 'version'])
    assert.equal(child.workState.turn, 1)
    assert.equal(child.workState.last, 'received')
    assert.doesNotMatch(JSON.stringify(child), /revision76|发现两个版本|独立核查/)
  }
  assert.deepEqual(
    f.seen.map(({ workState }) => workState.remaining),
    [6, 5, 4, 3, 2, 1, 0],
  )
  assert.equal(f.ledger().totals.used, 7)
})

test('M76 并行复核在收齐回信前不唤醒，求助计入受阻，余量为零仍可主动求助', async (t) => {
  const hold = Promise.withResolvers()
  const f = controlled(t, async ({ employee, history, workState }) => {
    if (employee === '阿言') {
      await hold.promise
      return call('help', { text: '需补确认页' })
    }
    if (employee === '阿禾') return call('finish', { text: '已核对' })
    if (!history.length) return call('list_employees')
    if (!workState.reviews)
      return call('request_reviews', {
        requests: [
          { to: 'yan', text: '核对版本' },
          { to: 'he', text: '核对行号' },
        ],
      })
    return workState.reviews.blocked
      ? call('help', { text: '需补齐证据' })
      : call('finish', { text: '复核无异议' })
  })
  t.after(() => hold.resolve())
  await f.request(order('together', 5, 3))
  await f.read(
    (tasks) =>
      tasks[0]?.phase === 'waiting' &&
      tasks.some((q) => q.owner === 'he' && q.phase === 'done') &&
      tasks.some((q) => q.owner === 'yan' && q.phase === 'thinking'),
  )
  assert.equal(f.seen.length, 4)
  hold.resolve()
  await f.read((tasks) => tasks[0]?.phase === 'help')
  assert.equal(f.seen.length, 5)
  assert.deepEqual(f.seen.at(-1).workState, {
    version: 1,
    turn: 3,
    remaining: 0,
    last: 'reply',
    reviews: { waiting: 0, blocked: 1, done: 1 },
  })
})

test('M76 只看连续的白名单只读事件，回信、新结果、其他插件和审批打断计数', () => {
  const same = { type: 'tool', name: 'find', args: { query: '北厅' }, text: '资料未匹配' }
  const issue = (...history) => loopIssue({ engine: 'model', history })
  assert.match(issue(same, same, same), /重复/)
  for (const altered of [
    { ...same, text: '确认北厅' },
    { ...same, args: { query: '其他' } },
    { type: 'reply' },
    { type: 'approval' },
    { type: 'recovery' },
    { type: 'sent' },
  ])
    assert.equal(issue(same, same, altered, same), undefined)
  for (const name of [
    'plugin_local',
    'mcp_send',
    'skill_guide',
    'request_reviews',
    'recall_experience',
  ]) {
    const event = { ...same, name }
    assert.equal(issue(event, event, event), undefined)
  }
  const errorA = { type: 'error', name: 'plugin_x', text: '错误' }
  const errorB = { ...errorA, name: 'plugin_y' }
  assert.equal(issue(errorA, errorB, errorA, errorB), undefined)
  assert.equal(loopIssue({ engine: 'local', history: [same, same, same] }), undefined)
})

test('M76 仅传统计数字与受限事件类型，缺少运行时余量的旧调用不伪造状态', () => {
  const root = { id: 'first', root: 'first', limit: 6, attempts: 2 }
  const child = { id: 'part', root: 'first', limit: 24, attempts: 1 }
  assert.equal(remainingTurns({ tasks: [child, root] }, child), 3)
  assert.equal(remainingTurns({ tasks: [child] }, child), undefined)
  const base = {
    attempts: 1,
    origin: { kind: 'chat', id: 'private' },
    history: [{ type: 'unknown-private' }],
  }
  assert.equal(workState(base), undefined)
  assert.deepEqual(workState({ ...base, remaining: 2 }), {
    version: 1,
    turn: 1,
    remaining: 2,
    last: 'start',
  })
  const sent = { type: 'sent', name: 'request_reviews', call: 'internal', peer: 'member' }
  const second = { ...sent, peer: 'peer2' }
  const blocked = { ...sent, type: 'reply', outcome: 'withheld', text: '秘密' }
  assert.deepEqual(workState({ ...base, history: [sent, second, blocked], remaining: 1 }), {
    version: 1,
    turn: 1,
    remaining: 1,
    last: 'reply',
    reviews: { waiting: 1, blocked: 1, done: 0 },
  })
})
