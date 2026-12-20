import { busyTask } from './office-work.mjs'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { load } from './load.mjs'
import { run, wait } from './browser-fixture.mjs'

const [model, api, evolution] = await Promise.all(
  ['shared/domain/office/model.ts', 'frontend/modules/employees/application/planning.ts', 'shared/domain/knowledge/learning.ts'].map((name) => load(name)),
)
const setup = () => model.makeCompany('红松书店', true)
const signal = () => new AbortController().signal
const step = (p, key) => p.steps.find((s) => s.key === key)
const sample = api.sample

test('M43 · 本机 Pi 依赖计划与逐行复核，常规分类漏掉的延期自动重试一次', async () => {
  const c = setup(),
    before = structuredClone(c)
  const p = api.plan(c, sample)
  assert.deepEqual(
    p.steps.map((s) => s.key),
    ['read', 'facts', 'actions', 'risks', 'figures', 'audit', 'publish'],
  )
  assert.deepEqual(step(p, 'audit').after, ['facts', 'actions', 'risks', 'figures'])
  assert.deepEqual(step(p, 'publish').after, ['audit'])
  const seen = []
  const out = await api.execute(c, p, true, signal(), {
    update: (q) => {
      const current = q.steps.find((n) => n.status === 'running')
      if (!current) return
      seen.push(current.key)
      assert.ok(current.after.every((k) => step(q, k).status === 'done'))
      assert.equal(q.body, '')
    },
  })
  assert.equal(out.status, 'done')
  assert.deepEqual(seen, [
    'read',
    'facts',
    'actions',
    'risks',
    'risks',
    'figures',
    'audit',
    'publish',
  ])
  assert.equal(step(out, 'risks').attempts, 2)
  assert.equal(step(out, 'risks').corrected, true)
  assert.match(out.body, /800 册。 〔第 1 行〕/)
  assert.match(out.body, /展架运输延期，现场陈列可能受影响。 〔第 4 行〕/)
  assert.equal(step(out, 'facts').evidence.length, 1)
  assert.deepEqual(
    api.verify(
      sample.text,
      out.steps.filter((s) => s.evidence.length),
    ),
    [1, 2, 3, 4],
  )
  assert.equal(api.delivery(c, out).text, out.body)
  assert.throws(
    () => api.verify(sample.text, [{ key: 'facts', evidence: [{ value: '800 册', line: 3 }] }]),
    /不一致/,
  )
  assert.deepEqual(c, before)
})

test('M43 · 分工随目标变化，标题依赖要点，代码运行传来的余位数字可直接核对', async () => {
  const c = setup()
  const p = api.plan(c, { ...sample, goal: '请拟标题和整理要点，不要风险。' })
  assert.deepEqual(step(p, 'titles').after, ['facts'])
  assert.ok(!step(p, 'risks'))
  const titles = await api.execute(c, p, true, signal())
  assert.equal(titles.status, 'done')
  assert.match(titles.body, /标题为建议/)
  const numbers = api.plan(c, {
    name: 'stdout.txt',
    goal: '提取关键数字与要点，保留原文行号。',
    text: '余位合计 32',
  })
  assert.equal((await api.execute(c, numbers, true, signal())).status, 'done')
  assert.throws(() => api.plan(c, { ...sample, goal: '触发打款' }), /未识别/)
  assert.throws(() => api.plan(c, { ...sample, text: 'a'.repeat(api.maxText + 1) }), /12000/)
  assert.throws(() => api.plan(c, { ...sample, goal: '目标\u202e' }), /有效/)
})

test('M43 · 仅补做缺料分支，保留独立成果和原始行号，缺料时不能交付', async () => {
  const c = setup(),
    p = api.plan(c, { ...sample, text: '\r\n首批手册限量 42 本。\r\n林夏负责周五发货。' })
  const b = await api.execute(c, p, true, signal())
  assert.equal(b.status, 'blocked')
  assert.equal(step(b, 'risks').attempts, 2)
  assert.equal(step(b, 'figures').status, 'done')
  assert.equal(step(b, 'audit').attempts, 0)
  assert.throws(() => api.delivery(c, b), /完成/)
  assert.throws(() => api.supplement(c, b, ' '), /请为/)
  assert.throws(() => api.supplement(c, b, 'a'.repeat(12000)), /12000/)
  const next = api.supplement(c, b, '样书校对尚未确认。')
  assert.equal(next.id, p.id)
  assert.throws(() => api.supplement(c, b, '旧单不能重放'), /已使用/)
  await assert.rejects(api.execute(c, next, false, signal()), /授权/)
  const result = await api.execute(c, next, true, signal())
  assert.equal(result.status, 'done')
  assert.equal(step(result, 'read').attempts, 2)
  assert.equal(step(result, 'figures').attempts, 1)
  assert.equal(step(result, 'actions').attempts, 1)
  assert.equal(step(result, 'risks').attempts, 3)
  assert.match(result.body, /限量 42 本。 〔第 2 行〕/)
  assert.match(result.body, /样书校对尚未确认。 〔第 4 行〕/)
})

test('M43 · 超长句不占用候选名额，追加的行动和数字可按原行完成复核', async () => {
  const c = setup()
  const text = Array.from(
    { length: 6 },
    (_, i) => '负责人负责核查 ' + (i + 1) + ' 件' + '说明'.repeat(300) + '。',
  ).join('\n')
  const p = api.plan(c, { ...sample, text, goal: '整理行动清单和关键数字' })
  const blocked = await api.execute(c, p, true, signal())
  assert.equal(blocked.status, 'blocked')
  const next = api.supplement(c, blocked, '小林负责周五核对名单。\n共收到 17 件。')
  const result = await api.execute(c, next, true, signal())
  assert.equal(result.status, 'done')
  assert.deepEqual(step(result, 'actions').evidence, [{ line: 7, value: '小林负责周五核对名单。' }])
  assert.deepEqual(step(result, 'figures').evidence, [{ line: 8, value: '共收到 17 件。' }])
})

test('M43 · 计划只接受本人本次授权，拒绝篡改、重复并发和过期工作区', async () => {
  const c = setup(),
    p = api.plan(c, sample)
  assert.throws(() => {
    p.input.text = '替换'
  }, TypeError)
  await assert.rejects(api.execute(c, structuredClone(p), true, signal()), /已使用/)
  await assert.rejects(api.execute(c, p, false, signal()), /授权/)
  await assert.rejects(api.execute(setup(), p, true, signal()), /公司/)
  await assert.rejects(api.execute(c, p, true, signal(), { canWrite: () => false }), /过期/)
  const owner = c.staff.find((s) => s.id !== step(p, 'facts').owner.id)
  const q = api.reassign(c, p, 'facts', owner.id)
  assert.equal(step(q, 'facts').owner.id, owner.id)
  await assert.rejects(api.execute(c, p, true, signal()), /已使用/)
  const flight = api.execute(c, q, true, signal())
  await assert.rejects(api.execute(c, q, true, signal()), /已使用/)
  const done = await flight
  await assert.rejects(api.execute(c, done, true, signal()), /授权/)
  assert.throws(() => api.delivery(setup(), done), /公司/)
})

test('M43 · 尊重员工权限和空闲状态，权限在执行中撤销时丢弃结果', async () => {
  const c = setup()
  const first = c.staff[0]
  c.tasks.push(busyTask(first.id, 'taken'))
  assert.ok(api.plan(c, sample).steps.every((s) => s.owner.id !== first.id))
  assert.throws(() => api.plan(c, { ...sample, lead: first.id }), /空闲/)
  const p = api.plan(c, sample)
  const result = await api.execute(c, p, true, signal(), {
    update: (s) => {
      if (step(s, 'actions').status === 'running') {
        const owner = c.staff.find((item) => item.id === step(s, 'actions').owner.id)
        owner.agent = { model: null, system: '', tools: [] }
      }
    },
  })
  assert.equal(result.status, 'failed')
  assert.equal(result.body, '')
  assert.deepEqual(step(result, 'actions').evidence, [])
  assert.ok(!api.current(c, result))
  await assert.rejects(api.execute(c, result, true, signal()), /权限/)
  for (const s of c.staff)
    s.agent = { model: null, system: '', tools: ['build_brief', 'plan_team'] }
  assert.throws(() => api.plan(c, sample), /原文核查/)
})

test('M43 · 单步执行、停止及重新授权，已交付步骤不再执行', async () => {
  const c = setup(),
    p = api.plan(c, sample)
  const paused = await api.execute(c, p, true, signal(), { one: true })
  assert.equal(paused.status, 'paused')
  assert.equal(paused.steps.filter((s) => s.status === 'done').length, 1)
  assert.throws(() => api.reassign(c, paused, 'actions', c.staff[0].id), /首次执行/)
  const ctrl = new AbortController()
  const stopped = await api.execute(c, paused, true, ctrl.signal, {
    update: (q) => {
      if (step(q, 'actions').status === 'running') ctrl.abort()
    },
  })
  assert.equal(stopped.status, 'stopped')
  assert.equal(stopped.body, '')
  assert.equal(step(stopped, 'actions').status, 'stopped')
  await assert.rejects(api.execute(c, stopped, false, signal()), /授权/)
  const result = await api.execute(c, stopped, true, signal())
  assert.equal(result.status, 'done')
  assert.equal(step(result, 'read').attempts, 1)
  assert.equal(step(result, 'facts').attempts, 1)
  assert.equal(step(result, 'actions').attempts, 2)
})

test('M43 · M46 规则须主动采用，停用后即使恢复相同版本也不能复用先前授权', async () => {
  const c = setup()
  const d = {
    company: c.id,
    owner: '',
    feedback: '',
    demo: true,
    keys: evolution.evidence(c, '', '', true).map((e) => e.key),
  }
  evolution.activate(c, evolution.preview(c, d), true)
  const rules = evolution.activeRules(c)
  const input = { ...sample, goal: '说明本次发布要点。' }
  assert.equal(api.plan(c, input).steps.length, 4)
  assert.throws(() => api.plan(c, { ...input, goal: '说明要点，不要风险', rules }), /冲突/)
  const p = api.plan(c, { ...input, rules })
  assert.ok(step(p, 'risks') && step(p, 'actions'))
  const done = await api.execute(c, p, true, signal())
  assert.match(done.body, /原文行号索引/)
  const waiting = api.plan(c, { ...input, rules })
  evolution.switchVersion(c, c.id, evolution.track(c, ''), 0, true)
  evolution.switchVersion(c, c.id, evolution.track(c, ''), 1, true)
  await assert.rejects(api.execute(c, waiting, true, signal()), /规则/)
  assert.throws(() => api.delivery(c, done), /规则/)
})

async function until(predicate) {
  for (let i = 0; i < 180; i++) {
    const value = predicate()
    if (value) return value
    await wait()
  }
  assert.fail('未到达预期状态 ' + predicate)
}
async function open(t) {
  const ui = await run(t)
  await ui.click('经营工作台', 'nav button')
  await ui.click('自主规划', '[data-module]')
  return ui
}
const tap = async (ui, selector) => {
  const target = ui.d.querySelector(selector)
  assert.ok(target && !target.disabled, selector)
  target.click()
  await wait()
}
async function writePlan(ui, input = sample) {
  assert.doesNotMatch(ui.d.querySelector('.m43').textContent, /载入发布示例|演练缺料/)
  await ui.fill('[aria-label="CEO 目标"]', input.goal)
  await ui.fill('[aria-label="规划资料名"]', input.name)
  await ui.fill('[aria-label="规划原文"]', input.text)
}
const consent = '[aria-label="授权本次计划"]'
const result = '.m43-result pre'

test('M43 · 打包页面离线运行可单步、跨面板返回、下载，追踪不含材料或原文', async (t) => {
  const ui = await open(t)
  await writePlan(ui)
  await ui.click('生成计划')
  assert.ok(ui.btn('开始执行').disabled)
  await tap(ui, consent)
  await ui.click('执行一步')
  await until(() => ui.d.querySelector('.m43[aria-busy=false]'))
  assert.ok(ui.btn('继续执行').disabled)
  await ui.click('查看执行链路')
  assert.ok(ui.d.querySelector('[data-panel="47"]'))
  await ui.click('自主规划', '[data-module]')
  assert.ok(ui.btn('继续执行').disabled)
  await tap(ui, consent)
  await ui.click('继续执行')
  const output = (await until(() => ui.d.querySelector(result))).textContent
  assert.match(output, /800 册/)
  assert.match(output, /展架运输延期/)
  await ui.click('下载 Markdown', '.m43 button')
  assert.equal(await ui.downloads.at(-1).blob.text(), output)
  const trace = JSON.parse(ui.w.localStorage.getItem('consors:trace:v1:' + ui.company().id))
  assert.equal(trace.at(-1).status, 'done')
  assert.equal(trace.filter((r) => r.step === '分拣原文').length, 1)
  assert.doesNotMatch(JSON.stringify(ui.w.localStorage), /山雀书店|展架运输|为周五发布/)
  await ui.click('转交专业办公')
  assert.ok(ui.d.querySelector('.m18-text').value.includes('展架运输延期'))
})

test('M43 · 打包页面的缺料复跑重新要求授权，清空后不从本地公司恢复', async (t) => {
  const ui = await open(t)
  await writePlan(ui, { ...sample, text: sample.text.split('\n').slice(0, 3).join('\n') })
  await ui.click('生成计划')
  await tap(ui, consent)
  await ui.click('开始执行')
  const area = await until(() => ui.d.querySelector('[aria-label="补充原文"]'))
  assert.ok(!ui.d.querySelector(result))
  const trace = JSON.parse(ui.w.localStorage.getItem('consors:trace:v1:' + ui.company().id))
  assert.equal(trace.at(-1).status, 'blocked')
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(area), 'value').set.call(area, '签约延期。')
  area.dispatchEvent(new ui.w.Event('input', { bubbles: true }))
  await wait()
  await ui.click('追加并更新计划')
  assert.ok(ui.btn('继续执行').disabled)
  await tap(ui, consent)
  await ui.click('继续执行')
  const output = (await until(() => ui.d.querySelector(result))).textContent
  assert.match(output, /签约延期。 〔第 4 行〕/)
  await ui.click('清空本单')
  await ui.click('消息中心', '[data-module]')
  await ui.click('自主规划', '[data-module]')
  assert.equal(ui.d.querySelector('[aria-label="规划原文"]').value, '')
})

test('M43 · 复盘返回时保留原单，清空后新单不沿用上次材料或授权，规则逐条勾选', async (t) => {
  const c = setup()
  const d = {
    company: c.id,
    owner: '',
    feedback: '',
    demo: true,
    keys: evolution.evidence(c, '', '', true).map((e) => e.key),
  }
  evolution.activate(c, evolution.preview(c, d), true)
  const ui = await run(t, { active: c.id, companies: [c] })
  await ui.click('经营工作台', 'nav button')
  await ui.click('自主规划', '[data-module]')
  await writePlan(ui)
  await ui.click('生成计划')
  await tap(ui, consent)
  await ui.click('开始执行')
  await until(() => ui.d.querySelector(result))
  await ui.click('去复盘改进')
  await ui.click('打开自主规划')
  assert.match(ui.d.querySelector(result).textContent, /展架运输延期/)
  await ui.click('清空本单')
  assert.equal(ui.d.querySelector('[aria-label="规划原文"]').value, '')
  await writePlan(ui, evolution.sample)
  assert.equal(ui.d.querySelector('[aria-label="规划原文"]').value, evolution.sample.text)
  assert.equal(ui.d.querySelector(result), null)
  const rules = ui.all('.m43-rules input')
  assert.equal(rules.length, 3)
  for (const input of rules) {
    assert.ok(!input.checked)
    input.click()
    await wait()
  }
  await ui.click('生成计划')
  assert.ok(ui.btn('开始执行').disabled)
  await tap(ui, consent)
  await ui.click('开始执行')
  const output = (await until(() => ui.d.querySelector(result))).textContent
  assert.match(output, /原文行号索引/)
  assert.match(output, /消防检查/)
  assert.doesNotMatch(output, /800 册|展架运输/)
})
