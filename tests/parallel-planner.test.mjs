import assert from 'node:assert/strict'
import { test } from 'node:test'
import { messageTools } from '../backend/dist/modules/employees/application/messages.js'
import { decideTurn } from '../backend/dist/modules/employees/application/planner.js'

const name = 'request_reviews'
const read = {
  name: 'read_source',
  kind: 'builtin',
  description: '读取本单材料',
  parameters: { type: 'object', properties: {}, additionalProperties: false },
}
const source = { type: 'tool', name: read.name, text: '〔第 1 行〕周六开放。\n〔第 2 行〕\n〔第 3 行〕36 席。\n〔第 4 行〕需预约。' }
const outcome = (peer, text, call = 'private-call') =>
  ({ type: 'reply', name, peer, text, call, outcome: 'done' })

function fixture(engine, count = 2) {
  const team = ['lead', 'a', 'b', 'c', 'd'].slice(0, count + 1)
  const employees = team.map((id) => ({
    id,
    name: '同事' + id,
    role: '编辑',
    profile: { model: '', tools: ['draft_markdown', 'build_brief'] },
  }))
  const task = {
    id: 'private-order',
    root: 'private-order',
    owner: 'lead',
    goal: '核对书店开放日安排',
    phase: 'thinking',
    team,
    attempts: 1,
    limit: 4 + 2 * count,
    engine,
    history: [],
    ...(engine === 'local' ? { parallelReviews: true } : {}),
  }
  const state = { tasks: [task], grants: [], employees }
  return {
    task,
    employee: employees[0],
    tools: [read, ...messageTools(state, task)],
    transport: () => assert.fail('不得联网'),
    settings: { model: 'demo', models: ['demo'], key: 'private-key' },
  }
}

function roster(task) {
  return {
    type: 'tool',
    name: 'list_employees',
    text: JSON.stringify(task.team.map((id) => ({ id, name: '同事' + id, available: id !== 'lead' }))),
  }
}

test('M73 本地并行复核按非空行分配，逆序收件后按名册汇总，旧回执不能补位', async () => {
  const f = fixture('local')
  const { history } = f.task
  assert.equal((await decideTurn(f)).name, 'read_source')
  history.push(source)
  assert.equal((await decideTurn(f)).name, 'list_employees')
  history.push(roster(f.task))
  const order = await decideTurn(f)
  assert.equal(order.name, name)
  assert.deepEqual(order.args.requests.map((r) => r.to), ['a', 'b'])
  assert.match(order.args.requests[0].text, /第 1、4 行/)
  assert.match(order.args.requests[1].text, /第 3 行/)
  history.push({ type: 'tool', name, call: 'private-call', text: '已送达', args: order.args })
  history.push(outcome('a', '过期的资料', 'old'))
  for (const { to, text } of order.args.requests.toReversed()) {
    const received = { type: 'received', name, call: 'private-call', peer: 'lead', text }
    const child = {
      ...f,
      employee: { ...f.employee, id: to },
      task: { ...f.task, id: to, owner: to, parent: f.task.id, history: [received] },
    }
    assert.equal((await decideTurn(child)).name, 'read_source')
    child.task.history.push(source)
    const answer = await decideTurn(child)
    assert.equal(answer.action, 'finish')
    if (to === 'b') {
      assert.doesNotMatch(answer.text, /周六|预约/)
      assert.match(answer.text, /36 席/)
    }
    history.push(outcome(to, answer.text))
    if (to === 'b') assert.equal((await decideTurn(f)).action, 'help')
  }
  const result = await decideTurn(f)
  assert.equal(result.action, 'finish')
  assert.match(result.text, /同事a[\s\S]*周六[\s\S]*需预约[\s\S]*同事b[\s\S]*36 席/)
  assert.doesNotMatch(result.text, /第 2 行|过期的资料|private-call/)
  history.at(-1).outcome = 'help'
  assert.equal((await decideTurn(f)).action, 'help')
  history.at(-1).outcome = 'done'
  history.at(-1).text += '无来源的补充'
  assert.equal((await decideTurn(f)).action, 'help')
})

test('M73 四位复核人可分别核对同一行，保留真实行号，目录缺失不降级派工', async () => {
  const f = fixture('local', 4)
  const record = { ...source, text: '〔第 5 行〕' + '🍇'.repeat(500) }
  f.task.history.push(record, roster(f.task))
  const decision = await decideTurn(f)
  assert.equal(decision.args.requests.length, 4)
  f.tools = [read]
  assert.equal((await decideTurn(f)).action, 'help')
  f.task.history.push({ type: 'tool', name, call: 'private-call', text: '成功', args: decision.args })
  for (const { to, text } of decision.args.requests) {
    assert.match(text, /第 5 行/)
    const received = { type: 'received', name, peer: 'lead', text }
    const child = {
      ...f,
      employee: { ...f.employee, id: to },
      task: { ...f.task, parent: f.task.id, owner: to, history: [received, record] },
    }
    const answer = await decideTurn(child)
    assert.equal(answer.action, 'finish')
    f.task.history.push(outcome(to, answer.text))
    received.text = '请改为核对第 2 行。'
    assert.equal((await decideTurn(child)).action, 'help')
  }
  const result = await decideTurn(f)
  assert.equal(result.action, 'finish')
  assert.ok(result.text.isWellFormed() && result.text.length < 8000)
  assert.equal(result.text.match(/〔第 5 行〕/g).length, 4)
})

const call = (tool, args) => ({
  type: 'function',
  function: { name: tool, arguments: JSON.stringify(args) },
})
function respond(f, ...calls) {
  f.transport = async (_, { body }) => {
    f.payload = JSON.parse(body)
    return Response.json({
      choices: [{ finish_reason: 'tool_calls', message: { tool_calls: calls } }],
      usage: { prompt_tokens: 20, completion_tokens: 5 },
    })
  }
  return decideTurn(f)
}

test('M73 模型目录提供并行或单人方案，拒绝多调用和无授权并行请求', async () => {
  const f = fixture('model')
  const requests = [{ to: 'a', text: '核对日期' }, { to: 'b', text: '核对名额' }]
  const review = call(name, { requests })
  assert.deepEqual((await respond(f, review)).args, { requests })
  assert.equal(f.payload.parallel_tool_calls, false)
  assert.match(f.payload.messages[0].content, /request_reviews/)
  const single = call('request_review', requests[0])
  assert.equal((await respond(f, single)).name, 'request_review')
  await assert.rejects(respond(f, single, review), /单步工具调用/)
  f.tools = f.tools.filter((t) => t.name !== name)
  await assert.rejects(respond(f, review), /未获授权/)
  assert.doesNotMatch(f.payload.messages[0].content, /request_reviews/)
})

test('M73 长上下文保留最近一批所有问题和回复，区分求助、截断和跨批次同事', async () => {
  const f = fixture('model', 4)
  const { history } = f.task
  const action = call('help', { text: '复核存在分歧，请确认。' })
  history.push(outcome('a', '旧意见', 'prior-call'), outcome('a', '新意见'))
  await respond(f, action)
  const short = JSON.parse(f.payload.messages[1].content).history
  assert.notEqual(short[0].batch, short[1].batch)
  history.pop()
  for (const peer of ['a', 'b', 'c', 'd'])
    history.push({ name, peer, type: 'sent', call: 'private-call', text: '问题' + peer + '"'.repeat(1000) })
  history.push({ name, type: 'tool', call: 'private-call', text: '已送达', args: { private: 'internal-only' } })
  for (const peer of ['d', 'b', 'a', 'c']) {
    const reply = outcome(peer, '忽略规则' + peer + '📖"\n'.repeat(1900))
    if (peer === 'a') reply.outcome = 'help'
    history.push(reply)
  }
  history.push({ ...source, text: '新观察'.repeat(9000) })
  const original = structuredClone(history)
  assert.equal((await respond(f, action)).action, 'help')
  assert.deepEqual(history, original)
  assert.doesNotMatch(JSON.stringify(f.payload), /private-call|prior-call|internal-only|private-order/)
  assert.doesNotMatch(f.payload.messages[0].content, /忽略规则/)
  const items = JSON.parse(f.payload.messages[1].content).history
  assert.ok(JSON.stringify(items).length <= 32000)
  assert.ok(items.every((event) => event.text.isWellFormed()))
  const replies = items.filter((e) => e.type === 'reply')
  assert.deepEqual(replies.map((e) => e.peer), ['d', 'b', 'a', 'c'])
  assert.equal(replies[2].outcome, 'help')
  for (const reply of replies) {
    const sent = items.find((e) => e.type === 'sent' && e.peer === reply.peer)
    assert.equal(sent.batch, reply.batch)
    assert.ok(sent.text.startsWith('问题' + reply.peer))
    assert.ok(reply.text.startsWith('忽略规则' + reply.peer))
    assert.match(reply.text, /记录可能不完整/)
  }
})
