import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setTimeout as wait } from 'node:timers/promises'
import { build } from 'esbuild'
import { JSDOM, VirtualConsole } from 'jsdom'
import { load } from './load.mjs'

const { defaultWorkflow, runWorkflow, workflowTemplate, planWorkflow, workflowIssue, validateWorkflowSource } = await load('frontend/modules/projects/application/workflow.ts')
const { trialInput } = await load('frontend/application/pipeline.ts')
const expected = [1, 3, 5].map((i) => trialInput.text.split('\n')[i]).join('\n')
const node = (graph, id) => graph.nodes.find((n) => n.id === id)
const step = (result, id) => result.steps.find((s) => s.id === id)
const long = {
  name: '退货表',
  text: Array.from({ length: 18 }, (_, i) => '退货预约第 ' + ((i % 13) + 1) + ' 天').join('\n'),
}

test('M56 · 默认图按真实分支并行，汇合时保持原句、数字与例外', async () => {
  let parallel = false
  const r = await runWorkflow(trialInput, {
    onProgress(steps) {
      if (steps.filter((s) => s.status === 'running').length === 2) parallel = true
    },
  })
  assert.equal(r.status, 'done')
  assert.equal(r.text, expected)
  assert.ok(parallel)
  assert.equal(step(r, 'route').port, 'yes')
  assert.equal(step(r, 'keep').status, 'skipped')
  assert.equal(step(r, 'merge').received, 3)
  assert.equal((await runWorkflow({ ...trialInput, text: r.text })).text, expected)
  const policies =
    '保修范围见 https://example.invalid/faq?id=5。\n请于 48 小时内申请。\n人为损坏除外。'
  assert.equal(
    (await runWorkflow({ name: '自定义售后', text: policies + '\n广告宣传。' })).text,
    policies,
  )
  const other = await runWorkflow({ name: '采购', text: '采购日期 2026.12.18\r\n备忘记录' })
  assert.equal(step(other, 'route').port, 'no')
  assert.equal(step(other, 'merge').status, 'skipped')
  assert.equal(other.text, '采购日期 2026.12.18\n备忘记录')
})

test('M56 · 修改节点、规则、连线会改变执行，关键词作为字面量处理', async () => {
  const graph = defaultWorkflow()
  const src = { name: '套餐', text: '燕麦奶 28 元。\n日常菜单。\n节日除外。\n.*当天补货。' }
  node(graph, 'route').rule = '燕麦奶'
  node(graph, 'policy').rule = '燕麦奶|.*'
  assert.equal((await runWorkflow(src, { graph })).text, '燕麦奶 28 元。\n节日除外。\n.*当天补货。')
  const gate = graph.edges.find((e) => e.to === 'keep')
  gate.port = 'yes'
  graph.edges.find((e) => e.to === 'except').port = 'no'
  assert.equal((await runWorkflow(src, { graph })).text, src.text)
  node(graph, 'keep').kind = 'exclude'
  node(graph, 'keep').rule = '菜单|除外'
  assert.equal((await runWorkflow(src, { graph })).text, '燕麦奶 28 元。\n.*当天补货。')
  node(graph, 'keep').kind = 'check'
  node(graph, 'keep').rule = '.*?'
  const blocked = await runWorkflow(src, { graph })
  assert.equal(blocked.status, 'failed')
  assert.equal(step(blocked, 'keep').status, 'failed')
  assert.equal(blocked.text, '')
})
test('M56 · 校验图结构、上限和外部模板，剔除来源信息，拒绝环路和无连接节点', async () => {
  const graph = defaultWorkflow()
  assert.deepEqual(
    planWorkflow(graph).map((stage) => stage.length),
    [1, 1, 3, 1, 1],
  )
  assert.deepEqual(
    workflowTemplate({
      ...graph,
      source: 'private',
      nodes: graph.nodes.map((n) => ({ ...n, grant: true })),
    }),
    graph,
  )
  for (const corrupt of [
    (graph) => graph.nodes.push(graph.nodes[0]),
    (graph) => graph.edges.push(graph.edges[0]),
    (graph) => graph.edges.push({ from: 'merge', port: 'next', to: 'route' }),
    (graph) => graph.edges.pop(),
    (graph) => graph.edges.splice(3, 1),
    (graph) => (graph.nodes[2].kind = 'constructor'),
    (graph) => (graph.nodes[2].rule = ' | , '),
    (graph) => (node(graph, 'merge').limit = 31),
    (graph) => (node(graph, 'merge').limit = 0.5),
    (graph) => graph.edges.push({ from: 'source', port: 'yes', to: 'result' }),
    (graph) => (graph.nodes[0].x = Number.NaN),
    (graph) => (graph.nodes[0].kind = 'output'),
    (graph) => (graph.edges[0] = null),
  ]) {
    const g = defaultWorkflow()
    corrupt(g)
    assert.ok(workflowIssue(g))
    assert.throws(() => workflowTemplate(g))
    const result = await runWorkflow(trialInput, { graph: g })
    assert.equal(result.status, 'failed')
    assert.equal(result.text, '')
    assert.deepEqual(result.steps, [])
  }
  assert.ok(validateWorkflowSource({ name: '记录', text: '甲'.repeat(24001) }))
  assert.ok(validateWorkflowSource({ name: '记录', text: ' ' }))
})
test('M56 · 循环上限阻止部分交付，修复后仅重试未完成节点，禁止伪造和跨公司复用', async () => {
  const graph = defaultWorkflow()
  node(graph, 'merge').limit = 1
  const failed = await runWorkflow(long, { company: 'one', graph })
  assert.equal(failed.status, 'failed')
  assert.equal(failed.text, '')
  assert.match(failed.message, /减少输入或分段处理/)
  assert.doesNotMatch(failed.message, /轮/)
  assert.equal(step(failed, 'result').status, 'blocked')
  node(graph, 'merge').limit = 3
  failed.text = '篡改'
  failed.steps.length = 0
  const options = { graph, retry: failed, company: 'one' }
  const result = await runWorkflow(long, options)
  assert.equal(step(result, 'policy').reused, true)
  assert.equal(step(result, 'merge').rounds, 3)
  assert.equal(result.text, long.text.split('\n').slice(0, 13).join('\n'))
  for (const invalid of [
    { retry: { ...failed } },
    { company: 'two' },
    { graph: defaultWorkflow(), retry: result },
  ]) {
    assert.equal((await runWorkflow(long, { ...options, ...invalid })).status, 'failed')
  }
  assert.equal((await runWorkflow(trialInput, options)).status, 'failed')
  node(graph, 'policy').rule = '签收'
  assert.equal((await runWorkflow(long, options)).status, 'failed')
})
test('M56 · 运行中可停止，拒绝暴露中间结果，执行使用已授权的图和输入快照', async () => {
  const controller = new AbortController()
  const stop = await runWorkflow(long, {
    signal: controller.signal,
    onProgress(steps) {
      if (steps.some((s) => s.rounds >= 2)) controller.abort()
    },
  })
  assert.equal(stop.status, 'stopped')
  assert.equal(stop.text, '')
  assert.equal(step(stop, 'merge').rounds, 2)
  assert.ok(stop.steps.every((s) => s.status !== 'running'))
  assert.equal((await runWorkflow(long, { retry: stop })).status, 'done')
  const graph = defaultWorkflow(),
    source = { ...trialInput }
  const result = await runWorkflow(source, {
    graph,
    onProgress(steps) {
      node(graph, 'policy').rule = '陈列'
      source.text = '已被替换'
      steps.length = 0
    },
  })
  assert.equal(result.text, expected)
  assert.equal(result.steps.length, 7)
})

const panel = await build({
  stdin: {
    contents: `
    import {createRoot} from 'react-dom/client'
    import Panel from './frontend/modules/projects/views/WorkflowPanel'
    import {trace} from './frontend/modules/quality/application/trace'
    import {trialInput} from './frontend/application/pipeline'
    const root=createRoot(document.getElementById('root'))
    trace('acme',{run:'parent55',step:'条款提取',status:'done',module:55,start:1,end:2})
    window.render=(id='acme',seed={...trialInput,parentRun:'parent55'})=>root.render(
      <Panel c={{id}} seed={seed} canWrite={()=>!window.stale} share={(...args)=>window.transferred=args} />
    )
    window.render()
  `,
    resolveDir: process.cwd(),
    loader: 'tsx',
  },
  bundle: true,
  format: 'iife',
  jsx: 'automatic',
  write: false,
  define: { 'process.env.NODE_ENV': '"production"' },
})
async function until(predicate) {
  for (let i = 0; i < 200; i++) {
    if (predicate()) return
    await wait(15)
  }
  assert.fail('M56 界面超时：' + predicate.toString())
}
async function desk(t) {
  const log = new VirtualConsole(),
    errors = []
  log.on('jsdomError', (err) => errors.push(String(err)))
  const dom = new JSDOM('<div id="root"></div>', {
    url: 'https://offline.invalid',
    pretendToBeVisual: true,
    runScripts: 'outside-only',
    virtualConsole: log,
  })
  const w = dom.window,
    d = w.document
  t.after(() => {
    w.close()
    assert.deepEqual(errors, [])
  })
  w.fetch = () => errors.push('访问了网络')
  w.eval(panel.outputFiles[0].text)
  const find = (selector) => d.querySelector(selector)
  await until(() => find('.m56'))
  const control = (name) => {
    const b = [...d.querySelectorAll('button,input')].find(
      (b) => b.textContent.trim() === name || b.getAttribute('aria-label') === name,
    )
    assert.ok(b, '找不到 ' + name)
    return b
  }
  async function click(name) {
    const b = control(name)
    assert.equal(b.disabled, false, name + ' 不可用')
    b.click()
    await wait(30)
  }
  async function type(el, value) {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, value)
    el.dispatchEvent(new w.Event('input', { bubbles: true }))
    await wait(30)
  }
  return { w, d, control, click, find, type }
}
test('M56 · 离线面板接收上游资料，按公司隔离模板，转交结果、原文和执行链路', async (t) => {
  const { w, d, click, control, find, type } = await desk(t)
  assert.equal(control('运行工作流').disabled, true)
  await type(control('模板名称'), '售后流程')
  await click('保存模板')
  await click('授权本次工作流')
  await click('运行工作流')
  await until(() => find('.m56-result'))
  assert.equal(find('pre').textContent, expected)
  assert.equal(control('授权本次工作流').checked, false)
  await click('转交 Agent 评测')
  const [target, name, text, goal, ref, run, original] = w.transferred
  assert.deepEqual(
    [target, name, text, goal, ref, original],
    [57, trialInput.name, expected, trialInput.goal, undefined, trialInput.text],
  )
  const logs = JSON.parse(w.localStorage.getItem('consors:trace:v1:acme'))
  assert.equal(logs.filter((e) => e.run === run && e.parent === 'parent55').length, 7)
  assert.ok(!JSON.stringify(w.localStorage).includes('青禾'))
  await type(find('textarea'), '其他原文')
  assert.equal(find('pre'), null)
  await click('载入 · 售后流程')
  assert.equal(find('textarea').value, '其他原文')
  w.render('another', null)
  await until(() => !find('.m56-template'))
  assert.equal(find('textarea').value, '')
  assert.ok(!d.body.textContent.includes('售后流程'))
  w.render()
  await until(() => find('.m56-template'))
  await click('删除模板 售后流程')
  await click('确认删除')
  assert.equal(find('.m56-template'), null)
})
test('M56 · 节点和线可拖动，支持点击端口、添加和删除节点、运行前校验', async (t) => {
  const { w, d, click, control, find } = await desk(t)
  const node = find('[data-flow-id="source"]')
  const drag = (target, x1, y1, x2, y2) => {
    for (const [type, x, y] of [
      ['pointerdown', x1, y1],
      ['pointermove', x2, y2],
      ['pointerup', x2, y2],
    ]) {
      target.dispatchEvent(new w.MouseEvent(type, { bubbles: true, clientX: x, clientY: y }))
    }
  }
  drag(node.querySelector('button'), 40, 105, 60, 121)
  await until(() => node.style.left === '40px')
  assert.equal(node.style.top, '114px')
  drag(find('.m56-hit'), 170, 132, 745, 164)
  await until(() => d.body.textContent.includes('缺少输入连线'))
  assert.equal(control('授权本次工作流').disabled, true)
  await click('还原默认图')
  await click('编辑连线 读取资料 · 输出 → 含售后条款？')
  await click('删除连线')
  await click('读取资料 · 输出端口')
  await click('含售后条款？')
  assert.equal(control('授权本次工作流').disabled, false)
  await click('添加节点')
  assert.equal(d.querySelectorAll('.m56-node').length, 8)
  await click('删除节点')
  assert.equal(d.querySelectorAll('.m56-node').length, 7)
})
test('M56 · 面板支持停止、重新授权、修改失败节点后重试；过期时不能转交', async (t) => {
  const { w, d, click, control, find, type } = await desk(t)
  await type(find('textarea'), long.text)
  await click('选择节点 合并去重')
  assert.equal(find('.m56-inspector input[type=number]'), null)
  await click('编辑连线 合并去重 · 输出 → 按原序输出')
  const select = find('[aria-label="新节点类型"]')
  select.value = 'check'
  select.dispatchEvent(new w.Event('change', { bubbles: true }))
  await wait(30)
  await click('插入节点')
  await click('授权本次工作流')
  await click('运行工作流')
  await click('停止执行')
  await until(() => d.body.textContent.includes('已停止'))
  assert.equal(find('pre'), null)
  await click('授权本次工作流')
  await click('重试未完成节点')
  await until(() => d.body.textContent.includes('未找到必需关键词'))
  await type(find('.m56-inspector .ws-field:nth-child(2) input'), '退货')
  assert.equal(control('重试未完成节点').disabled, true)
  await click('授权本次工作流')
  await click('重试未完成节点')
  await until(() => find('pre'))
  assert.match(d.body.textContent, /复用上次结果/)
  assert.equal(find('pre').textContent.split('\n').length, 13)
  w.stale = true
  await click('转交 Agent 评测')
  assert.equal(w.transferred, undefined)
  assert.equal(find('pre'), null)
})

test('M56 · 插入节点即可改变输出，模板存储损坏时不覆盖已有数据', async (t) => {
  const { w, d, click, find, type } = await desk(t)
  const key = 'consors:m56:templates:v1:acme'
  w.localStorage.setItem(key, '[{')
  await type(find('[aria-label="模板名称"]'), '新流程')
  await click('保存模板')
  assert.match(d.body.textContent, /未保存更改/)
  assert.equal(w.localStorage.getItem(key), '[{')
  await click('选择节点 合并去重')
  await click('编辑连线 合并去重 · 输出 → 按原序输出')
  const select = find('[aria-label="新节点类型"]')
  select.value = 'exclude'
  select.dispatchEvent(new w.Event('change', { bubbles: true }))
  await wait(30)
  await click('插入节点')
  await type(find('.m56-inspector .ws-field:nth-child(2) input'), '刻字')
  await click('授权本次工作流')
  await click('运行工作流')
  await until(() => find('pre'))
  assert.equal(find('pre').textContent, expected.split('\n').slice(0, 2).join('\n'))
})
