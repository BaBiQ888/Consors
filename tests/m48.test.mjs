import { test } from 'node:test'
import assert from 'node:assert/strict'
import { load } from './load.mjs'
import { html, run, wait } from './browser-fixture.mjs'
import { config, createHandler, gatewayPage } from '../backend/dist/http/gateway.js'
import { openDuty } from '../backend/dist/modules/workforce/application/duty.js'

const [{ runDecision, sample, maxRounds, candidates }, { makeCompany }] = await Promise.all(
  ['frontend/modules/employees/application/decisions.ts', 'shared/domain/office/model.ts'].map((k) => load(k)),
)
const company = () => makeCompany('开放日工作室', true)
function options(model, c = company()) {
  return {
    approved: true,
    engine: 'model',
    company: c,
    owner: c.staff[0].id,
    rounds: maxRounds,
    model,
  }
}
const reply = (plan, extra = {}) => JSON.stringify({ plan, ...extra })
const source = {
  name: '报价.txt',
  goal: '核算金额合计。',
  text: '甲店 120 元。\r\n\r\n乙店 80 元。',
}
const samplePlan = [
  reply(['find', 'quote', 'finish'], { query: '合计' }),
  reply(['sum', 'quote', 'finish'], { lines: [1, 2] }),
  reply(['quote', 'finish'], { lines: [3, 4] }),
  reply(['finish']),
]

test('M48 · 合计未命中时改算明细，已有合计直接引用，保留真实行号', async () => {
  const result = await runDecision(sample, { approved: true })
  assert.equal(result.status, 'done')
  assert.equal(result.calls, 0)
  assert.deepEqual(
    result.steps.map((s) => s.tool),
    ['find', 'sum', 'quote', 'finish'],
  )
  assert.deepEqual(result.steps[0].lines, [])
  assert.ok(result.steps[1].changed)
  assert.match(result.text, /余位合计 32 席。〔第 1、2 行〕/)
  assert.match(result.text, /周四前复核报名表。〔第 3 行〕/)
  assert.match(result.text, /延期风险。〔第 4 行〕/)
  const total = await runDecision(
    { ...sample, text: '余位合计 32。', goal: '核对余位合计，整理简报。' },
    { approved: true },
  )
  assert.equal(total.text, '余位合计 32。〔第 1 行〕')
  assert.deepEqual(
    total.steps.map((s) => s.tool),
    ['find', 'quote', 'finish'],
  )
  const books = await runDecision(source, { approved: true })
  assert.match(books.text, /合计 200 元。〔第 1、3 行〕/)
  assert.match(books.text, /乙店 80 元。〔第 3 行〕/)
})

test('M48 · 缺料时停止，原文变化需重新授权，拒绝空白、过长和隐藏方向符', async () => {
  const draft = { ...sample, text: sample.text.split('\n').slice(0, 3).join('\n') }
  const partial = await runDecision(draft, { approved: true })
  assert.equal(partial.status, 'blocked')
  assert.equal(partial.text, '')
  assert.equal(partial.steps.at(-1).need, 'risks')
  await assert.rejects(runDecision(sample, { approved: false }), /授权/)
  await assert.rejects(
    runDecision({ ...sample, goal: '对外发邮件' }, { approved: true }),
    /无法识别目标/,
  )
  await assert.rejects(runDecision(sample, { approved: true, resume: partial }), /重新开始/)
  const fixed = await runDecision(
    { ...draft, text: draft.text + '\n桌椅运输有延误风险。' },
    { approved: true },
  )
  assert.match(fixed.text, /运输有延误风险。〔第 4 行〕/)
  for (const text of ['  ', 'a'.repeat(12001), 'a\n'.repeat(300), '正文\u202e'])
    await assert.rejects(runDecision({ ...sample, text }, { approved: true }))
  assert.equal((await runDecision(sample, { approved: true })).status, 'done')
})

test('M48 · 模型收到上一步的工具结果，每个计划仅执行第一项，交付由原文和本机数值生成', async () => {
  const turns = []
  const opt = options(async (owner, prompt, material, signal, kind, target) => {
    turns.push({ owner, prompt, material: JSON.parse(material), kind, target })
    return samplePlan[turns.length - 1]
  })
  const res = await runDecision(sample, opt)
  assert.equal(res.status, 'done')
  assert.equal(res.text, (await runDecision(sample, { approved: true })).text)
  assert.equal(turns.length, 4)
  assert.equal(res.calls, 4)
  assert.ok(
    turns.every(
      (t) =>
        t.owner === opt.owner &&
        t.kind === 'private' &&
        t.target === res.id &&
        t.prompt.length <= 1200,
    ),
  )
  assert.deepEqual(
    turns[0].material.rows,
    sample.text.split('\n').map((s, i) => [i + 1, s]),
  )
  assert.deepEqual(
    turns.map((t) => t.material.history.length),
    [0, 1, 2, 3],
  )
  assert.equal(turns[2].material.history[1].summary, '余位合计 32 席。')
  assert.doesNotMatch(JSON.stringify(turns), /开放日工作室|虚构|\.txt/)
  assert.ok(res.steps[1].changed)
})

test('M48 · 仅允许受控工具、严格参数和真实行号，拒绝伪造结果或跳过依据', async () => {
  for (const raw of [
    '没有资料',
    '{"tool":"finish"}',
    reply(['find', 'exec', 'finish'], { query: '余位' }),
    reply(['quote', 'finish'], { lines: [1], body: '伪造' }),
    reply(['quote', 'finish'], { lines: ['1'] }),
    reply(['quote', 'finish'], { lines: [1, 1] }),
    reply(['quote', 'finish'], { lines: [2] }),
    reply(['quote', 'finish'], { lines: [25] }),
    reply(['sum', 'finish'], { lines: [1, 3], total: 888 }),
    reply(['finish'], { path: '/private' }),
    reply(['ask'], { need: '__proto__' }),
    reply(['quote', 'finish', 'find'], { lines: [1] }),
    reply(['find', 'finish'], { query: '\n' }),
  ]) {
    const result = await runDecision(
      source,
      options(async () => raw),
    )
    assert.equal(result.status, 'failed', raw)
    assert.equal(result.text, '')
    assert.equal(result.calls, 1)
  }
  const short = await runDecision(
    sample,
    options(async () => reply(['finish'])),
  )
  assert.equal(short.status, 'blocked')
  assert.equal(short.steps.at(-1).need, 'total')
  const more = await runDecision(
    sample,
    options(async () => reply(['ask'], { need: 'actions' })),
  )
  assert.equal(more.status, 'blocked')
  assert.match(more.message, /负责人/)
})

test('M48 · 数字工具拒绝不同单位、遗漏场次、重复总数或有歧义的数字', async () => {
  for (const line of [
    '乙店 6 席。',
    '乙店 8.3 元。',
    '乙店 -9 元。',
    '乙店 1,000 元。',
    '乙店 1800000000 元。',
    '乙店 08 元。',
    '乙店 10 人 9 元。',
    '合计 120 元。',
  ]) {
    const result = await runDecision(
      { ...source, text: '甲店 20 元。\n' + line },
      options(async () => reply(['sum', 'finish'], { lines: [1, 2] })),
    )
    assert.equal(result.status, 'failed', line)
    assert.equal(result.text, '')
  }
  const omitted = await runDecision(
    { ...sample, text: sample.text + '\n展厅余位 6 席。' },
    options(async () => samplePlan[1]),
  )
  assert.equal(omitted.status, 'failed')
  assert.match(omitted.message, /未选全/)
  const conflict = { ...sample, text: sample.text + '\n余位合计 40 席。' }
  const bad = await runDecision(conflict, { approved: true })
  assert.equal(bad.status, 'blocked')
  assert.equal(bad.steps.at(-1).need, 'conflict')
  assert.equal(bad.text, '')
  const good = await runDecision(
    { ...conflict, text: conflict.text.replace('40 席', '32 席') },
    { approved: true },
  )
  assert.equal(good.status, 'done')
  assert.equal(
    good.steps.some((s) => s.tool === 'sum'),
    false,
  )
})

test('M48 · 余位合计简写、错单位和同一行冲突在本机及模型交付前均会拦截', async () => {
  for (const line of ['合计 40 席。', '总计：40 席。', '余位合计 32 元。', '余位合计 32 席，另计 8 席。']) {
    const input = { ...sample, text: sample.text + '\n' + line }
    let i = 0
    for (const config of [{ approved: true }, options(async () => samplePlan[i++])]) {
      const bad = await runDecision(input, config)
      assert.equal(bad.status, 'blocked', line)
      assert.equal(bad.steps.at(-1).need, 'conflict')
      assert.equal(bad.text, '')
    }
  }
  const good = await runDecision(
    { ...sample, text: sample.text + '\n总计：32 席。\n收入合计 40 元。' },
    { approved: true },
  )
  assert.equal(good.status, 'done')
  assert.match(good.text, /总计：32 席。〔第 5 行〕/)
  assert.ok(!good.steps.some((s) => s.tool === 'sum'))
})

test('M48 · 同一单位的金额合计与明细矛盾时不能引用或按模型计算后交稿', async () => {
  const input = { ...source, text: source.text + '\n金额合计 300 元。' }
  const actions = [reply(['sum', 'finish'], { lines: [1, 3] }), reply(['finish'])]
  for (const config of [{ approved: true }, options(async () => actions.shift())]) {
    const bad = await runDecision(input, config)
    assert.equal(bad.status, 'blocked')
    assert.equal(bad.steps.at(-1).need, 'conflict')
    assert.equal(bad.text, '')
  }
  const fixed = await runDecision(
    { ...input, text: input.text.replace('300 元', '200 元') },
    { approved: true },
  )
  assert.equal(fixed.status, 'done')
  assert.match(fixed.text, /金额合计 200 元。〔第 4 行〕/)
})

test('M48 · 单轮授权可续，不可重放、跨公司复用或篡改历史', async () => {
  let count = 0
  const opt = options(async () => samplePlan[count++])
  opt.rounds = 1
  const paused = await runDecision(sample, opt)
  assert.equal(paused.status, 'paused')
  assert.equal(count, 1)
  await assert.rejects(
    runDecision({ ...sample, text: sample.text + '变动' }, { ...opt, resume: paused }),
    /变化/,
  )
  await assert.rejects(runDecision(sample, { ...opt, resume: structuredClone(paused) }), /重新开始/)
  await assert.rejects(runDecision(sample, { ...options(opt.model), resume: paused }), /变化/)
  paused.steps[0].summary = '伪造历史'
  const flight = runDecision(sample, { ...opt, rounds: 3, resume: paused })
  await assert.rejects(runDecision(sample, { ...opt, resume: paused }), /已使用/)
  const done = await flight
  assert.equal(done.id, paused.id)
  assert.equal(done.status, 'done')
  assert.equal(done.calls, 4)
  assert.doesNotMatch(done.steps[0].summary, /伪造历史/)
})

test('M48 · 员工或版本变化、停止和预算错误不采用迟到回复，不自动重试', async () => {
  const state = company()
  state.staff[0].agent = {
    model: null,
    tools: ['plan_team', 'build_brief', 'cite_lines'],
    system: '',
  }
  assert.ok(candidates(state, 'local').some((s) => s.id === state.staff[0].id))
  assert.ok(!candidates(state, 'model').some((s) => s.id === state.staff[0].id))
  await assert.rejects(
    runDecision(
      sample,
      options(() => assert.fail(), state),
    ),
    /仅允许本地/,
  )
  await assert.rejects(
    runDecision(sample, { ...options(() => assert.fail()), canWrite: () => false }),
    /过期/,
  )
  for (const scenario of ['stop', 'revoke', 'budget', 'switch']) {
    const c = company(),
      ab = new AbortController()
    let live = c,
      requests = 0
    const opt = options(async () => {
      requests++
      if (scenario === 'stop') ab.abort()
      if (scenario === 'revoke') c.staff[0].agent = { model: null, tools: [], system: '' }
      if (scenario === 'switch') live = company()
      if (scenario === 'budget') throw Error('调用额度不足')
      return samplePlan[0]
    }, c)
    const result = await runDecision(sample, { ...opt, read: () => live, signal: ab.signal })
    assert.equal(requests, 1)
    assert.equal(result.status, scenario === 'stop' ? 'stopped' : 'failed')
    assert.equal(result.text, '')
    assert.equal(result.steps.length, 0)
    if (scenario === 'budget') assert.match(result.message, /额度不足/)
  }
})

test('M48 · 重复动作和超出 8 轮上限时停止，未授权不调用模型', async () => {
  const opt = options(async () => samplePlan[0])
  const repeat = await runDecision(sample, opt)
  assert.match(repeat.message, /重复/)
  assert.equal(repeat.calls, 2)
  let i = 0
  const endless = options(async () => reply(['find', 'finish'], { query: String(i++) }))
  await assert.rejects(runDecision(sample, { ...endless, approved: false }), /授权/)
  await assert.rejects(runDecision(sample, { ...endless, rounds: maxRounds + 1 }), /执行策略无效/)
  assert.equal(i, 0)
  const blocked = await runDecision(sample, endless)
  assert.equal(blocked.status, 'blocked')
  assert.equal(i, maxRounds)
  assert.doesNotMatch(blocked.message, /轮|上限/)
  assert.equal(blocked.text, '')
})

const qs = (ui, selector) => ui.d.querySelector('.m48 ' + selector)
const input = (ui, label) => qs(ui, '[aria-label="' + label + '"]')
async function until(check) {
  for (let i = 0; i < 280; i++) {
    const value = check()
    if (value) return value
    await wait()
  }
  assert.fail('未等到决策界面的预期状态')
}
async function enter(ui) {
  await ui.click('经营工作台', 'nav button')
  await ui.click('模型决策', '[data-module]')
  await until(() => input(ui, '授权本次决策'))
}
async function writeDecision(ui, text = sample.text) {
  assert.doesNotMatch(ui.d.querySelector('.m48').textContent, /载入开放日示例|试试缺少风险|决策轮数|整单最多/)
  await ui.fill(input(ui, '决策目标'), sample.goal)
  await ui.fill(input(ui, '决策资料名'), sample.name)
  await ui.fill(input(ui, '决策原文'), text)
}
async function approve(ui, label = '开始决策') {
  const box = await until(() => input(ui, '授权本次决策'))
  assert.equal(box.checked, false)
  box.click()
  await until(() => !ui.btn(label, '.m48 button').disabled)
  await ui.click(label, '.m48 button')
}

test('M48 · 打包离线界面演练缺料、重新授权、下载、脱敏记录与转交独立评估', async (t) => {
  const ui = await run(t)
  await enter(ui)
  await writeDecision(ui, sample.text.split('\n').slice(0, 3).join('\n'))
  assert.ok(ui.btn('开始决策').disabled)
  await approve(ui)
  const extra = await until(() => input(ui, '补充决策材料'))
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(extra), 'value').set.call(
    extra,
    sample.text.split('\n')[3],
  )
  extra.dispatchEvent(new ui.w.Event('input', { bubbles: true }))
  await until(() => !ui.btn('追加并重新核对').disabled)
  await ui.click('追加并重新核对')
  assert.equal(input(ui, '决策原文').value, sample.text)
  await approve(ui)
  const body = (await until(() => qs(ui, 'article pre'))).textContent
  assert.match(body, /余位合计 32/)
  assert.match(qs(ui, '.m48-steps').textContent, /已调整计划/)
  await ui.click('下载简报')
  assert.equal(await ui.downloads.at(-1).blob.text(), body)
  const records = ui.w.localStorage.getItem('consors:trace:v1:' + ui.company().id)
  assert.doesNotMatch(records, /小林|报名表|开放日|合计 32/)
  assert.ok(JSON.parse(records).some((row) => row.module === 48 && row.status === 'blocked'))
  await ui.click('转交质量评估')
  await until(() => ui.d.querySelector('[data-panel="52"] [aria-label="核对原文"]'))
  assert.equal(ui.d.querySelector('[aria-label="核对原文"]').value, sample.text)
  assert.equal(ui.d.querySelector('[aria-label="拟交付稿"]').value, body)
  assert.ok(!ui.d.querySelector('[aria-label="授权本次评审"]').checked)
})

test('M48 · 打包服务版通过真实值班队列逐轮提交，受控模型回复和费用进入回执', async (t) => {
  const c = company(),
    client = 'b'.repeat(48)
  const requests = []
  const settings = config({ CONSORS_MODEL: 'test-m48' })
  const transport = async (_url, options) => {
    requests.push(JSON.parse(options.body))
    return Response.json({
      choices: [{ finish_reason: 'stop', message: { content: samplePlan[requests.length - 1] } }],
      usage: { prompt_tokens: 120, completion_tokens: 15 },
    })
  }
  const db = openDuty({ path: ':memory:', settings, transport, prices: [2, 3] })
  t.after(() => db.close())
  const handle = createHandler(settings, html, transport, db)
  db.request({ company: c.id, client, action: 'limit', target: '', calls: 4, usd: 1000000 })
  const ui = await run(
    t,
    { companies: [c], active: c.id },
    {
      html: gatewayPage(html, settings, true),
      client,
      fetch: (path, opts) =>
        handle(
          new Request(settings.origin + path, {
            ...opts,
            headers: {
              ...opts.headers,
              origin: settings.origin,
              host: new URL(settings.origin).host,
            },
          }),
        ),
    },
  )
  await enter(ui)
  await writeDecision(ui)
  await until(() => input(ui, '授权本次决策') && qs(ui, '.m48-notice'))
  assert.equal(input(ui, '决策轮数'), null)
  assert.doesNotMatch(qs(ui, '.m48-grant').textContent, /轮/)
  assert.equal(requests.length, 0)
  await approve(ui)
  await until(() => qs(ui, 'article pre'))
  assert.match(qs(ui, 'article pre').textContent, /余位合计 32/)
  assert.equal(requests.length, 4)
  const context = JSON.parse(JSON.parse(requests[2].messages[1].content).source)
  assert.match(context.history[1].summary, /32 席/)
  const ledger = db.request({ company: c.id, client, action: 'sync' })
  assert.equal(ledger.totals.used, 4)
  assert.equal(new Set(ledger.jobs.map((j) => j.target)).size, 1)
  assert.ok(
    ledger.jobs.every((j) => j.status === 'done' && j.usage.input === 120 && j.estimate > 0),
  )
  await ui.click('修改目标或材料')
  await until(() => qs(ui, '[role="alert"]')?.textContent.includes('额度不足'))
  assert.equal(ui.all('.m48-grant').length, 0)
})
