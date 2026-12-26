import assert from 'node:assert/strict'
import { test } from 'node:test'
import { decideTurn } from '../backend/dist/modules/employees/application/planner.js'
import { loopIssue } from '../backend/dist/modules/employees/application/loop-state.js'
import { responseTool } from '../backend/dist/modules/employees/application/invitations.js'
import { inviteTTL } from '../backend/dist/modules/employees/application/invitation-journal.js'

const team = ['editor', 'he', 'yan', 'lin', 'lei']
const invite = 'invite_work'
const respond = 'respond_invite'
const tool = (name, kind = 'team') => ({
  name,
  kind,
  description: name,
  parameters: { type: 'object', properties: {}, additionalProperties: false },
})
function fixture(owner = 'editor') {
  return {
    settings: { model: 'fixture', models: ['fixture'], key: 'private-key' },
    employee: {
      id: owner,
      name: '员工' + owner,
      role: '编辑',
      profile: { model: '', tools: ['draft_markdown'] },
    },
    task: {
      owner,
      team,
      id: 'private-' + owner,
      root: 'private-editor',
      phase: 'thinking',
      engine: 'model',
      attempts: 2,
      remaining: 6,
      limit: 12,
      updated: 1000,
      goal: '核对活动通知',
      source: 'private-source',
      history: [],
      session: 'private-session',
      pending: { id: 'private-receipt' },
    },
    tools: [tool('read_source', 'builtin'), tool('inspect_team'), tool(invite)],
  }
}

function choose(f, name = 'help', args = { text: '需要确认场地。' }) {
  return decideTurn({
    ...f,
    transport: async (_, { body }) => {
      f.payload = JSON.parse(body)
      f.input = JSON.parse(f.payload.messages.at(-1).content)
      const call = { type: 'function', function: { name, arguments: JSON.stringify(args) } }
      return Response.json({
        choices: [{ finish_reason: 'tool_calls', message: { tool_calls: [call] } }],
        usage: { prompt_tokens: 15, completion_tokens: 6 },
      })
    },
  })
}

function issue(task, version, requests) {
  const { history } = task
  const fields = { name: invite, version, call: 'private-call-' + version, at: version * 10 }
  history.push({ ...fields, type: 'invitation', text: '邀请依据' + version })
  const sent = requests.map(([peer, part, text]) => ({
    ...fields,
    type: 'sent',
    peer,
    part,
    text,
    expires: fields.at + inviteTTL,
    batchSize: requests.length,
  }))
  history.push(...sent, {
    type: 'tool',
    name: invite,
    call: fields.call,
    text: '已发出',
    args: { private: 'private-invitation' },
  })
  return sent
}

function reply(task, sent, decision, text, outcome = decision === 'accept' ? 'done' : 'help') {
  const { call, version, peer, part, at } = sent
  task.history.push({
    type: 'reply',
    name: invite,
    call,
    version,
    peer,
    part,
    at: at + 2,
    text,
    outcome,
    ...(decision ? { decision } : {}),
  })
}

function recipient() {
  const f = fixture('he')
  const first = {
    name: invite,
    type: 'received',
    call: 'private-incoming',
    at: 1,
    expires: 1 + inviteTTL,
    peer: 'editor',
    version: 2,
    part: '地点',
    text: '请检查会场地址。',
  }
  Object.assign(f.task, {
    parent: f.task.root,
    goal: '请先回应邀请。private-goal',
    history: [first],
  })
  return f
}

test('M82 仅向本轮获准员工介绍可选工具，保留最新团队摘要，允许自行交付', async () => {
  const f = fixture()
  f.task.history.push(
    { type: 'tool', name: 'inspect_team', text: '旧的工作统计' },
    { type: 'tool', name: 'inspect_team', text: '本单两项待办', args: { private: 'private-info' } },
  )
  assert.equal((await choose(f, 'finish', { text: '场地已确认' })).action, 'finish')
  assert.match(f.payload.messages[0].content, /inspect_team.*available/)
  assert.match(f.payload.messages[0].content, /invite_work/)
  assert.match(f.input.history.at(-1).text, /两项待办/)
  assert.doesNotMatch(JSON.stringify(f.payload), /旧的工作统计|private-/)
  f.tools = []
  await assert.rejects(choose(f, invite, {}), /未获授权/)
  assert.doesNotMatch(f.payload.messages[0].content, /inspect_team|invite_work/)
  assert.doesNotMatch(JSON.stringify(f.input), /两项待办/)
})

test('M82 接受前仅投递本人问题，受邀人可以拒绝、提议、接受或求助', async () => {
  const f = recipient()
  const first = f.task.history[0]
  f.tools.push(responseTool(first))
  f.memory = { titles: ['private-title'], observations: new Map() }
  f.experienceText = 'private-method'
  f.employee.profile.system = 'private-preference'
  for (const decision of ['decline', 'counter', 'accept']) {
    const args = { version: first.version, decision, text: '可先核对地图。' }
    assert.deepEqual((await choose(f, respond, args)).args, args)
    assert.deepEqual(
      f.payload.tools.map((t) => t.function.name),
      [respond, 'help'],
    )
    assert.deepEqual(f.input.history, [
      {
        type: 'received',
        name: invite,
        peer: 'editor',
        part: '地点',
        version: 2,
        text: first.text,
      },
    ])
    assert.doesNotMatch(JSON.stringify(f.payload), /private-|read_source|inspect_team|expires/)
    assert.doesNotMatch(f.payload.messages[0].content, /会场地址/)
  }
  await assert.rejects(choose(f, 'read_source', {}), /未获授权/)
  await assert.rejects(choose(f, 'finish', { text: '已完成' }), /未获授权/)
  f.task.history.push({ type: 'error', name: respond, text: 'private-error' })
  assert.equal((await choose(f)).action, 'help')
  assert.match(f.input.history.at(-1).text, /核对版本/)
  assert.doesNotMatch(JSON.stringify(f.payload), /private-/)
  f.tools = []
  delete f.payload
  await assert.rejects(choose(f), (e) => e.unsent === true)
  assert.equal(f.payload, undefined)
})

test('M82 接受后按本项要求工作，子任务自己发出的邀请独立计数', async () => {
  const f = recipient()
  const { history } = f.task
  history[0].text = '"\n'.repeat(595) + '仅确认新地址。'
  const { call, version, part, peer } = history[0]
  history.push(
    {
      type: 'answer',
      name: respond,
      call,
      version,
      part,
      peer,
      at: 2,
      decision: 'accept',
      text: '可以核对。',
    },
    { type: 'tool', name: respond, call: 'private-ack', text: 'private-accepted' },
  )
  assert.equal((await choose(f, 'read_source', {})).name, 'read_source')
  assert.match(f.input.goal, /已接受/)
  assert.equal(f.input.history[0].text, history[0].text)
  assert.deepEqual(
    f.input.history.map((e) => [e.type, e.version]),
    [
      ['received', 2],
      ['answer', 2],
    ],
  )
  assert.equal(f.input.history[1].decision, 'accept')
  assert.equal(f.input.workState.invitations, undefined)
  const [sub] = issue(f.task, 1, [['yan', '地图', '请查地图。']])
  reply(f.task, sub, 'counter', '建议核对主办方通知。')
  await choose(f)
  assert.deepEqual(f.input.workState.invitations, { version: 1, done: 0, blocked: 1, waiting: 0 })
  assert.equal(f.input.history.at(-1).decision, 'counter')
  assert.doesNotMatch(JSON.stringify(f.payload), /private-|请先回应邀请/)
  history[1].version = 1
  await assert.rejects(choose(f), (e) => e.unsent === true)
})

test('M82 改派后保留成功分项和当前回信，超时、拒绝、另案和未转交都有明确状态', async () => {
  const f = fixture()
  const { task } = f
  const [a, b, c, d] = issue(task, 1, [
    ['he', '时间', '请核对时间。'],
    ['yan', '地址', '将被替换的问题'],
    ['lin', '路线', '请核对路线。'],
    ['lei', '海报', '请核对海报。'],
  ])
  reply(task, d, undefined, '禁止转交的原始答复', 'withheld')
  reply(task, c, 'decline', '缺少资质。')
  reply(task, b, 'counter', '将被替换的旧建议')
  reply(task, a, 'accept', '周五十点')
  const [changed] = issue(task, 2, [['he', '地址', '请核对场地通知。']])
  reply(task, changed, 'expired', '协作邀请已超时。')
  task.history.at(-1).at = changed.expires
  task.history.push({
    type: 'tool',
    name: invite,
    call: 'private-merged',
    text: '已合并',
    args: { value: 'private-args' },
  })
  const original = structuredClone(task.history)
  await choose(f)
  assert.deepEqual(task.history, original)
  assert.deepEqual(f.input.workState.invitations, { version: 2, done: 1, blocked: 3, waiting: 0 })
  assert.equal(f.input.history.at(-1).text, '已合并')
  const replies = f.input.history.filter((e) => e.type === 'reply')
  assert.deepEqual(
    replies.map((e) => [e.part, e.version, e.decision, e.outcome]),
    [
      ['海报', 1, undefined, 'withheld'],
      ['路线', 1, 'decline', 'help'],
      ['时间', 1, 'accept', 'done'],
      ['地址', 2, 'expired', 'help'],
    ],
  )
  assert.match(replies[0].text, /未转交/)
  assert.match(replies[2].text, /周五十点/)
  assert.doesNotMatch(JSON.stringify(f.payload), /private-|将被替换|邀请依据1|禁止转交/)
  task.history.at(-2).version = 1
  delete f.payload
  await assert.rejects(choose(f), (e) => e.unsent === true)
  assert.equal(f.payload, undefined)
})

test('M82 邀请、分工与并行复核混合长记录保留各组有效回复和最新观察', async () => {
  const f = fixture()
  const { history } = f.task
  const peers = team.slice(1)
  const question = '请核对' + '"'.repeat(1100)
  const text = '已核对' + '🍎"\n'.repeat(1600)
  const batch = issue(
    f.task,
    1,
    peers.map((peer) => [peer, '邀请' + peer, question]),
  )
  for (const sent of batch.toReversed()) reply(f.task, sent, 'accept', text)
  for (const name of ['plan_work', 'request_reviews']) {
    const fields = { name, call: 'private-' + name }
    if (name === 'plan_work')
      history.push({ ...fields, type: 'plan', text: '需要核查', version: 1 })
    for (const type of ['sent', 'reply'])
      for (const peer of peers)
        history.push({
          ...fields,
          type,
          peer,
          version: 1,
          part: '分项' + peer,
          batchSize: 4,
          text: type === 'sent' ? question : text,
          outcome: 'done',
        })
  }
  history.push({ type: 'tool', name: 'read_source', text: '最新观察'.repeat(7000) })
  await choose(f)
  const rows = f.input.history
  assert.ok(JSON.stringify(rows).length <= 32000)
  assert.ok(rows.every((e) => e.text.isWellFormed()))
  assert.match(rows.at(-1).text, /^最新观察/)
  for (const name of [invite, 'plan_work', 'request_reviews']) {
    const events = rows.filter((e) => e.name === name)
    assert.equal(events.filter((e) => e.type === 'sent').length, 4)
    const replies = events.filter((e) => e.type === 'reply')
    assert.equal(replies.length, 4)
    assert.ok(replies.every((e) => e.outcome === 'done' && e.text.includes('记录可能不完整')))
  }
  assert.doesNotMatch(JSON.stringify(f.payload), /private-/)
})

test('M82 一致的查询、重复合并和交替协作错误会退出，新观察打断计数', () => {
  const check = (...history) => loopIssue({ engine: 'model', history })
  const query = { type: 'tool', name: 'inspect_team', args: {}, text: '本单无待办' }
  const merged = { type: 'tool', name: invite, text: '已沿用' }
  assert.match(check(query, query, query), /重复/)
  assert.equal(check(query, query, { ...query, text: '收到邀请' }), undefined)
  assert.match(check(merged, merged, merged), /未新增工作/)
  assert.equal(check(merged, merged, { type: 'reply' }, merged), undefined)
  const a = { type: 'error', name: invite, text: '工作项已变化' }
  const b = { type: 'error', name: respond, text: '未获授权' }
  assert.match(check(a, b, a, b), /交替/)
})
