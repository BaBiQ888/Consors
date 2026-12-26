import test from 'node:test'
import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
import { config } from '../backend/dist/http/gateway.js'
import { execute } from '../backend/dist/generated/worker.js'
import { openDuty } from '../backend/dist/modules/workforce/application/duty.js'
import { openEmployeeRepository } from '../backend/dist/modules/employees/application/recovery.js'
import { createSessions, spaceOf } from '../backend/dist/modules/employees/application/sessions.js'

const client = 'b'.repeat(48)
const company = 'office'
const space = spaceOf(JSON.stringify([client, company]))
const lead = { id: 'lin', name: '林夏', persona: 'analyst', dept: '资料部' }
const editor = { ...lead, id: 'yan', name: '阿言' }
const designer = { ...lead, id: 'he', name: '阿禾' }
const args = { assignments: [{ kind: 'facts', candidate: 1 }] }
const usage = { input: 5, output: 9 }

function mission(second = designer) {
  return {
    id: 'ticket',
    target: 'order',
    kind: 'mission',
    engine: 'extract',
    name: 'test',
    role: '主管',
    prompt: '整理要点和标题',
    source: { name: '内部原件.md', id: 'doc', text: '本次活动开放了三十个名额。' },
    scope: { company, owner: lead.id, source: 'doc', task: 'order' },
    plan: {
      lead,
      parts: [
        { kind: 'facts', member: editor },
        { kind: 'titles', member: second },
      ],
    },
  }
}
function delegation() {
  const { plan, ...job } = mission()
  return {
    ...job,
    kind: 'delegate',
    engine: 'model',
    prompt: '整理要点',
    profile: { tools: ['plan_team'], system: '', model: '' },
    delegation: {
      lead: plan.lead,
      pool: plan.parts.map(({ member }) => ({
        member,
        relation: 'direct',
        scores: { facts: 3, actions: 2, risks: 1, titles: 4 },
      })),
    },
  }
}
async function until(read) {
  for (let i = 0; i < 300; i++) {
    const result = read()
    if (result) return result
    await delay(5)
  }
  assert.fail('等待团队执行超时')
}
function office(t, { transport, perOwner } = {}) {
  const store = openEmployeeRepository(':memory:')
  const sessions = createSessions(store.sessionStore, { perOwner })
  const duty = openDuty({
    path: ':memory:',
    settings: config({ CONSORS_MODEL: 'test' }),
    sessions,
    transport: transport ?? (() => assert.fail('本地派工不调用模型')),
  })
  t.after(() => {
    duty.close()
    sessions.close()
    store.close()
  })
  const request = (data = {}) => duty.request({ client, company, action: 'sync', ...data })
  const receipt = () => request({ pending: ['ticket'] }).jobs.find((job) => job.id === 'ticket')
  const done = async () => {
    const job = await until(() => {
      const r = receipt()
      return ['done', 'failed', 'needsInput', 'uncertain'].includes(r.status) && r
    })
    assert.equal(job.status, 'done', job.message)
    return job
  }
  return { sessions, rows: store.sessionStore, request, receipt, done }
}

test('M7 成员正在处理其他工作时独立分项可交付，等待期间释放主管', async (t) => {
  const q = office(t)
  const current = q.rows.advance(space, editor.id, 'private')
  const gate = Promise.withResolvers()
  const holding = q.sessions.withLane({ space, owner: editor.id }, () => gate.promise)
  try {
    q.request({ action: 'submit', ticket: mission() })
    await until(() => q.sessions.stats().waiting === 1 && q.rows.get(space, designer.id))
    assert.equal(q.rows.get(space, editor.id).turns, current.turns)
    assert.equal(q.rows.get(space, lead.id).turns, 1)
    assert.equal(q.sessions.busy(space, lead.id), false)
    assert.equal(q.receipt().status, 'running')
    // An idle lead can reply to a private ticket while the editor is still busy.
    const { plan, ...ticket } = mission()
    q.request({
      action: 'submit',
      ticket: {
        ...ticket,
        id: 'reply',
        kind: 'private',
        target: 'reply',
        scope: { ...ticket.scope, task: 'reply' },
      },
    })
    const reply = await until(() =>
      q.request({ pending: ['reply'] }).jobs.find((r) => r.id === 'reply' && r.status === 'done'),
    )
    assert.equal(reply.sessionId, q.rows.get(space, lead.id).id)
    assert.equal(reply.sessionTurn, 2)
    assert.equal(q.receipt().status, 'running')
  } finally {
    gate.resolve()
    await holding
  }
  const receipt = await q.done()
  assert.equal(receipt.sessionId, q.rows.get(space, lead.id).id)
  assert.equal(receipt.sessionTurn, 1)
  assert.equal(q.rows.get(space, lead.id).turns, 3)
  assert.equal(q.rows.get(space, editor.id).id, current.id)
  assert.equal(q.rows.get(space, editor.id).turns, current.turns + 1)
  assert.equal(q.rows.get(space, designer.id).turns, 1)
  assert.equal(q.request().totals.used, 0)
})

test('M7 兼任两项只用一个员工会话，每项各开始一轮', async (t) => {
  const q = office(t)
  q.request({ action: 'submit', ticket: mission(editor) })
  const receipt = await q.done()
  assert.deepEqual(receipt.team, [lead.id, editor.id])
  assert.equal(q.rows.list(space).length, 2)
  assert.equal(q.rows.get(space, editor.id).turns, 2)
  assert.equal(q.rows.get(space, lead.id).turns, 2)
})

for (const fail of [false, true]) {
  test('M7 ' + (fail ? '分项过载' : '停止工作') + '后撤销兄弟分项，不再进入队列', async (t) => {
    const q = office(t, { perOwner: fail ? 1 : 2 })
    const gate = Promise.withResolvers()
    const holding = q.sessions.withLane({ space, owner: editor.id }, () => gate.promise)
    try {
      q.request({ action: 'submit', ticket: mission(editor) })
      if (fail) {
        await until(() => q.receipt().status === 'failed')
        assert.match(q.receipt().message, /队列已满/)
      } else {
        await until(() => q.sessions.stats().waiting === 2)
        q.request({ action: 'stop', id: 'ticket' })
        assert.equal(q.receipt().status, 'cancelled')
      }
      assert.equal(q.sessions.stats().waiting, 0)
    } finally {
      gate.resolve()
      await holding
    }
    assert.equal(q.rows.get(space, editor.id), undefined)
    assert.equal(q.rows.get(space, lead.id).turns, 1)
  })
}

test('M11 旧网关规划在主管轮次内进行，成员和主管复核不递归加锁', async () => {
  const owners = []
  let running
  const result = await execute(delegation(), new AbortController().signal, {
    async turn(owner, kind, run) {
      assert.equal(kind, 'delegate')
      assert.equal(running, undefined)
      owners.push(owner)
      running = owner
      try {
        return await run()
      } finally {
        running = undefined
      }
    },
    async generate(request) {
      assert.equal(running, lead.id)
      assert.equal(request.planning, true)
      return { body: JSON.stringify({ name: 'assign_team', arguments: args }), usage }
    },
  })
  assert.deepEqual(owners, [lead.id, lead.id, editor.id, lead.id])
  assert.deepEqual(result.output.usage, usage)
})

test('M11 服务端规划使用主管偏好，只向实际参与人分配轮次，仅扣一次额度', async (t) => {
  const requests = []
  const q = office(t, {
    transport: async (_, options) => {
      requests.push(JSON.parse(options.body))
      const tool = { name: 'assign_team', arguments: JSON.stringify(args) }
      return Response.json({
        choices: [
          {
            finish_reason: 'tool_calls',
            message: { tool_calls: [{ type: 'function', function: tool }] },
          },
        ],
        usage: { prompt_tokens: usage.input, completion_tokens: usage.output },
      })
    },
  })
  const original = q.rows.advance(space, lead.id, 'private')
  q.rows.updatePreference(space, { ...original, preference: '按顺序列出' })
  q.request({ action: 'limit', calls: 1, usd: null, target: '' })
  q.request({ action: 'submit', ticket: delegation() })
  const receipt = await q.done()
  assert.equal(requests.length, 1)
  assert.match(requests[0].messages[0].content, /按顺序列出/)
  assert.doesNotMatch(JSON.stringify(requests), /内部原件|三十个名额|阿言|阿禾/)
  assert.deepEqual(receipt.team, [lead.id, editor.id])
  assert.equal(receipt.sessionId, original.id)
  assert.equal(receipt.sessionTurn, original.turns + 1)
  assert.equal(q.rows.get(space, lead.id).turns, original.turns + 3)
  assert.equal(q.rows.get(space, editor.id).turns, 1)
  assert.equal(q.rows.get(space, designer.id), undefined)
  assert.deepEqual(receipt.usage, usage)
  assert.equal(q.request().totals.used, 1)
  assert.equal(q.request().totals.held, 0)
})
