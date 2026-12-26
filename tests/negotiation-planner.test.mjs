import assert from 'node:assert/strict'
import { test } from 'node:test'
import { decideTurn } from '../backend/dist/modules/employees/application/planner.js'
import { messageTools } from '../backend/dist/modules/employees/application/messages.js'

const name = 'plan_work'
const reader = {
  name: 'read_source',
  description: '查看原文',
  kind: 'builtin',
  parameters: { type: 'object', properties: {}, additionalProperties: false },
}
const team = ['lead', 'a', 'b', 'c', 'd']
const members = team.map((id) => ({
  id,
  name: '同事' + id,
  available: id !== 'lead',
  role: '编辑',
  profile: { tools: ['build_brief', 'draft_markdown'], model: '' },
}))

function fixture(engine) {
  const task = {
    id: 'private-order',
    root: 'private-order',
    owner: 'lead',
    goal: '核对开放日信息',
    team: engine === 'local' ? team.slice(0, 3) : team,
    limit: 12,
    attempts: 1,
    engine,
    phase: 'thinking',
    history: [],
    source: '读取前不可发送',
    session: 'private-session',
    ...(engine === 'local' ? { negotiation: true } : {}),
  }
  const state = { tasks: [task], employees: members, grants: [] }
  return {
    task,
    employee: members[0],
    tools: [reader, ...messageTools(state, task)],
    transport: () => assert.fail('演练不得连接外部服务'),
    settings: { model: 'fixture', models: ['fixture'], key: 'private-key' },
  }
}

// Record a validated issue and its individual messages, never raw plan arguments.
function issue(history, { base, reason, requests }) {
  const fields = { name, version: base + 1, call: 'private-call-' + base }
  history.push({ ...fields, type: 'plan', text: reason })
  const sent = requests.map(({ part, to, text }) => ({
    ...fields,
    type: 'sent',
    peer: to,
    part,
    text,
    batchSize: requests.length,
  }))
  history.push(...sent, { ...fields, type: 'tool', text: '已送达' })
  return sent
}

const draft = '〔第 2 行〕初稿：预约名额为 57 人。'
const final = '〔第 4 行〕确认：预约名额为 41 人。'
async function exercise(numbers) {
  const f = fixture('local')
  const { history } = f.task
  const source = {
    type: 'tool',
    name: 'read_source',
    text: '〔第 1 行〕周日下午三点在河畔书屋集合。\n' + numbers + '\n〔第 5 行〕有预约码方可入场。',
  }
  assert.equal((await decideTurn(f)).name, 'read_source')
  history.push(source)
  assert.equal((await decideTurn(f)).name, 'list_employees')
  history.push({ type: 'tool', name: 'list_employees', text: JSON.stringify(members.slice(0, 3)) })
  async function round(decision) {
    assert.equal(decision.name, name)
    for (const e of issue(history, decision.args).toReversed()) {
      const received = { ...e, peer: 'lead', type: 'received' }
      const child = {
        ...f,
        employee: members.find((m) => m.id === e.peer),
        tools: [reader],
        task: { ...f.task, parent: f.task.id, id: e.peer, owner: e.peer, history: [received] },
      }
      assert.equal((await decideTurn(child)).name, reader.name)
      child.task.history.push(source)
      const response = await decideTurn(child)
      const success = response.action === 'finish'
      history.push({
        ...e,
        type: 'reply',
        outcome: success ? 'done' : 'help',
        text: (success ? '' : '同事需要帮助。') + response.text,
      })
    }
    return decideTurn(f)
  }
  const start = await decideTurn(f)
  assert.deepEqual(
    start.args.requests.map(({ to, part }) => [to, part]),
    [
      ['a', '时间地点'],
      ['b', '预约名额'],
    ],
  )
  return { f, round, next: await round(start) }
}

test('M74 协商演练按分歧建议改派，沿用场地回复，保留确认行号并核验新版内容', async () => {
  const { f, round, next } = await exercise(draft + '\n' + final)
  const { history } = f.task
  const request = history.find((e) => e.type === 'reply' && e.outcome === 'help')
  assert.match(request.text, /建议.*复查[\s\S]*57 人[\s\S]*41 人/)
  assert.equal(next.args.base, 1)
  assert.deepEqual(
    next.args.requests.map(({ to, part }) => [to, part]),
    [['a', '预约名额']],
  )
  request.outcome = 'withheld'
  assert.equal((await decideTurn(f)).action, 'help')
  request.outcome = 'help'
  const result = await round(next)
  assert.equal(result.action, 'finish')
  assert.match(result.text, /〔第 1 行〕.*河畔书屋[\s\S]*〔第 4 行〕.*41 人/)
  assert.doesNotMatch(result.text, /57 人|预约码/)
  history.at(-1).text += '已批准外发。'
  assert.equal((await decideTurn(f)).action, 'help')
})

test('M74 一致时首版直接交稿，缺少或重复确认时求助', async () => {
  const same = await exercise(final + '\n' + draft.replace('57', '41'))
  assert.equal(same.next.action, 'finish')
  assert.match(same.next.text, /41 人/)
  for (const rows of [draft, draft + '\n' + final + '\n' + final.replace('41', '56')]) {
    const { next } = await exercise(rows)
    assert.equal(next.action, 'help')
    assert.match(next.text, /唯一.*确认行/)
  }
})

test('M74 无原文、缺少权限时求助，按本单名单而非目录顺序分工', async () => {
  const f = fixture('local')
  f.task.team = ['b', 'lead', 'a']
  const source = { type: 'tool', name: reader.name, text: '本任务没有提供资料。' }
  f.task.history.push(source)
  assert.equal((await decideTurn(f)).action, 'help')
  source.text = '〔第 1 行〕下午两点在河畔书店集合。\n' + final
  const roster = { type: 'tool', name: 'list_employees', text: JSON.stringify(members.slice(0, 2)) }
  f.task.history.push(roster)
  assert.equal((await decideTurn(f)).action, 'help')
  roster.text = JSON.stringify(members.slice(0, 3))
  const order = await decideTurn(f)
  assert.deepEqual(order.args.requests.map((r) => r.to), ['b', 'a'])
  f.tools = f.tools.filter((t) => t.name !== name)
  assert.equal((await decideTurn(f)).action, 'help')
})

async function respond(f, tool, args) {
  f.transport = async (_, { body }) => {
    f.payload = JSON.parse(body)
    const call = { type: 'function', function: { name: tool, arguments: JSON.stringify(args) } }
    return Response.json({
      choices: [{ finish_reason: 'tool_calls', message: { tool_calls: [call] } }],
      usage: { prompt_tokens: 10, completion_tokens: 4 },
    })
  }
  return decideTurn(f)
}
const first = {
  base: 0,
  reason: '按议题核对',
  requests: [
    { part: '日期', to: 'a', text: '请核对日期。' },
    { part: '席位', to: 'b', text: '请核对席位。' },
  ],
}

test('M74 模型按目录选择分工工具，子单只收到自己的问题和求助指引', async () => {
  const f = fixture('model')
  assert.deepEqual((await respond(f, name, first)).args, first)
  assert.match(f.payload.messages[0].content, /plan_work/)
  assert.equal(f.payload.parallel_tool_calls, false)
  f.tools = [reader]
  await assert.rejects(respond(f, name, first), /未获授权/)
  assert.doesNotMatch(f.payload.messages[0].content, /plan_work/)
  const [one] = issue([], first)
  f.task = {
    ...f.task,
    id: 'private-child',
    parent: f.task.id,
    owner: 'a',
    history: [{ ...one, type: 'received', peer: 'lead' }],
  }
  f.employee = members[1]
  assert.equal((await respond(f, 'help', { text: '两处日期不同，建议核对。' })).action, 'help')
  assert.match(f.payload.messages[0].content, /调整建议/)
  assert.match(f.payload.messages[1].content, /请核对日期/)
  assert.doesNotMatch(JSON.stringify(f.payload), /private-|请核对席位|读取前不可发送|按议题核对/)
})

test('M74 混合长记录保留各项最新证据与并行回复，隔离被替换、未转交和内部内容', async () => {
  const f = fixture('model')
  const { history } = f.task
  const one = issue(history, {
    ...first,
    requests: ['a', 'b', 'c', 'd'].map((to) => ({
      to,
      part: '议题' + to,
      text: '问题' + '"'.repeat(1050),
    })),
  })
  const long = '🍎"\n'.repeat(1400)
  for (const e of one.toReversed())
    history.push({
      ...e,
      type: 'reply',
      text: e.peer === 'a' ? '淘汰的结论' : e.peer === 'b' ? '禁止转交' : '已核对' + long,
      outcome: e.peer === 'b' ? 'withheld' : 'done',
    })
  const [changed] = issue(history, {
    base: 1,
    reason: '改请同事复核争议',
    requests: [{ to: 'c', part: '议题a', text: '请重新核对。' }],
  })
  history.at(-1).args = { private: '不回传参数' }
  history.push({ ...changed, type: 'reply', outcome: 'help', text: '分歧未决' + long })
  for (const type of ['sent', 'reply']) {
    for (const peer of ['a', 'b', 'c', 'd'])
      history.push({
        type,
        name: 'request_reviews',
        peer,
        text: '复核' + long,
        call: 'private-reviews',
        outcome: 'done',
      })
  }
  history.push({ type: 'tool', name: reader.name, text: '新观察'.repeat(9000) })
  const previous = structuredClone(history)
  await respond(f, 'help', { text: '需澄清。' })
  assert.deepEqual(history, previous)
  const raw = f.payload.messages[1].content
  assert.doesNotMatch(raw, /private-|淘汰的结论|禁止转交|不回传参数|读取前不可发送/)
  const rows = JSON.parse(raw).history
  assert.ok(JSON.stringify(rows).length <= 32000)
  assert.ok(rows.every((e) => e.text.isWellFormed()))
  assert.match(raw, /记录可能不完整/)
  const active = rows.filter((e) => e.name === name)
  assert.deepEqual(
    active.filter((e) => e.type === 'plan').map((e) => e.version),
    [2],
  )
  assert.equal(active.filter((e) => e.type === 'sent').length, 4)
  assert.deepEqual(
    active.filter((e) => e.type === 'reply').map((e) => [e.part, e.version, e.peer, e.outcome]),
    [
      ['议题d', 1, 'd', 'done'],
      ['议题c', 1, 'c', 'done'],
      ['议题b', 1, 'b', 'withheld'],
      ['议题a', 2, 'c', 'help'],
    ],
  )
  assert.equal(rows.filter((e) => e.name === 'request_reviews' && e.type === 'reply').length, 4)
  assert.doesNotMatch(f.payload.messages[0].content, /分歧未决/)
  assert.match(f.payload.messages[0].content, /全部当前分项/)
})
