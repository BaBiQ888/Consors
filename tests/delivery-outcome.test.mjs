import assert from 'node:assert/strict'
import { test } from 'node:test'
import { deliveryIssue } from '../backend/dist/modules/employees/domain/decision.js'
import { openEmployeeRepository } from '../backend/dist/modules/employees/application/recovery.js'
import { call, fixture, key, people, settings } from './work-order-fixture.mjs'

const origin = { kind: 'private', id: 'lin', version: 'd'.repeat(64) }
const submit = (id) => ({
  op: 'submit', engine: 'model', approved: true, owner: 'lin', id, origin,
  limit: 4, goal: '按要求完成报名工作', source: '周五报名。', grants: [],
  employees: people.slice(0, 1),
  routes: [{ owner: 'lin', alias: settings.model, model: settings.model,
    destination: new URL(settings.endpoint).origin }],
})

function office(t, decide) {
  const requests = []
  const f = fixture(t, async (_, { body }) => {
    const request = JSON.parse(body)
    requests.push(request)
    return decide(JSON.parse(request.messages.at(-1).content), request)
  })
  f.ledger({ action: 'limit', target: '', calls: 16, usd: null })
  async function wait(id) {
    const matches = (task) => task.id === id && ['done', 'help'].includes(task.phase)
    return (await f.read((tasks) => tasks.some(matches))).tasks.find(matches)
  }
  async function run(id) {
    await f.request(submit(id))
    return wait(id)
  }
  return { ...f, run, wait, requests }
}

const note = '请先为本单开通指定技能。'
const plain = () => Response.json({
  choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: note } }],
  usage: { prompt_tokens: 7, completion_tokens: 4 },
})
const untyped = () => call('finish', { text: note, outcome: undefined })

test('M71 新入口只把明确完成的成果送验收，阻塞、缺失类型和纯文本保留说明且不重试', async (t) => {
  const answers = [
    plain,
    untyped,
    () => call('finish', { outcome: 'blocked', text: note }),
    () => call('finish', { outcome: 'tool', text: note }),
    () => call('help', { text: note }),
    () => call('finish', { outcome: 'draft', text: '海报句子：无法到场也可以线上报名。' }),
  ]
  const f = office(t, () => answers.shift()())
  await assert.rejects(f.request({ ...submit('forged'), outcomeVersion: 0 }))
  for (const id of ['plain', 'missing', 'blocked', 'empty', 'help']) {
    const task = await f.run(id)
    assert.equal(task.phase, 'help')
    assert.ok(task.result.includes(note))
    assert.equal(task.history.at(-1).type, 'help')
    assert.equal(task.deliveryVersion, undefined)
    assert.equal(task.attempts, 1)
    assert.deepEqual(task.usage, { input: 7, output: 4, unknown: 0 })
  }
  const draft = await f.run('draft')
  assert.equal(draft.phase, 'done')
  assert.ok(draft.deliveryVersion)
  assert.equal(draft.outcomeVersion, undefined)
  const finish = f.requests[0].tools.find((t) => t.function.name === 'finish').function
  assert.ok(finish.parameters.required.includes('outcome'))
  assert.equal(f.ledger().totals.used, 6)
})

test('M71 指定工具须在本项成功执行，其他工作单和其他工具的证据不能代替', async (t) => {
  let named = ['read_source'], read = true
  const f = office(t, ({ history }) => {
    if (read && !history.length) return call('read_source')
    return call('finish', { outcome: 'tool', toolNames: named, text: '周五报名。' })
  })
  const done = await f.run('source')
  assert.equal(done.phase, 'done')
  assert.ok(done.deliveryVersion)
  read = false
  assert.equal((await f.run('other_order')).phase, 'help')
  read = true
  named = ['read_source', 'local_actions_0123456789abcdef']
  const blocked = await f.run('absent')
  assert.equal(blocked.phase, 'help')
  assert.match(blocked.result, /缺少指定工具/)
  assert.equal(blocked.deliveryVersion, undefined)
  assert.equal(done.session, blocked.session)
  assert.equal(f.ledger().totals.used, 5)
})

test('M71 最新一次失败、截断、审批中、版本变化和撤权均不能作为工具交付依据', () => {
  const name = 'local_actions_0123456789abcdef'
  const contract = { family: 'builtin', version: '1', risk: 'read', approval: 'none' }
  const tools = [{ name, contract }]
  const tool = { name, type: 'tool', call: 'evidence', text: 'ok',
    audit: { ...contract, code: 'OK', bytes: 2, truncated: false } }
  assert.equal(deliveryIssue([name], [tool], tools), undefined)
  assert.ok(deliveryIssue([name], [], tools))
  assert.ok(deliveryIssue([name], [tool], []))
  for (const last of [
    { ...tool, type: 'approval' },
    { ...tool, type: 'error' },
    { ...tool, audit: undefined },
    { ...tool, audit: { ...tool.audit, truncated: true } },
    { ...tool, audit: { ...tool.audit, version: '2' } },
  ]) assert.ok(deliveryIssue([name], [tool, last], tools))
})

test('M71 升级前排队单沿用原协议，重启后新订单继续要求声明结果', async (t) => {
  const f = office(t, plain)
  // The scheduler enters its first lane on setImmediate. Save queued work
  // before it starts and reproduce a stored order predating outcomeVersion.
  await f.request(submit('older'))
  await f.request(submit('newer'))
  f.close()
  const db = openEmployeeRepository(f.path)
  try {
    const state = db.read(key)
    assert.ok(state.tasks.every((task) => task.phase === 'queued' && task.outcomeVersion === 1))
    delete state.tasks.find((q) => q.id === 'older').outcomeVersion
    db.write(key, state)
  } finally {
    db.close()
    f.open()
  }
  assert.equal((await f.wait('older')).phase, 'done')
  assert.equal((await f.wait('newer')).phase, 'help')
  assert.equal(f.ledger().totals.used, 2)
})

test('M5 目标项目跨单、补料和返工共用项目上限，普通团队仍按单记账', async (t) => {
  const target = 'goal-venue'
  const f = office(t, () => f.requests.length === 1
    ? call('help', { text: '请补充报名时间' })
    : call('finish', { text: '周五报名。' }))
  const project = { ...submit('project'), origin: { ...origin, kind: 'team', id: target } }
  const check = () => f.request({ op: 'entry', origin: { kind: 'team', id: target }, projectCheck: true })
  const cap = (calls) => f.ledger({ action: 'limit', target, calls, usd: null })
  cap(2)
  await f.request(project)
  assert.equal((await f.wait('project')).phase, 'help')
  assert.deepEqual((await check()).outstanding, [{ id: 'project', owner: 'lin', state: 'help' }])
  assert.equal(f.ledger().jobs[0].target, target)
  const follow = { ...submit('second'), op: 'continue', origin: undefined, continuedFrom: 'project', source: '周五确认。' }
  await f.request(follow)
  const draft = await f.wait('second')
  assert.equal(draft.phase, 'done')
  assert.deepEqual((await check()).outstanding, [{ id: 'second', owner: 'lin', state: 'review' }])
  assert.equal(f.ledger().jobs.filter((r) => r.target === target).length, 2)
  f.close()
  f.open()
  const redo = { ...submit('redo'), origin: undefined, source: '', op: 'rework', reworkOf: draft.id,
    deliveryVersion: draft.deliveryVersion, feedback: '补充时间' }
  await f.request(redo)
  assert.equal((await f.wait('redo')).phase, 'help')
  await f.request({ ...project, id: 'blocked' })
  assert.equal((await f.wait('blocked')).phase, 'help')
  assert.equal(f.requests.length, 2)
  await f.request({ ...submit('other'), origin: { ...project.origin, id: 'team' } })
  assert.equal((await f.wait('other')).phase, 'done')
  assert.equal(f.ledger().jobs.find((r) => r.target === 'other').owner, 'lin')
  cap(3)
  await f.request({ ...project, id: 'new' })
  assert.equal((await f.wait('new')).phase, 'done')
  assert.equal(f.ledger().jobs.filter((r) => r.target === target).length, 3)
  await assert.rejects(f.request({ ...submit('fake'), goalBudget: target }))
})

test('M81 原入口补料与返工须同来源同版本，重启能查到新单并验收', async (t) => {
  const f = office(t, () => f.requests.length === 1
    ? call('help', { text: '补充时间' }) : call('finish', { text: '周五上午报名。' }))
  assert.equal((await f.run('one')).phase, 'help')
  const follow = { ...submit('two'), op: 'continue', continuedFrom: 'one', source: '周五上午。' }
  await assert.rejects(f.request({ ...follow, origin: { ...origin, id: 'second' } }))
  await f.request(follow)
  const draft = await f.wait('two')
  const redo = { ...submit('three'), op: 'rework', reworkOf: draft.id, deliveryVersion: draft.deliveryVersion,
    feedback: '标注时间', source: '', includeDraft: true }
  await assert.rejects(f.request({ ...redo, origin: { ...origin, version: 'f'.repeat(64) } }))
  await f.request(redo)
  await f.wait('three')
  f.close()
  f.open()
  const read = () => f.request({ op: 'entry', origin: { kind: 'private', id: 'lin' } })
  const { items } = await read()
  assert.deepEqual(items.map((row) => row.id), ['three', 'two', 'one'])
  assert.equal(items[1].review.successor, 'three')
  await f.request({ op: 'acceptDelivery', id: 'three', deliveryVersion: items[0].deliveryVersion, approved: true })
  assert.equal((await read()).items[0].review.decision, 'accepted')
  assert.equal(f.requests.length, 3)
})

test('M71 候选技能可见但从未执行，模型引用真实函数名也不能交稿', async (t) => {
  const item = {
    type: 'skill', id: 'skill-numbers', name: '数字核查', about: '核对席位数字', body: '核对总数。',
  }
  let named
  const f = office(t, ({ history }, request) => {
    if (!history.some((e) => e.name === 'read_source')) return call('read_source')
    named = request.tools.find((tool) => tool.function.name.startsWith('skill_'))?.function.name
    return call('finish', { outcome: 'tool', toolNames: [named], text: '总计 36 席。' })
  })
  await f.request({
    ...submit('uncalled'), goal: '用数字核查技能核实总数', source: '总计 36 席。',
    grants: [{ id: 'skill:' + item.id, kind: 'skill', item, owners: ['lin'] }],
  })
  const task = await f.wait('uncalled')
  assert.match(named, /^skill_/)
  assert.equal(task.phase, 'help')
  assert.match(task.result, /缺少指定工具/)
  assert.equal(task.deliveryVersion, undefined)
  assert.equal(f.ledger().totals.used, 2)
})
