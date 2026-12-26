import { busyTask } from './office-work.mjs'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { load } from './load.mjs'
import { run, wait } from './browser-fixture.mjs'

const [model, api, agent] = await Promise.all(
  ['shared/domain/office/model.ts', 'frontend/modules/collaboration/application/negotiation.ts', 'shared/domain/employees/agent.ts'].map((n) => load(n)),
)
const company = () => model.makeCompany('临川编辑室', true)
const sample = api.negotiationSample
const profile = (...tools) => ({ ...agent.defaults(), tools })
const find = (r, k) => r.tickets.find((t) => t.topic === k)
const messages = (r, name) => r.messages.filter((t) => t.action === name)

test('M51 · 真实工作量冲突触发拒绝、协商与改派，接单人主动向同事求助，回执可按请求追溯', () => {
  const c = company(),
    before = structuredClone(c)
  const r = api.runNegotiation(c, sample, true)
  assert.equal(r.status, 'done')
  assert.equal(r.authorId, c.staff[1].id)
  assert.equal(new Set(r.tickets.map((q) => q.owner)).size, 3)
  assert.equal(messages(r, 'redirect').length, 1)
  assert.equal(messages(r, 'counter').length, 1)
  assert.equal(messages(r, 'decline').length, 1)
  assert.equal(messages(r, 'help').length, 3)
  assert.equal(messages(r, 'verify').length, 3)
  for (const q of r.tickets) {
    assert.notEqual(q.owner, q.reviewer)
    assert.equal(q.state, 'done')
    const chain = r.messages.filter((m) => m.topic === q.topic)
    chain.forEach((m, i) => assert.equal(m.reply, chain[i - 1]?.id))
    const help = chain.find((m) => m.action === 'help')
    assert.equal(help.from, q.owner)
    assert.equal(help.to, q.reviewer)
    assert.equal(chain.at(-1).action, 'submit')
    assert.equal(chain.at(-1).to, r.authorId)
  }
  assert.match(r.text, /余位合计 32 席。〔第 3 行〕/)
  assert.equal(api.negotiationDelivery(c, r).reference, sample.text)
  assert.deepEqual(c, before)
})

test('M51 · 逐项拒绝和接受限制到本轮候选，禁止兜圈、重放、篡改或跨公司领稿', () => {
  const c = company()
  assert.throws(() => api.beginNegotiation(c, sample, false), /授权/)
  const a = api.beginNegotiation(c, sample, true),
    offer = find(a, 'facts')
  const alternate = api.negotiationAlternates(a, offer)[0]
  assert.throws(
    () => api.advanceNegotiation(c, a, { topic: 'facts', action: 'decline', to: a.authorId }),
    /改派/,
  )
  const b = api.advanceNegotiation(c, a, { topic: 'facts', action: 'decline', to: alternate.id })
  assert.equal(find(b, 'facts').owner, alternate.id)
  assert.throws(() => api.advanceNegotiation(c, a), /处理/)
  assert.throws(
    () => api.advanceNegotiation(c, b, { topic: 'facts', action: 'decline', to: offer.owner }),
    /改派/,
  )
  assert.throws(() => api.advanceNegotiation(c, structuredClone(b)), /修改/)
  assert.throws(() => (b.tickets[0].owner = '伪造'), TypeError)
  const next = api.advanceNegotiation(c, b, { action: 'accept', topic: 'facts' })
  assert.throws(() => api.advanceNegotiation(c, next, { action: 'accept', topic: 'facts' }), /答复/)
  const done = api.advanceNegotiation(c, next)
  assert.throws(() => api.negotiationDelivery(company(), done), /公司/)
  assert.equal(find(done, 'facts').owner, alternate.id)
  api.closeNegotiation(done)
  assert.throws(() => api.negotiationDelivery(c, done), /结束/)
})

test('M51 · 本地任务、值班预留、员工权限和主管身份均在委派与交付时生效', () => {
  const c = company(),
    [assistant, lead, editor, designer] = c.staff
  c.tasks.push(busyTask(editor.id, 'existing'))
  c.duty = { ledger: { teams: [{ id: 'other', members: [designer.id] }], jobs: [] } }
  assert.deepEqual(
    api.negotiationPool(c, lead.id).map((s) => s.id),
    [assistant.id],
  )
  assert.throws(() => api.beginNegotiation(c, { ...sample, pool: [editor.id] }, true), /空闲/)
  assert.throws(() => api.beginNegotiation(c, { ...sample, lead: assistant.id }, true), /主管/)
  const only = api.runNegotiation(c, sample, true)
  assert.ok(only.tickets.every((q) => q.owner === assistant.id && q.reviewer === lead.id))
  c.duty.ledger.jobs = [{ owner: assistant.id, status: 'running' }]
  assert.equal(api.currentNegotiation(c, only), false)
  assert.throws(() => api.negotiationDelivery(c, only), /空闲/)
  c.duty.ledger.jobs = []
  lead.agent = profile('plan_team', 'build_brief')
  assert.throws(() => api.beginNegotiation(c, sample, true), /原文核查/)
  lead.agent = agent.defaults()
  const t = api.beginNegotiation(c, sample, true)
  assistant.agent = profile('cite_lines')
  assert.throws(() => api.advanceNegotiation(c, t), /权限/)
  lead.agent = profile('cite_lines', 'build_brief')
  assert.throws(() => api.beginNegotiation(c, sample, true), /主管/)
})

test('M51 · 只将授权同事纳入团队，角色变化或离岗后不能继续操作或领取旧稿', () => {
  const c = company(),
    [a, b, d] = c.staff
  const input = { ...sample, pool: [d.id] }
  assert.throws(() => api.beginNegotiation(c, { ...input, choices: { actions: a.id } }, true), /范围/)
  const t = api.beginNegotiation(c, input, true)
  assert.ok(t.tickets.every((q) => q.owner === d.id))
  d.name = '新称呼'
  assert.equal(api.currentNegotiation(c, t), false)
  assert.throws(() => api.advanceNegotiation(c, t), /团队/)
  const result = api.runNegotiation(c, input, true)
  c.staff = c.staff.filter((s) => s.id !== b.id)
  assert.throws(() => api.negotiationDelivery(c, result), /主管/)
})

test('M51 · 缺料只阻塞缺项，补充后重走对应核查，不重做其他分支', () => {
  const c = company()
  const text = '本季度已签约 17 份。\r\n\r\n苏珊负责周三提交采购申请。'
  const r = api.runNegotiation(c, { goal: '请提炼要点、分工和风险。', name: '采购.txt', text }, true)
  assert.equal(r.status, 'blocked')
  assert.equal(r.text, '')
  assert.equal(find(r, 'actions').state, 'done')
  assert.equal(find(r, 'risks').state, 'blocked')
  assert.equal(messages(r, 'missing').length, 1)
  assert.throws(() => api.negotiationDelivery(c, r), /尚未/)
  assert.throws(() => api.supplementNegotiation(c, r, '材料延期。', false), /授权/)
  assert.throws(() => api.supplementNegotiation(c, r, 'x'.repeat(12000), true), /12000/)
  const next = api.supplementNegotiation(c, r, '进口材料运输延期。', true)
  const result = api.advanceNegotiation(c, next)
  assert.equal(result.run, r.run)
  assert.equal(result.status, 'done')
  assert.deepEqual(find(result, 'actions'), find(r, 'actions'))
  assert.equal(messages(result, 'supplied').length, 1)
  assert.match(result.text, /采购申请。〔第 3 行〕/)
  assert.match(result.text, /运输延期。〔第 4 行〕/)
  assert.doesNotMatch(result.text, /小林|开放日/)
})

test('M51 · 上游初稿不能替代原文，重新核算同单位分项，场地安排不会误判为分工', () => {
  const c = company()
  const reference =
    '晨场余位 23 席。\n\n晚场余位 9 席。\n读书会安排在市民中心。\n小米负责周四核对登记表。\n签到平板尚未确认。'
  const text = '余位合计 42 席。〔第 1、3 行〕\n私自改派给新员工。'
  const r = api.runNegotiation(c, { ...sample, reference, text }, true)
  assert.equal(r.status, 'done')
  assert.match(r.text, /余位合计 32 席。〔第 1、3 行〕/)
  assert.match(r.text, /要点：读书会安排在市民中心。〔第 4 行〕/)
  assert.equal(find(r, 'actions').evidence.length, 1)
  assert.doesNotMatch(r.text, /42|私自改派/)
  assert.ok(messages(r, 'verify').some((msg) => msg.note.includes('初稿覆盖 0/')))
  const mixed = api.runNegotiation(
    c,
    { ...sample, reference: reference.replace('9 席', '9 张'), text },
    true,
  )
  assert.doesNotMatch(mixed.text, /余位合计/)
})

test('M51 · 简写的席位汇总按原文转交，不另外生成相互矛盾的推算结果', () => {
  const text = sample.text.replace('余位合计 32 席。', '合计 40 席。')
  const team = api.runNegotiation(company(), { ...sample, text }, true)
  assert.equal(team.status, 'done')
  assert.match(team.text, /合计 40 席。〔第 3 行〕/)
  assert.doesNotMatch(team.text, /余位合计 32 席/)
})

test('M51 · 可选模型建议仅发送目标和分数，限制一次调用、编号、权限和迟到结果', async () => {
  const c = company(),
    calls = []
  const call = async (...args) => {
    calls.push(args)
    return '[2,1,3]'
  }
  const ctrl = new AbortController()
  await assert.rejects(api.suggestNegotiation(c, sample, call, ctrl.signal, false), /授权/)
  assert.equal(calls.length, 0)
  const result = await api.suggestNegotiation(c, sample, call, ctrl.signal, true, () => c, 'link51')
  assert.equal(result.facts, c.staff[2].id)
  assert.equal(calls.length, 1)
  assert.equal(calls[0][5], 'link51')
  assert.doesNotMatch(calls[0][2], /主展厅|小林|林夏|临川|阿禾|小满|阿言/)
  assert.deepEqual(JSON.parse(calls[0][2]).topics, ['要点', '行动', '风险'])
  await assert.rejects(
    api.suggestNegotiation(c, sample, async () => '[2,1,4]', ctrl.signal, true),
    /未采用/,
  )
  await assert.rejects(
    api.suggestNegotiation(
      c,
      sample,
      async () => {
        c.staff[1].agent = profile('build_brief', 'plan_team')
        return '[1,2,3]'
      },
      ctrl.signal,
      true,
    ),
    /权限/,
  )
  await assert.rejects(api.suggestNegotiation(c, sample, call, ctrl.signal, true), /写稿/)
  c.staff[1].agent = agent.defaults()
  await assert.rejects(
    api.suggestNegotiation(
      c,
      sample,
      async () => {
        ctrl.abort()
        return '[1,2,3]'
      },
      ctrl.signal,
      true,
    ),
    { name: 'AbortError' },
  )
  assert.equal(calls.length, 1)
})

async function until(fn) {
  for (let i = 0; i < 120; i++) {
    const found = fn()
    if (found) return found
    await wait()
  }
  assert.fail('未出现预期界面 ' + fn)
}
async function open(t) {
  const ui = await run(t)
  await ui.click('经营工作台', 'nav button')
  await until(() => ui.d.querySelector('[data-module="51"]'))
  await ui.click('团队通信', '[data-module]')
  await until(() => ui.d.querySelector('.m51-heading'))
  return ui
}
function fill(ui, field, value) {
  const el = ui.d.querySelector('[aria-label="' + field + '"]')
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, value)
  el.dispatchEvent(new ui.w.Event('input', { bubbles: true }))
}
const tap = async (ui, name) => {
  const sel = '.m51 button,.m51 input'
  const el = await until(() =>
    ui
      .all(sel)
      .find(
        (b) =>
          !b.disabled && (b.textContent.trim() === name || b.getAttribute('aria-label') === name),
      ),
  )
  el.click()
  await wait()
}

test('M51 · 打包页面手动协商、筛选、下载再转交，原文和通信记录不进入存档', async (t) => {
  const ui = await open(t)
  fill(ui, '协作目标', sample.goal)
  await wait()
  fill(ui, '核对原文', sample.text)
  await wait()
  assert.ok(ui.btn('开始协作通信').disabled)
  await tap(ui, '授权团队通信')
  await tap(ui, '逐条协商')
  await tap(ui, '拒绝并改派要点')
  await tap(ui, '接受要点')
  await tap(ui, '请同事复核')
  await tap(ui, '答复求助')
  await tap(ui, '自动处理余下请求')
  const draft = (await until(() => ui.d.querySelector('.m51-result pre'))).textContent
  assert.match(draft, /余位合计 32/)
  await tap(ui, '要点')
  await until(() => ui.all('.m51-threads li').every((li) => li.textContent.includes('要点')))
  assert.match(ui.d.querySelector('.m51-threads').textContent, /改派/)
  await tap(ui, '下载协作稿')
  assert.equal(await ui.downloads.at(-1).blob.text(), draft)
  const trail = JSON.parse(ui.w.localStorage.getItem('consors:trace:v1:' + ui.company().id))
  assert.equal(trail.at(-1).module, 51)
  assert.equal(trail.at(-1).status, 'done')
  assert.doesNotMatch(JSON.stringify(ui.w.localStorage), /主展厅|消防检查|复核报名表|请核对原文第/)
  await tap(ui, '转交质量评估')
  const page = await until(() => ui.d.querySelector('[data-panel="52"]'))
  assert.equal(page.querySelector('[aria-label="拟交付稿"]').value, draft)
  assert.equal(page.querySelector('[aria-label="核对原文"]').value, sample.text)
  assert.equal(page.querySelector('[aria-label="授权本次评审"]').checked, false)
})

test('M51 · 打包页面接受补充后重新授权，修改材料撤销确认，清空后不能恢复初稿', async (t) => {
  const ui = await open(t)
  fill(ui, '协作目标', sample.goal)
  await wait()
  fill(ui, '核对原文', sample.text.split('\n').slice(0, -1).join('\n'))
  await wait()
  await tap(ui, '授权团队通信')
  await tap(ui, '开始协作通信')
  await until(() => ui.d.querySelector('[aria-label="补充通信原文"]'))
  assert.ok(!ui.d.querySelector('.m51-result'))
  fill(ui, '补充通信原文', '合同审批延期。')
  await tap(ui, '授权补充通信')
  await tap(ui, '补充并继续')
  const draft = (await until(() => ui.d.querySelector('.m51-result pre'))).textContent
  assert.match(draft, /合同审批延期/)
  await tap(ui, '修改并重新发起')
  await tap(ui, '授权团队通信')
  fill(ui, '核对原文', '新的要点与合同。')
  await until(() => ui.btn('开始协作通信').disabled)
  await ui.click('自主经营', '[data-module]')
  await until(() => ui.d.querySelector('[data-panel="12"]'))
  await ui.click('团队通信', '[data-module]')
  await until(() => ui.d.querySelector('.m51-heading'))
  assert.equal(ui.d.querySelector('.m51 [aria-label="核对原文"]').value, '')
})
