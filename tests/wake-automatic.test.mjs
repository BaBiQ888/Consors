import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setImmediate as flush } from 'node:timers/promises'
import { grantedToolName } from '../backend/dist/modules/employees/application/tools.js'
import { handleTools } from '../backend/dist/modules/tools/registry.js'
import { call, fixture, people, replies, settings } from './work-order-fixture.mjs'

function order(id, owner = 'lin', grants = []) {
  const employees = people.slice(0, 3)
  return {
    op: 'submit',
    id,
    owner,
    approved: true,
    engine: 'model',
    goal: '核验开放日期与预约名额。',
    source: '周五开放，名额 28 人。',
    employees,
    grants,
    limit: 8,
    routes: employees.map(({ id }) => ({
      owner: id,
      model: settings.model,
      alias: settings.model,
      destination: new URL(settings.endpoint).origin,
    })),
  }
}

const view = (body) => JSON.parse(JSON.parse(body).messages.at(-1).content)
const finish = (text) => call('finish', { text })
const control = ({ id, wake: { version, revision } }, mode) =>
  ({ op: 'wake', mode, id, version, revision, approved: true })

test('M84 同事回信收齐才排队，静默不阻塞其他工作，重启恢复只汇总一次', async (t) => {
  const observations = []
  const f = fixture(t, async (_, { body }) => {
    const { history, employee } = view(body)
    const request = history.find((e) => e.type === 'received')
    if (request) {
      if (!history.some((e) => e.type === 'answer'))
        return call('respond_invite', { version: request.version, decision: 'accept', text: '我来核对。' })
      return finish(request.part === '日期' ? '周五开放。' : '限额 28 人。')
    }
    if (employee === people[1].name) return finish('已单独核实。')
    observations.push(history)
    if (!history.length)
      return call('invite_work', {
        base: 0,
        reason: '分头核实两处信息。',
        requests: [
          { part: '日期', to: 'he', text: '请核对日期。' },
          { part: '名额', to: 'yan', text: '请核对名额。' },
        ],
      })
    const answers = history.filter((e) => e.type === 'reply' && e.outcome === 'done')
    return answers.length === 2
      ? finish(answers.map((e) => e.text).join(''))
      : call('help', { text: '缺少有效回信。' })
  })
  f.ledger({ action: 'limit', target: '', calls: 10, usd: null })
  const job = order('notice')
  const releasePeer = f.gate('yan')
  let releaseOwner
  try {
    await f.request(job)
    const partial = await f.read(([task]) => replies(task).length === 1)
    assert.equal(partial.tasks[0].phase, 'waiting')
    assert.equal(partial.tasks[0].wake, undefined)
    releaseOwner = f.gate('lin')
    await releasePeer()
    const queued = await f.read(([task]) => task.phase === 'queued')
    const [parent] = queued.tasks
    assert.equal(parent.wake.kind, 'reply')
    assert.equal(parent.wake.quiet, false)
    assert.equal(replies(parent).length, 2)
    assert.equal(new Set(replies(parent).map((e) => e.call)).size, 1)
    await f.request(control(parent, 'quiet'))
    await releaseOwner()
    await f.request(order('side', 'he'))
    const side = await f.read((tasks) => tasks.some((q) => q.id === 'side' && q.phase === 'done'))
    assert.equal(side.tasks[0].wake.quiet, true)
    assert.equal(observations.length, 1)
    assert.equal(f.ledger().totals.used, 6)
    f.close()
    f.open()
    await f.request(job)
    await flush()
    const [restored] = (await f.request()).tasks
    assert.equal(restored.wake.version, parent.wake.version)
    assert.equal(restored.wake.quiet, true)
    await f.request(control(restored, 'resume'))
    const { tasks, sessions } = await f.read(([task]) => task.phase === 'done')
    const [done] = tasks
    assert.equal(done.session, parent.session)
    assert.equal(done.attempts, 2)
    assert.equal(done.wake, undefined)
    assert.equal(done.lastWake.kind, 'reply')
    assert.ok(done.lastWake.delayMs >= 0)
    assert.match(done.result, /周五.*28/)
    assert.equal(replies(done).length, 2)
    assert.equal(sessions.length, 3)
    for (const task of tasks)
      assert.equal(task.session, sessions.find((s) => s.owner === task.owner).id)
    assert.equal(observations.length, 2)
    assert.doesNotMatch(JSON.stringify(observations), /已单独核实/)
    assert.equal(f.ledger().totals.used, 7)
  } finally {
    await releasePeer()
    await releaseOwner?.()
  }
})

// Keep the registry, approval signature, tool execution and decision accounting
// real. Hold only the external response so approval and receipt are observable.
async function approvedCall(t) {
  const service = {
    id: 'booking',
    label: '预约登记',
    type: 'mcp',
    url: 'https://booking.invalid/mcp',
    tools: ['reserve'],
  }
  const env = { CONSORS_CONNECTORS: JSON.stringify([service]) }
  const catalog = await handleTools({ action: 'catalog' }, undefined, undefined, env)
  const { id, key } = catalog.connectors.find((c) => c.id === service.id)
  const inputSchema = { type: 'object', properties: {}, additionalProperties: false }
  const item = {
    id: id + '/reserve/' + key,
    type: 'mcp',
    name: '预约',
    about: '登记预约。',
    connector: id,
    tool: 'reserve',
    key,
    schema: JSON.stringify(inputSchema, null, 2),
  }
  const grant = { kind: 'mcp', id: item.id, item, owners: ['lin'] }
  const result = Promise.withResolvers()
  const sent = []
  const decisions = []
  const f = fixture(t, async (url, { body }) => {
    if (url === settings.endpoint) {
      const { history } = view(body)
      decisions.push(history)
      if (!history.length) return call(grantedToolName(grant))
      return history.at(-1).text === '预约已登记。'
        ? finish('登记成功。')
        : call('help', { text: '请核对实际登记状态。' })
    }
    const { method, params, id } = JSON.parse(body)
    const reply = (result) => Response.json({ jsonrpc: '2.0', id, result })
    if (method === 'initialize')
      return reply({ protocolVersion: '2025-06-18', capabilities: { tools: {} } })
    if (method === 'notifications/initialized') return new Response(null, { status: 202 })
    if (method === 'tools/list') return reply({ tools: [{ name: item.tool, inputSchema }] })
    if (method !== 'tools/call' || url !== service.url) throw Error('未识别的测试请求。')
    sent.push(params)
    return reply({ content: [{ type: 'text', text: await result.promise }] })
  }, { env })
  f.ledger({ action: 'limit', target: '', calls: 4, usd: null })
  const job = order('booking', 'lin', [grant])
  await f.request(job)
  const [pending] = (await f.read(([task]) => task.phase === 'approval')).tasks
  assert.equal(pending.wake, undefined)
  assert.equal(sent.length, 0)
  const confirm = { op: 'confirm', id: job.id, call: pending.pending.id, allow: true }
  const release = f.gate(job.owner)
  try {
    await f.request(confirm)
    const running = await f.read(([task]) => task.phase === 'running' && sent.length === 1)
    assert.equal(running.tasks[0].wake, undefined)
    assert.equal(decisions.length, 1)
    result.resolve('预约已登记。')
    const [queued] = (await f.read(([task]) => task.phase === 'queued')).tasks
    assert.equal(queued.wake.kind, 'approval')
    assert.equal(queued.attempts, 1)
    assert.equal(queued.history.filter((e) => e.type === 'tool')[0].call, confirm.call)
    assert.equal(f.ledger().totals.used, 1)
    f.close()
    return { f, job, confirm, queued, sent, decisions }
  } finally {
    result.resolve('结束测试。')
    await release()
  }
}

test('M84 审批与在途调用不唤醒，恢复已落盘回执不重发 MCP 或重复计费', async (t) => {
  const { f, job, confirm, queued, sent, decisions } = await approvedCall(t)
  f.open()
  await f.request(job)
  await assert.rejects(f.request(confirm), /过期/)
  const { tasks: [done], sessions } = await f.read(([task]) => task.phase === 'done')
  assert.equal(done.session, queued.session)
  assert.equal(sessions.length, 1)
  assert.equal(sessions[0].turns, 2)
  assert.equal(done.result, '登记成功。')
  assert.equal(done.wake, undefined)
  assert.equal(done.lastWake.kind, 'approval')
  assert.equal(done.history.filter((e) => e.type === 'tool').length, 1)
  assert.equal(sent.length, 1)
  assert.equal(decisions.length, 2)
  assert.equal(f.ledger().totals.used, 2)
})

test('M84 停机跨过审批回执唤醒期限，保留工具结果并转人工，不补发或扣费', async (t) => {
  const { f, job, confirm, queued, sent, decisions } = await approvedCall(t)
  t.mock.method(Date, 'now', () => queued.wake.expires + 1)
  f.open()
  await f.request(job)
  const [expired] = (await f.read(([task]) => task.phase === 'help')).tasks
  assert.equal(expired.wake, undefined)
  assert.equal(expired.lastWake, undefined)
  assert.equal(expired.attempts, 1)
  assert.equal(expired.history.find((e) => e.type === 'tool').call, confirm.call)
  await assert.rejects(f.request(confirm), /过期/)
  assert.equal(sent.length, 1)
  assert.equal(decisions.length, 1)
  assert.equal(f.ledger().totals.used, 1)
})

test('M84 工具已回执而员工尚未接单时撤权，旧票和旧批准均不能重启', async (t) => {
  const { f, job, confirm, queued, sent, decisions } = await approvedCall(t)
  f.open()
  const release = f.gate(job.owner)
  try {
    await flush()
    const { tasks: [stopped] } = await f.request({
      op: 'revoke',
      id: job.id,
      grant: job.grants[0].id,
    })
    assert.equal(stopped.phase, 'stopped')
    assert.equal(stopped.wake, undefined)
    assert.deepEqual(stopped.tools, [])
    await assert.rejects(f.request(control(queued, 'quiet')))
    await assert.rejects(f.request(confirm), /过期/)
  } finally {
    await release()
  }
  await flush()
  f.close()
  f.open()
  await f.request(job)
  await flush()
  const [final] = (await f.request()).tasks
  assert.equal(final.phase, 'stopped')
  assert.equal(final.lastWake, undefined)
  assert.equal(sent.length, 1)
  assert.equal(decisions.length, 1)
  assert.equal(f.ledger().totals.used, 1)
})
