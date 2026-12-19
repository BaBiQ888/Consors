import assert from 'node:assert/strict'
import { test } from 'node:test'
import { call, fixture, people, replies, settings } from './work-order-fixture.mjs'

const origin = { kind: 'chat', id: 'museum' }
const draft = '简报草稿写的是周五。'
const signed = '签批函确认周六开放。'
const conflict = draft + '\n' + signed
const challenge = '不能按草稿发布。'
const adopted = '签批函已签字，草稿尚未发布。'
const override = '第三行的最新更正函已撤销原签批函。'
const replace = '请未参与首轮的同事独立校验签批函。'
const unsafe = '未核对就发布的日期'
const finish = (text) => call('finish', { text })
const invite = (base, requests, reason) => call('invite_work', { base, requests, reason })

function order(id, source = conflict) {
  // The first available colleague lacks the capability for the brief.
  const [lead, editor, reader, backup] = people
  const employees = [
    lead,
    { ...reader, profile: { ...reader.profile, tools: ['draft_markdown'] } },
    editor,
    backup,
  ]
  return {
    op: 'submit', engine: 'model', approved: true, owner: lead.id, id,
    goal: '核对后提供开馆日期。', source, limit: 20, grants: [], employees,
    origin: { ...origin, version: 'b'.repeat(64) },
    routes: employees.map(({ id }) => ({
      owner: id, alias: settings.model, model: settings.model,
      destination: new URL(settings.endpoint).origin,
    })),
  }
}

// Only the provider is scripted. Each choice uses the serialized observations
// from the real decision loop, never the service's board or another task.
function decide({ received, history, workState }, scenario) {
  if (received && !history.some((e) => e.type === 'answer'))
    return call('respond_invite', { version: received.version, decision: 'accept', text: '可以核对。' })
  const source = history.find((e) => e.type === 'tool' && e.name === 'read_source')?.text
  if (!source) return call('read_source')
  if (received) {
    if (received.part === '简报') return finish(source.split('\n')[0])
    if (received.version === 2) return finish(source.split('\n')[1])
    if (scenario === 'cycle')
      return invite(0, [{ part: '复核', to: received.peer, text: '请转回上级。' }], '尝试反向委派。')
    return call('raise_objection', {
      version: received.version, text: challenge, evidence: source.split('\n')[1],
    })
  }
  if (!source.includes(draft)) return finish(source)
  const team = history.find((e) => e.type === 'tool' && e.name === 'inspect_team')
  if (!team) return call('inspect_team')
  const candidates = JSON.parse(team.text).filter((p) => p.available)
  const answers = history.filter((e) => e.type === 'reply')
  if (!answers.length) {
    const editor = candidates.find((p) => p.capabilities.includes('build_brief'))
    const reader = candidates.find((p) => p.id !== editor.id)
    return invite(0, [
      { part: '简报', to: editor.id, text: '提取简报中的日期。' },
      { part: '签批', to: reader.id, text: '核对简报是否符合签批函。' },
    ], '两份材料的日期不一致。')
  }
  if (scenario === 'force' || scenario === 'cycle') return finish(unsafe)
  const issue = answers.find((e) => e.decision === 'object')
  if (!issue) return finish(answers.find((e) => e.part === '签批').text)
  const resolution = history.find((e) => e.type === 'resolution')
  if (!resolution) {
    const decision = source.includes('更正函') ? 'overrule' : scenario === 'skip' ? 'reassign' : scenario
    return call('resolve_objection', {
      part: issue.part, peer: issue.peer, version: issue.version, decision,
      reason: { adopt: adopted, overrule: override, reassign: replace }[decision],
    })
  }
  if (resolution.decision === 'reassign') {
    if (scenario === 'skip') return finish(unsafe)
    const next = candidates.find((p) => answers.every((a) => a.peer !== p.id))
    return invite(workState.invitations.version, [
      { part: issue.part, to: next.id, text: '独立确认签批函中的日期。' },
    ], resolution.text)
  }
  return finish(resolution.decision === 'adopt' ? signed : source.split('\n')[2])
}

function office(t, scenario = 'adopt') {
  const seen = []
  const f = fixture(t, async (_, { body }) => {
    const request = JSON.parse(body)
    const input = JSON.parse(request.messages.at(-1).content)
    const received = input.history.find((e) => e.type === 'received')
    const view = { ...input, received, tools: request.tools.map((t) => t.function.name) }
    seen.push(view)
    if (input.memoryLayers?.includes('organization') && view.tools.includes('recall_memory'))
      return call('recall_memory', { layer: 'organization', query: '旧约定' })
    return decide(view, scenario)
  })
  f.ledger({ action: 'limit', target: '', calls: 24, usd: null })
  f.ledger({ action: 'limit', target: origin.id, calls: 24, usd: null })
  const card = async (id) => (await f.request({ op: 'entry', origin, id })).items[0]
  const completed = async (id) => {
    const board = await f.read((tasks) => tasks.some((q) =>
      q.id === id && ['done', 'help', 'uncertain', 'stopped'].includes(q.phase)))
    return board.tasks.filter((q) => q.root === id)
  }
  return { ...f, seen, card, completed }
}

test('M89 同一员工按证据独立交付或按能力邀请，异议和采纳依据可核对，重启不重复计费', async (t) => {
  const f = office(t)
  await f.request(order('solo', signed))
  const solo = await f.completed('solo')
  assert.equal(solo.length, 1)
  assert.equal(solo[0].phase, 'done')
  assert.match(solo[0].result, /周六/)
  assert.ok(f.seen[0].tools.includes('invite_work'))

  const job = order('dispute')
  await f.request(job)
  const tasks = await f.completed(job.id)
  const [root] = tasks
  assert.equal(root.session, solo[0].session)
  assert.equal(root.phase, 'done')
  assert.equal(root.result, signed)
  assert.equal(tasks.length, 3)
  const disputed = tasks.find((q) => q.owner === 'yan')
  const contrary = replies(root).find((e) => e.peer === 'he')
  assert.equal(contrary.part, '简报')
  assert.match(contrary.text, /周五/)
  assert.equal(disputed.phase, 'help')
  const objection = disputed.history.find((e) => e.type === 'objection')
  const reply = replies(root).find((e) => e.decision === 'object')
  const decision = root.history.find((e) => e.type === 'resolution')
  for (const event of [objection, reply, decision]) {
    assert.equal(event.call, disputed.history[0].call)
    assert.equal(event.version, 1)
    assert.equal(event.part, '签批')
  }
  assert.equal(reply.outcome, 'help')
  assert.equal(decision.peer, disputed.owner)
  assert.equal(decision.decision, 'adopt')
  assert.equal(decision.text, adopted)
  assert.ok(reply.text.includes(challenge) && reply.text.includes(signed))
  for (const view of f.seen.filter((v) => v.received)) {
    if (view.history.some((e) => e.type === 'answer')) {
      assert.ok(view.tools.includes('raise_objection'))
    } else {
      assert.deepEqual(view.tools.sort(), ['help', 'respond_invite'])
      assert.doesNotMatch(JSON.stringify(view), /周五|周六/)
    }
  }
  assert.ok(f.seen.at(-2).tools.includes('resolve_objection'))
  const counts = f.seen.at(-1).workState.invitations
  assert.equal(counts.done, 1)
  assert.equal(counts.resolved, 1)
  assert.equal(counts.blocked, 0)
  const used = f.seen.length
  f.close()
  f.open()
  assert.deepEqual(await f.request(job), { accepted: true, id: job.id })
  assert.deepEqual(await f.completed(job.id), tasks)
  const card = await f.card(job.id)
  assert.equal(card.invitations.blocked, 0)
  assert.equal(card.invitations.done, 1)
  assert.equal(card.dissent.adopt, 1)
  assert.equal(card.used, tasks.reduce((n, q) => n + q.attempts, 0))
  assert.doesNotMatch(JSON.stringify(card), /不能按草稿发布|尚未发布/)
  const status = (await f.request({ op: 'workStatus' })).items
  assert.equal(status.find((q) => q.id === disputed.id).state, 'history')
  assert.equal(f.seen.length, used)
  assert.equal(f.ledger().totals.used, used)
})

test('M89 更新的函件可推翻异议，保留反对意见和不采纳依据', async (t) => {
  const f = office(t)
  await f.request(order('correction', conflict + '\n更正函撤销原签批函，改为周日开放。'))
  const [root] = await f.completed('correction')
  assert.equal(root.phase, 'done')
  assert.match(root.result, /周日/)
  assert.ok(replies(root).some((e) => e.decision === 'object' && e.text.includes(signed)))
  const decision = root.history.find((e) => e.type === 'resolution')
  assert.equal(decision.decision, 'overrule')
  assert.equal(decision.text, override)
  assert.equal((await f.card(root.id)).dissent.overrule, 1)
})

test('M89 仅改派有异议的分项，重启保留原版本取舍，最新观察只读现行两份回信', async (t) => {
  const f = office(t, 'reassign')
  const job = order('recheck')
  const release = f.gate('lei')
  try {
    await f.request(job)
    const { tasks } = await f.read((qs) => qs.some((q) => q.owner === 'lei' && q.phase === 'queued'))
    assert.equal(tasks[0].phase, 'waiting')
    assert.equal(tasks.find((q) => q.owner === 'he').phase, 'done')
    assert.equal(tasks.find((q) => q.owner === 'lei').history[0].version, 2)
    f.close()
  } finally {
    await release()
  }
  f.open()
  const [root] = await f.completed(job.id)
  assert.equal(root.phase, 'done')
  assert.match(root.result, /周六/)
  assert.equal(root.history.find((e) => e.type === 'resolution').text, replace)
  assert.equal(replies(root).length, 3)
  const latest = f.seen.at(-1)
  assert.deepEqual(replies(latest).map((e) => [e.peer, e.version]), [['he', 1], ['lei', 2]])
  assert.ok(!JSON.stringify(latest).includes(challenge))
  const card = await f.card(job.id)
  assert.equal(card.invitations.done, 2)
  assert.equal(card.invitations.blocked, 0)
  assert.equal(card.used, f.ledger().totals.used)
})

test('M89 强行交稿不能跳过未处置的异议，来源提示仍待处理', async (t) => {
  const f = office(t, 'force')
  await f.request(order('force'))
  const tasks = await f.completed('force')
  assert.equal(tasks[0].phase, 'help')
  assert.equal(tasks[0].deliveryVersion, undefined)
  assert.ok(!JSON.stringify(tasks).includes(unsafe))
  const card = await f.card('force')
  assert.equal(card.dissent.pending, 1)
  assert.equal(card.invitations.blocked, 1)
})

test('M89 声明改派但没有发出新邀请，不能消除原分项的阻塞', async (t) => {
  const f = office(t, 'skip')
  await f.request(order('skip'))
  const tasks = await f.completed('skip')
  assert.equal(tasks.length, 3)
  assert.equal(tasks[0].phase, 'help')
  assert.ok(!JSON.stringify(tasks).includes(unsafe))
  const card = await f.card('skip')
  assert.equal(card.dissent.reassign, 1)
  assert.equal(card.invitations.blocked, 1)
  assert.equal(card.deliveryVersion, undefined)
})

test('M89 受邀员工反复邀请上级被有界阻断，无法形成虚假通过', async (t) => {
  const f = office(t, 'cycle')
  await f.request(order('cycle'))
  const tasks = await f.completed('cycle')
  assert.equal(tasks.length, 3)
  const child = tasks.find((q) => q.owner === 'yan')
  assert.equal(child.history.filter((e) => e.type === 'error' && e.name === 'invite_work').length, 3)
  assert.equal(child.phase, 'help')
  assert.equal(tasks[0].phase, 'help')
  assert.equal(tasks[0].deliveryVersion, undefined)
  assert.equal(f.ledger().totals.used, f.seen.length)
  assert.ok(f.seen.length < tasks[0].limit)
})

test('M89/M90 受邀员工接单后查本人组织知识，异议只带本单证据，不转发私人摘要', async (t) => {
  const f = office(t)
  const owner = 'yan'
  const session = (await f.request({ op: 'record', owner, kind: 'reply', id: 'seed' })).session.id
  const empty = await f.request({ op: 'memory', owner, session })
  const { revision } = await f.request({
    op: 'saveMemory', owner, session, approved: true, revision: empty.revision,
    layer: 'organization', title: '旧约定', text: '曾按内部备忘录预定周四。',
  })
  await f.request({ ...order('scoped'), memories: [{ owner, session, revision }] })
  const tasks = await f.completed('scoped')
  assert.equal(tasks[0].phase, 'done')
  assert.equal(tasks[0].result, signed)
  const card = await f.card('scoped')
  assert.equal(card.dissent.adopt, 1)
  const accepted = f.seen.filter((v) => v.received?.part === '签批' &&
    v.history.some((event) => event.type === 'answer'))
  assert.ok(accepted.some((v) => v.history.some((e) => e.name === 'recall_memory' && /内部备忘录/.test(e.text))))
  const other = f.seen.filter((v) => !accepted.includes(v))
  assert.doesNotMatch(JSON.stringify([other, tasks, card]), /旧约定|内部备忘录|周四/)
})
