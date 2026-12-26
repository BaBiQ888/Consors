import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fillField } from './manual-input.mjs'
import { build } from 'esbuild'
import { JSDOM, VirtualConsole } from 'jsdom'
import { load } from './load.mjs'

const [
  { compactContext, estimateContextSize, createContextCache, contextCacheLifetime, defaultContextBudget },
  { trialInput },
  { makeCompany },
  { defaults },
] = await Promise.all(
  ['frontend/modules/knowledge/application/context.ts', 'frontend/application/pipeline.ts', 'shared/domain/office/model.ts', 'shared/domain/employees/agent.ts'].map((name) => load(name)),
)
const company = () => makeCompany('示例工作室', true)
const expected = [
  '青禾耳机支持签收后 7 天内无理由退货。',
  '退款在 3 个工作日内原路退回。',
  '刻字定制不支持无理由退货。',
].join('\n')

test('M53 · 售后样例可复核，保留三条原句、例外和时限，正文计入换行预算', () => {
  const output = compactContext(trialInput)
  assert.deepEqual(compactContext(trialInput), output)
  assert.equal(output.text, expected)
  assert.equal(output.matched, true)
  assert.match(output.parts[0].reason, /青禾耳机、无理由退货/)
  assert.equal(output.before, 253)
  assert.equal(output.after, 51)
  assert.equal(output.overBudget, 0)
  assert.deepEqual(
    output.parts.map((p) => p.line),
    [2, 4, 6],
  )
  assert.equal(compactContext(trialInput, 51).text, expected)
  const reduced = compactContext(trialInput, 50)
  assert.ok(reduced.after <= 50)
  assert.ok(reduced.overBudget >= 1)
  assert.equal(reduced.after, estimateContextSize(reduced.text))
  assert.throws(() => compactContext(trialInput, 2), /完整原句/)
})

test('M53 · 自定义资料保留 CRLF、空行、单行多个片段的原文坐标，不混入近似重复', () => {
  const text =
    '前言。\r\n\r\n  设计预算 100 元。闲聊。设计预算 120 元。 \r设计不得超支。\n设计预算 120 元。'
  const output = compactContext({ name: '备忘', text, goal: '复核设计预算' })
  assert.equal(output.text, '设计预算 100 元。\n设计预算 120 元。\n设计不得超支。')
  assert.equal(output.duplicates, 1)
  assert.deepEqual(
    output.parts.map((p) => p.line),
    [3, 3, 4],
  )
  for (const p of output.parts) {
    assert.equal(text.slice(p.start, p.end), p.text)
    assert.equal(estimateContextSize(p.text), p.tokens)
    assert.ok(p.reason.includes('设计'))
  }
})

test('M53 · 单行相邻句不增加换行开销，英文按词命中，完全未命中时显示回退', () => {
  const text = '请确认金额。金额上限十元。金额不得更改。'
  const full = compactContext({ name: '费用', goal: '确认金额', text }, estimateContextSize(text))
  assert.equal(full.text, text)
  assert.equal(full.after, full.before)
  const input = {
    name: 'memo',
    goal: 'check refund',
    text: 'Refund after 3 days.\nRefunded already.\nPrices changed.',
  }
  assert.equal(compactContext(input).text, 'Refund after 3 days.')
  const fallback = compactContext({ ...input, goal: '物流' }, estimateContextSize('Refund after 3 days.'))
  assert.equal(fallback.matched, false)
  assert.equal(fallback.text, 'Refund after 3 days.')
  assert.equal(fallback.overBudget, 2)
})

test('M53 · 拒绝空白、越界预算、不可见控制字符和超过上限的输入', () => {
  for (const budget of [0, -1, NaN, Infinity, 12.5, 12001, '180'])
    assert.throws(() => compactContext(trialInput, budget), /预算/)
  for (const change of [
    { name: '  ' },
    { name: '隐\n名' },
    { text: '' },
    { goal: 'x'.repeat(301) },
    { text: 'x'.repeat(30001) },
    { text: 'x\n'.repeat(600) },
    { text: '正文\u202e伪造' },
    { goal: '\0' },
  ])
    assert.throws(() => compactContext({ ...trialInput, ...change }))
  const out = compactContext({ ...trialInput, text: 'x'.repeat(12000) + '\ny' }, 12000)
  assert.equal(out.text.length, 12000)
  assert.equal(out.overBudget, 1)
})

test('M53 · 内容、名称、任务链路、目标、预算、员工和公司逐项隔离，返回副本不可污染缓存', () => {
  const cache = createContextCache()
  const a = company(),
    b = structuredClone(a)
  b.id += '-another'
  const owner = a.staff[0].id
  const run = (other = {}, budget = defaultContextBudget, task = 'root') =>
    cache.run(a, owner, { ...trialInput, ...other }, budget, true, task)
  const first = run()
  assert.ok(!first.hit)
  first.result.parts[0].text = '伪造'
  first.result.text = '伪造'
  assert.equal(cache.valid(a, owner, first), false)
  assert.equal(run().hit, true)
  assert.deepEqual(run().result, compactContext(trialInput))
  for (const diff of [{ text: trialInput.text + '\n旁注' }, { name: '另一份' }, { goal: '退款' }])
    assert.equal(run(diff).hit, false)
  assert.ok(!run({}, 200).hit)
  assert.ok(!run({}, 180, 'new-root').hit)
  assert.ok(!cache.run(a, a.staff[1].id, trialInput, 180, true, 'root').hit)
  assert.ok(!cache.run(b, owner, trialInput, 180, true, 'root').hit)
  const fresh = run()
  assert.equal(cache.valid(a, owner, fresh), true)
  cache.clear(a.id)
  assert.equal(cache.valid(a, owner, fresh), false)
  assert.equal(run().hit, false)
  assert.equal(cache.run(b, owner, trialInput, 180, true, 'root').hit, true)
})

test('M53 · 失去权限或离职立即阻止复用，重新授权后重新计算', () => {
  const cache = createContextCache(),
    c = company(),
    s = c.staff[0]
  const run = () => cache.run(c, s.id, trialInput)
  const first = run()
  assert.equal(cache.valid(c, s.id, first), true)
  s.agent = defaults()
  s.agent.tools = ['build_brief']
  assert.equal(cache.valid(c, s.id, first), false)
  assert.throws(run, /原文核查/)
  s.agent.tools = ['cite_lines']
  assert.throws(run, /私聊摘录/)
  s.agent = defaults()
  assert.equal(run().hit, false)
  s.role = '新岗位'
  assert.equal(run().hit, false)
  s.agent.system = '修改说明'
  assert.equal(run().hit, false)
  c.staff.shift()
  assert.throws(run, /空闲员工/)
})

test('M53 · 到期、时钟回拨、容量淘汰和关闭缓存均可独立重新计算', () => {
  let time = 1000
  const cache = createContextCache(() => time),
    c = company(),
    id = c.staff[0].id
  const run = (reuse = true, name = trialInput.name) =>
    cache.run(c, id, { ...trialInput, name }, 180, reuse)
  const bypass = run(false)
  assert.equal(bypass.hit, false)
  assert.equal(cache.valid(c, id, bypass), true)
  const first = run()
  assert.equal(first.hit, false)
  time += contextCacheLifetime - 1
  assert.equal(run().hit, true)
  time++
  assert.equal(cache.valid(c, id, first), false)
  assert.equal(run().hit, false)
  time -= 100
  assert.equal(run().hit, false)
  for (let i = 0; i < 16; i++) run(true, '记录' + i)
  assert.equal(run().hit, false)
  assert.equal(run(false).hit, false)
})

// Bundle only this panel so its offline, storage-free path can be exercised
// independently of the desktop shell and its generated single-file build.
const panel = await build({
  stdin: {
    contents: [
      "import {createRoot} from 'react-dom/client'",
      "import Panel from './frontend/modules/knowledge/views/ContextPanel'",
      "import {makeCompany} from './shared/domain/office/model'",
      "import {trialInput} from './frontend/application/pipeline'",
      "import {trace} from './frontend/modules/quality/application/trace'",
      "const c=makeCompany('工作室',true),root=createRoot(document.querySelector('main'))",
      "trace(c.id,{run:'m54-example',module:54,step:'选取原文',status:'done',start:Date.now()})",
      'window.sent=[]',
      'window.render=(seed)=>root.render(<Panel c={c} seed={seed} share={(...args)=>window.sent.push(args)} canWrite={()=>!window.stale}/>)',
      "window.render({...trialInput,parentRun:'m54-example'})",
    ].join('\n'),
    resolveDir: process.cwd(),
    loader: 'tsx',
  },
  format: 'iife',
  bundle: true,
  jsx: 'automatic',
  write: false,
  define: { 'process.env.NODE_ENV': '"production"' },
})
const wait = () => new Promise((r) => setTimeout(r, 20))
async function desk(t, storage = true) {
  const errors = []
  const console = new VirtualConsole()
  console.on('jsdomError', (e) => errors.push(e.message))
  const dom = new JSDOM('<main></main>', {
    url: 'https://offline.invalid/',
    runScripts: 'outside-only',
    virtualConsole: console,
  })
  t.after(() => {
    dom.window.close()
    assert.deepEqual(errors, [])
  })
  const w = dom.window,
    d = w.document
  if (!storage)
    Object.defineProperty(w, 'localStorage', {
      get() {
        throw Error('storage unavailable')
      },
    })
  w.structuredClone = structuredClone
  w.TextEncoder = TextEncoder
  w.fetch = () => errors.push('网络请求')
  w.eval(panel.outputFiles[0].text)
  for (let i = 0; i < 100 && !d.querySelector('.m53'); i++) await wait()
  assert.ok(d.querySelector('.m53'))
  const button = (name) => {
    const b = [...d.querySelectorAll('button,input')].find(
      (b) => b.textContent.trim() === name || b.getAttribute('aria-label') === name,
    )
    assert.ok(b, name + ' not found')
    return b
  }
  const click = async (name) => {
    button(name).click()
    await wait()
  }
  return { w, d, button, click }
}

test('M53 · 离线面板接收 M54 材料、原文定位、撤销旧确认，只向所选模块转交批准的压缩正文', async (t) => {
  const { w, d, button, click } = await desk(t)
  await click('压缩上下文')
  assert.equal(d.querySelector('pre').textContent, expected)
  assert.equal(button('转交插件中心').disabled, true)
  await click('第 4 行')
  const area = d.activeElement
  assert.equal(area.value.slice(area.selectionStart, area.selectionEnd), expected.split('\n')[1])
  await click('核对压缩文本')
  await click('压缩上下文')
  assert.match(d.body.textContent, /缓存命中/)
  assert.equal(button('转交插件中心').disabled, true)
  await click('核对压缩文本')
  await click('转交插件中心')
  const [target, name, text, goal, ref, run] = w.sent[0]
  assert.deepEqual(
    [target, name, text, goal, ref],
    [55, trialInput.name, expected, trialInput.goal, undefined],
  )
  assert.equal(w.sent[0].length, 6)
  const stored = w.localStorage.getItem(w.localStorage.key(0))
  assert.ok(!stored.includes('青禾'))
  assert.equal(JSON.parse(stored).find((e) => e.run === run).parent, 'm54-example')
  assert.equal(button('转交自主派工').disabled, true)
  await click('核对压缩文本')
  await click('转交自主派工')
  assert.equal(w.sent[1][0], 71)
  await click('清除本公司缓存')
  assert.equal(d.querySelector('pre'), null)
  await click('压缩上下文')
  assert.doesNotMatch(d.body.textContent, /缓存命中/)
  await click('核对压缩文本')
  w.stale = true
  await click('转交插件中心')
  assert.equal(w.sent.length, 2)
  assert.equal(d.querySelector('pre'), null)
})

test('M53 · 手动输入和无缓存路径可用，修改预算立即撤销已确认结果', async (t) => {
  const { w, d, click } = await desk(t)
  w.render()
  await wait()
  await fillField(d.querySelector('.m53-goal'), trialInput.goal)
  await fillField(d.querySelector('textarea:not(.m53-goal)'), trialInput.text)
  d.querySelector('input[type=checkbox]').click()
  await wait()
  await click('压缩上下文')
  assert.match(d.body.textContent, /未缓存/)
  await click('核对压缩文本')
  const budget = d.querySelector('input[type=number]')
  Object.getOwnPropertyDescriptor(w.HTMLInputElement.prototype, 'value').set.call(budget, '8')
  budget.dispatchEvent(new w.Event('input', { bubbles: true }))
  await wait()
  assert.equal(d.querySelector('pre'), null)
  await click('压缩上下文')
  assert.match(d.body.textContent, /完整原句/)
  assert.equal(w.sent.length, 0)
})

test('M53 · 浏览器禁用本地存储时可压缩、复用和明确转交', async (t) => {
  const { w, d, click } = await desk(t, false)
  await click('压缩上下文')
  await click('压缩上下文')
  assert.match(d.body.textContent, /缓存命中/)
  await click('核对压缩文本')
  await click('转交自主派工')
  assert.equal(w.sent[0][2], expected)
})

test('M53 · 同一行紧随其后的例外和链接保留原样，各档预算均不截断', () => {
  const input = {
    name: '补充规则',
    goal: '核对保修和服务链接',
    text: '保修 24 个月。浸水除外。请关注新品发布。\r\n服务链接 https://example.invalid/ref?t=7&x=5。\n欢迎咨询。',
  }
  const out = compactContext(input)
  assert.equal(out.text, '保修 24 个月。浸水除外。\n服务链接 https://example.invalid/ref?t=7&x=5。')
  assert.equal(out.source, input.name)
  for (let b = 1; b <= out.before; b++) {
    if (b < estimateContextSize('保修 24 个月。浸水除外。')) {
      assert.throws(() => compactContext(input, b), /完整原句/)
      continue
    }
    const result = compactContext(input, b)
    assert.ok(result.after <= b)
    assert.equal(result.text.includes('保修'), result.text.includes('浸水除外'))
    assert.equal(result.after, estimateContextSize(result.text))
    assert.ok(result.parts.every((p) => input.text.slice(p.start, p.end) === p.text))
  }
})
