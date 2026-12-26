import { test } from 'node:test'
import assert from 'node:assert/strict'
import { html, run, wait } from './browser-fixture.mjs'
import { load } from './load.mjs'
import { config, createHandler, gatewayPage } from '../backend/dist/http/gateway.js'
import { openDuty } from '../backend/dist/modules/workforce/application/duty.js'
import { verifyAftercare } from '../backend/dist/generated/aftercare-verification.js'

const [{ rehearse }, { trialInput }, { makeCompany }, { defaultEvaluationSuite }] = await Promise.all(
  ['frontend/modules/quality/application/aftercare.ts', 'frontend/application/pipeline.ts', 'shared/domain/office/model.ts', 'frontend/modules/quality/application/evaluation.ts'].map((mod) => load(mod)),
)
const { demoCorpus, demoQuestion } = await load('frontend/modules/knowledge/application/retrieval.ts')
const { examplePlugin } = await load('frontend/modules/tools/application/plugins.ts')
const facts = trialInput.text
  .split('\n')
  .filter((_, i) => [1, 3, 5].includes(i))
  .join('\n')
test('M53–57 · 便携验收验证原句、漏项、错误条件、两路并行、限轮恢复和策略对比', async () => {
  const { initial, low, a, b } = await verifyAftercare()
  assert.equal(initial.text, facts)
  assert.equal(low.grade.matched, 2)
  assert.equal(a.passed, 1)
  assert.equal(b.passed, 3)
})
test('M53–57 · 调整时限与行序后重新提取，找不到依据时不生成交稿', async () => {
  const lines = trialInput.text
    .replace('7 天', '15 天')
    .replace('3 个', '5 个')
    .split('\n')
    .reverse()
  const result = await rehearse({ ...trialInput, text: lines.join('\n') })
  assert.deepEqual(result.lines, [4, 6, 8])
  assert.equal(result.text, [3, 5, 7].map((i) => lines[i]).join('\n'))
  assert.equal(result.grade.pass, true)
  await assert.rejects(rehearse({ ...trialInput, text: '读书会每周更换海报。' }), /没有命中/)
})

async function open(t, initial, bridge) {
  const ui = await run(t, initial, bridge)
  await ui.click('经营工作台', 'nav button')
  const get = (s) => ui.d.querySelector(s)
  async function until(read, label) {
    for (let i = 0; i < 300; i++) {
      const value = read()
      if (value) return value
      await wait()
    }
    assert.fail(label + ' · ' + get('.ws-body')?.textContent.slice(-410))
  }
  const button = (name) => ui.all('.ws-body button').find((b) => b.textContent.trim() === name)
  async function press(...labels) {
    for (const name of labels) {
      const b = await until(() => {
        const b = button(name)
        return b && !b.disabled && b
      }, name)
      b.click()
      await wait()
      assert.equal(ui.all('.ws-body > .od-guide').length, 0)
    }
  }
  async function fill(label, value) {
    const selector = label.startsWith('.') ? label : '[aria-label="' + label + '"]'
    const el = await until(() => get(selector), label)
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, value)
    el.dispatchEvent(new ui.w.Event('input', { bubbles: true }))
    await wait()
  }
  async function approve(label, name) {
    const box = await until(() => get('[aria-label="' + label + '"]'), label)
    assert.ok(!box.checked && !box.disabled, label)
    assert.ok(button(name)?.disabled, name)
    box.click()
    await press(name)
  }
  async function report() {
    const before = ui.downloads.length
    await press('导出脱敏报告')
    assert.equal(ui.downloads.length, before + 1)
    const raw = await ui.downloads.at(-1).blob.text()
    assert.doesNotMatch(
      raw,
      /青禾|耳机|定制|退款|展架|签收|目标检索|接驳|研修室|\.txt|test-m57|sample\.aftercare/,
    )
    return JSON.parse(raw)
  }
  return { ...ui, get, until, press, approve, report, fill }
}

test('M53–57 · 工作台和评测表单不提供内置试跑，不创建执行记录', async (t) => {
  const { all, w, click, get } = await open(t)
  const keys = () => Object.keys(w.localStorage).filter((k) => /trace|m54|plugins/.test(k))
  const initial = keys()
  assert.equal(all('.ac-home, .ac-path, .od-guide').length, 0)
  assert.doesNotMatch(get('.ws-body').textContent, /一键核验|逐步体验|青禾耳机/)
  await click('Agent 评测', '[data-module]')
  assert.equal(get('[aria-label="原始输入"]').value, '')
  assert.equal(get('[aria-label="交付稿"]').value, '')
  assert.doesNotMatch(get('.ws-body').textContent, /载入售后基准|对照演练全文|青禾耳机/)
  assert.deepEqual(keys(), initial)
})
test('M38 → 54 · 经确认仅把选中摘录与问题带入临时检索，未写入个人记忆', async (t) => {
  const c = demoCorpus(makeCompany('资料检索', true))
  const { click, get, press, until, w, fill } = await open(t, { companies: [c], active: c.id })
  await click('混合检索', '[data-module]')
  await fill('混合检索问题', demoQuestion)
  await press('检索依据')
  get('[aria-label="选取摘录 1"]').click()
  const flag = await until(() => get('[aria-label="转交依据"] input'), '转交')
  assert.ok(get('[aria-label="转交依据"]').textContent.includes('转交企业记忆'))
  flag.click()
  await press('转交企业记忆')
  const page = await until(() => get('.m54'), '企业记忆')
  assert.match(page.textContent, /本次转入/)
  assert.equal(page.querySelector('textarea').value, '怎么退钱')
  assert.match(page.querySelector('pre').textContent, /退款/)
  assert.doesNotMatch(page.querySelector('pre').textContent, /维修服务/)
  assert.ok(!Object.keys(w.localStorage).some((k) => k.includes(':m54:')))
})
test('M54 → 53 → 55 → 56 → 57 → 47 · 逐步授权与全文复核，导出脱敏的五段关联链路', async (t) => {
  const { click, press, approve, until, all, get, report, fill } = await open(t)
  await click('企业记忆', '[data-module]')
  await fill('资料名', trialInput.name)
  await fill('资料原文', trialInput.text)
  await press('保存到个人记忆')
  await fill('.m54 textarea', trialInput.goal)
  await press('召回依据', '全选依据', '转交上下文引擎', '压缩上下文')
  assert.equal(get('.m53-preview').textContent, facts)
  assert.ok(get('[aria-label="压缩前估算"]').value > 0)
  await approve('核对压缩文本', '转交插件中心')
  assert.equal(get('[aria-label="选定文本"]').value, facts)
  await press('粘贴 JSON')
  await fill('插件清单', examplePlugin)
  await press('检查插件')
  await approve('同意本版权限', '确认安装')
  await approve('授权本次插件', '运行插件')
  assert.equal(get('.m55-output').textContent, facts)
  await press('转交可视化工作流')
  await approve('授权本次工作流', '运行工作流')
  await press('转交 Agent 评测')
  assert.deepEqual(
    all('.m57 textarea')
      .slice(0, 2)
      .map((e) => e.value),
    [facts, facts],
  )
  await fill('原始输入', trialInput.text)
  await press('重新提取预期')
  assert.deepEqual(
    all('.m57 textarea')
      .slice(0, 2)
      .map((e) => e.value),
    [trialInput.text, facts],
  )
  await press('核验交付稿')
  await until(() => get('.m57-grade[data-pass=true]'), '通过')
  assert.equal((await report()).grade.score, 100)
  await press('查看执行链路')
  assert.match(get('.m47-focus')?.textContent || '', /5 条关联链路/)
  const { traces, summary } = await report()
  assert.equal(summary.calls, 0)
  assert.equal(traces.length, 5)
  let row = traces.find((s) => s.module === 57)
  for (const module of [56, 55, 53, 54]) {
    row = traces.find((s) => s.index === row.parent)
    assert.equal(row?.module, module)
  }
})

test('M57 → 47 · 服务版通过三次受控模型响应，对照实际队列回执汇总用量和估算费用', async (t) => {
  const c = makeCompany('本机评测工作室', true),
    client = 'e'.repeat(48)
  const settings = config({ CONSORS_MODEL: 'test-m57' })
  const calls = [],
    suite = defaultEvaluationSuite()
  const transport = async (_url, options) => {
    const source = JSON.parse(JSON.parse(options.body).messages[1].content).source
    calls.push(source)
    return Response.json({
      choices: [{ finish_reason: 'stop', message: { content: source } }],
      usage: { prompt_tokens: 111, completion_tokens: 22 },
    })
  }
  const db = openDuty({ path: ':memory:', settings, transport, prices: [2, 3] })
  t.after(() => db.close())
  db.request({ company: c.id, client, action: 'limit', target: '', calls: 3, usd: 1000000 })
  const handle = createHandler(settings, html, transport, db)
  const { press, approve, get, until, click, w, report, all, fill } = await open(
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
  await click('Agent 评测', '[data-module]')
  await press('批量评测')
  for (const [i, task] of suite.entries()) {
    if (i) await press('添加任务')
    await fill('任务名', task.name)
    await fill('任务目标', task.goal)
    await fill('任务原文', task.reference)
    await fill('预期原文', task.expected.join('\n'))
  }
  const choice = await until(
    () => all('.m57 select')[1]?.querySelector('option[value^="model/"]'),
    '选择模型',
  )
  const b = choice.parentElement
  b.value = choice.value
  b.dispatchEvent(new w.Event('change', { bubbles: true }))
  await until(() => !get('[aria-label="授权本次评测"]').disabled, '本机额度')
  assert.equal(calls.length, 0)
  await approve('授权本次评测', '开始对比')
  await until(() => all('.m57-stat').some((s) => s.textContent.includes('333 / 66')), '模型用量')
  assert.deepEqual(
    calls,
    suite.map((t) => t.reference),
  )
  const ledger = db.request({ company: c.id, client, action: 'sync' })
  assert.equal(ledger.totals.used, 3)
  assert.equal(new Set(ledger.jobs.map((j) => j.target)).size, 1)
  const data = await report()
  assert.equal(data.status, 'done')
  assert.equal(data.rows.length, 6)
  assert.equal(data.strategies[1].sent, 3)
  assert.equal(data.strategies[1].passed, 3)
  assert.equal(
    data.strategies[1].estimate,
    ledger.jobs.reduce((n, j) => n + j.estimate, 0),
  )
  assert.ok(data.strategies[1].estimate > 0)
  await press('查看执行链路')
  const { traces, summary } = await report()
  assert.equal(traces.length, 1)
  assert.equal(traces[0].module, 57)
  assert.equal(summary.calls, 3)
  assert.equal(summary.input, 333)
  assert.equal(summary.output, 66)
  assert.equal(summary.estimated, data.strategies[1].estimate)
})
