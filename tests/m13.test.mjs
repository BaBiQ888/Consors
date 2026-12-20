import { pendingWork } from './office-work.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { load } from './load.mjs'
const [m, w, a, { collaborate, validM13, saveRun, exampleGoal, maxCalls }, marketplace] =
  await Promise.all(['shared/domain/office/model.ts', 'shared/domain/platform/work.ts', 'shared/domain/employees/agent.ts', 'shared/domain/collaboration/teamwork.ts', 'shared/domain/tools/skills.ts'].map((s) => load(s)))

function setup() {
  const c = m.makeCompany('协作室', true)
  const [sec, lead, editor, designer] = c.staff
  const order = {
    lead: lead.id,
    pool: [editor.id, designer.id],
    goal: exampleGoal,
    authorized: true,
    source: { id: 'input', name: '会议记录.md', text: w.sampleText },
    engine: 'model',
    allowSkills: false,
  }
  const control = new AbortController()
  const calls = []
  async function run(answers = [], extra = {}) {
    return collaborate(
      c,
      { ...order, ...extra },
      control.signal,
      async (id, prompt, source, signal, kind, target) => {
        calls.push({ id, prompt, source, kind, target })
        const next = answers.shift()
        if (typeof next === 'function') return next()
        if (typeof next === 'string') return next
        if (!next) throw Error('意外的模型请求')
        return JSON.stringify(next)
      },
    )
  }
  return { c, sec, lead, editor, designer, order, control, calls, run }
}
const first = { candidate: 1, task: '明确初稿分工', lines: [4], after: 0 }
const next = { candidate: 2, task: '依照首稿确认封面', lines: [5], after: 1 }
const draft = { body: '初稿周四完成', lines: [4] }
const cover = { body: '周四下午完成封面', lines: [5] }
const review = { revise: 0, comment: '已核对', summary: '按计划交付，等待 CEO 确认。' }

test('M13 本地 Pi 分工、按实际参与人交付、保存后回看与验收，不访问模型', async () => {
  const { c, run, calls, order } = setup()
  const result = await run([], { engine: 'extract' })
  assert.equal(calls.length, 0)
  assert.equal(result.run.status, 'review', result.run.message)
  assert.equal(result.task.work.plan.parts.length, 4)
  assert.match(result.task.work.body, /第 4 行/)
  saveRun(c, result)
  assert.throws(() => saveRun(c, result), /变更/)
  m.transition(c, c.tasks[0], 'accept', Date.now())
  const copy = m.restore(m.backup(c), [])
  assert.ok(validM13(copy.m13, copy))
  assert.equal(copy.tasks[0].state, 'done')
  assert.ok(!JSON.stringify(copy).includes(order.source.text))
  const bad = structuredClone(copy.m13)
  bad.runs[0].status = 'running'
  assert.equal(validM13(bad, copy), false)
  assert.equal(validM13({ runs: [null] }, copy), false)
})

test('M13 主管规划、独立员工调取原文、交接、修订更新依赖并重新复核', async () => {
  const { c, calls, run, lead, editor, designer } = setup()
  const res = await run([
    '```json\n' +
      JSON.stringify({ steps: [first, next] }) +
      '\n```\n\n## 参考资料\n\n- 原文（8 字符）',
    { read: [4] },
    draft,
    cover,
    { ...review, revise: 1, comment: '写明提交人' },
    { ...draft, body: '阿言提交初稿' },
    cover,
    review,
  ])
  assert.equal(res.run.status, 'review', res.run.message)
  assert.equal(res.run.calls, 8)
  assert.deepEqual(
    calls.map((x) => x.id),
    [lead.id, editor.id, editor.id, designer.id, lead.id, editor.id, designer.id, lead.id],
  )
  assert.ok(calls.every((x) => x.kind === 'private' && x.target === res.run.id))
  assert.doesNotMatch(calls[1].source, /两版封面|书面同意/)
  assert.match(calls[3].source, /初稿周四完成/)
  assert.match(calls[6].source, /阿言提交初稿/)
  assert.match(res.task.work.body, /阿言提交初稿/)
  assert.doesNotMatch(res.task.work.body, /初稿周四完成/)
  assert.equal(res.task.work.body.includes('〔第 5 行〕阿禾负责'), true)
  assert.throws(() => saveRun(m.makeCompany('另一公司', true), res), /已变更/)
  saveRun(c, res)
  assert.ok(validM13(c.m13, c))
  assert.equal(m.restore(m.backup(c), []).tasks[0].state, 'review')
})

test('M13 退回一项仅重写其依赖链，复用同一员工的独立交付', async () => {
  const { calls, run } = setup()
  const separate = { ...first, task: '独立核查引语', lines: [6] }
  const risk = { body: '引语等待书面同意', lines: [6] }
  const result = await run([
    { steps: [first, separate, next] },
    draft,
    risk,
    cover,
    { ...review, revise: 1 },
    { ...draft, body: '本次修订后的初稿' },
    { ...cover, body: '本次修订后的封面' },
    review,
  ])
  assert.equal(result.run.status, 'review', result.run.message)
  assert.equal(calls.length, 8)
  assert.equal(calls.filter((x) => x.source.startsWith('任务\n独立核查引语')).length, 1)
  assert.match(calls[6].source, /上游交付\n本次修订后的初稿/)
  assert.match(result.task.work.body, /引语等待书面同意/)
  assert.match(result.task.work.body, /本次修订后的封面/)
})

test('M13 拒绝过期权限、名单越界、未知字段、空行、提前引用和循环依赖', async () => {
  const { run, calls, c, sec, lead, editor } = setup()
  await assert.rejects(run([], { authorized: false }), /授权/)
  await assert.rejects(run([], { pool: [lead.id] }), /权限/)
  m.addTask(c, sec.id, '外部工作', Date.now())
  pendingWork(c.tasks[0])
  await assert.rejects(run([], { pool: [sec.id] }), /权限/)
  editor.agent = { ...a.defaults(), model: null }
  await assert.rejects(run(), /本地/)
  delete editor.agent
  assert.equal(calls.length, 0)
  for (const item of [
    { candidate: 3 },
    { candidate: '1' },
    { lines: [99] },
    { after: 1 },
    { after: -1 },
    { extra: true },
  ]) {
    const result = await run([{ steps: [{ ...first, ...item }] }])
    assert.equal(result.run.status, 'failed')
    assert.equal(result.run.calls, 1)
    assert.equal(result.task, undefined)
  }
})

test('M13 个人技能只在安装、员工授权和本轮允许后调用，不得访问其他员工技能', async () => {
  const { c, editor, designer, run, calls } = setup()
  const answers = () => [{ steps: [first] }, { skill: 'actions' }, draft, review]
  marketplace.install(
    c,
    marketplace.localCatalog.find((x) => x.id === 'actions'),
  )
  marketplace.setGrant(c, 'actions', designer.id, true)
  assert.match((await run(answers(), { allowSkills: true })).run.message, /未授权/)
  marketplace.setGrant(c, 'actions', editor.id, true)
  assert.match((await run(answers())).run.message, /未授权/)
  const result = await run(answers(), { allowSkills: true })
  assert.equal(result.run.status, 'review', result.run.message)
  assert.match(calls.at(-2).source, /工具返回/)
  assert.ok(result.run.steps.some((s) => s.action === '调用工具'))
})

test('M13 请求补资料、预算失败、停止和无效引用都不会交付或启动下一步', async () => {
  for (const [response, status] of [
    [{ read: [5] }, 'failed'],
    [{ body: '越权', lines: [5] }, 'failed'],
    [{ need: '请补负责人' }, 'blocked'],
    ['{}', 'failed'],
    ['不合法', 'failed'],
    [
      () => {
        throw Error('等待额度')
      },
      'failed',
    ],
  ]) {
    const { run, calls, c } = setup()
    const result = await run([{ steps: [first, next] }, response])
    assert.equal(result.run.status, status)
    assert.equal(calls.length, 2)
    saveRun(c, result)
    assert.equal(c.tasks.length, 0)
  }
  const { run, control, calls } = setup()
  const cancelled = await run([
    { steps: [first] },
    () => {
      control.abort()
      return JSON.stringify(draft)
    },
  ])
  assert.equal(cancelled.run.status, 'stopped')
  assert.equal(cancelled.task, undefined)
  assert.equal(calls.length, 2)
})

test('M13 四项连锁修订仅一次，最多十五次请求，复核不过交由 CEO 处理', async () => {
  const { run, calls } = setup()
  const steps = [0, 1, 2, 3].map((after) => ({ ...first, after }))
  const revision = { ...review, revise: 1 }
  const result = await run([
    { steps },
    ...steps.flatMap(() => [{ read: [4] }, draft]),
    revision,
    ...steps.map(() => draft),
    revision,
  ])
  assert.equal(result.run.status, 'blocked', result.run.message)
  assert.equal(calls.length, maxCalls)
  assert.equal(result.task, undefined)
})

test('M13 React 面板经本机 SQLite 值班服务调用不同员工的配置，统一计费后验收', async (t) => {
  const [{ JSDOM }, { build }, { openDuty }, { createHandler, gatewayPage, config }] =
    await Promise.all([
      import('jsdom'),
      import('esbuild'),
      import('../backend/dist/modules/workforce/application/duty.js'),
      import('../backend/dist/http/gateway.js'),
    ])
  const { c, editor } = setup()
  editor.agent = { ...a.defaults(), model: 'editor-2', system: '写清负责人' }
  const client = '9'.repeat(48)
  const settings = config({ CONSORS_MODEL: 'lead-1', CONSORS_MODELS: 'editor-2' })
  const upstream = []
  const responses = [{ steps: [{ ...first, candidate: 2 }] }, draft, review]
  const duty = openDuty({
    path: ':memory:',
    settings,
    transport: async (_, init) => {
      upstream.push(JSON.parse(init.body))
      return Response.json({
        choices: [{ message: { content: JSON.stringify(responses.shift()) } }],
        usage: { prompt_tokens: 10, completion_tokens: 5 },
      })
    },
  })
  t.after(() => duty.close())
  const company = c.id
  duty.request({ action: 'limit', company, client, target: '', calls: 3, usd: null })
  const handle = createHandler(settings, '', fetch, duty)
  const dom = new JSDOM(
    gatewayPage('<html><head></head><body><div id="root"></div></body></html>', settings, true),
    {
      url: settings.origin,
      runScripts: 'outside-only',
      pretendToBeVisual: true,
    },
  )
  t.after(() => dom.window.close())
  const win = dom.window
  win.TextEncoder = TextEncoder
  win.TextDecoder = TextDecoder
  win.AbortController = AbortController
  win.AbortSignal = AbortSignal
  win.structuredClone = structuredClone
  win.localStorage.setItem('consors:duty:v1', client)
  win.fetch = (url, opts) =>
    handle(
      new Request(settings.origin + url, {
        ...opts,
        headers: { ...opts.headers, host: new URL(settings.origin).host, origin: settings.origin },
      }),
    )
  win.company = c
  const script = await build({
    write: false,
    bundle: true,
    format: 'iife',
    define: { 'process.env.NODE_ENV': '"production"' },
    jsx: 'automatic',
    stdin: {
      loader: 'tsx',
      resolveDir: process.cwd(),
      contents: `
      import { createRoot } from 'react-dom/client'
      import { modelFor } from './frontend/modules/platform/application/workspace'
      import Panel from './frontend/modules/collaboration/views/TeamworkPanel'
      const root = createRoot(document.getElementById('root'))
      const model = modelFor(window.company.id,()=>window.company,()=>{},new AbortController().signal)
      function mutate(f) {
        const next = structuredClone(window.company)
        f(next)
        window.company = next
        render()
        return true
      }
      function render(){
        root.render(<Panel c={window.company} model={model} notify={()=>{}} mutate={mutate}/>)
      }
      render()
    `,
    },
  })
  win.eval(script.outputFiles[0].text)
  const d = win.document
  const wait = async (predicate) => {
    for (let i = 0; i < 250; i++) {
      if (predicate()) return
      await new Promise((r) => setTimeout(r, 25))
    }
    assert.fail(d.body.textContent)
  }
  const button = (name) =>
    Array.from(d.querySelectorAll('button')).find((b) => b.textContent === name)
  await wait(() => d.querySelector('[aria-label="协作目标"]'))
  assert.equal(button('载入本地示例'), undefined)
  for (const [label, text] of [['协作目标', exampleGoal], ['协作原文', w.sampleText]]) {
    const field = d.querySelector('[aria-label="' + label + '"]')
    Object.getOwnPropertyDescriptor(win.HTMLTextAreaElement.prototype, 'value').set.call(field, text)
    field.dispatchEvent(new win.Event('input', { bubbles: true }))
    await wait(() => field.value === text)
  }
  const candidates = [...d.querySelectorAll('.m13-team label')]
  assert.equal(candidates[1].querySelector('b').textContent, editor.name)
  for (const [index, label] of candidates.entries()) {
    const box = label.querySelector('input')
    if (box.checked !== (index < 2)) box.click()
  }
  await wait(() => d.querySelectorAll('.m13-team input:checked').length === 2)
  d.querySelectorAll('input[type=radio]')[1].click()
  await wait(() => d.body.textContent.includes('editor-2'))
  assert.ok(button('开始协作').disabled)
  d.querySelector('.m13-check input[type=checkbox]').click()
  await wait(() => !button('开始协作').disabled)
  button('开始协作').click()
  await wait(() => button('验收通过'))
  button('验收通过').click()
  await wait(() => win.company.tasks[0]?.state === 'done')
  assert.deepEqual(
    upstream.map((x) => x.model),
    ['lead-1', 'editor-2', 'lead-1'],
  )
  assert.match(upstream[1].messages[0].content, /写清负责人/)
  const receipt = duty.request({ action: 'sync', client, company })
  assert.equal(receipt.totals.used, 3)
  assert.equal(receipt.jobs.length, 3)
  assert.ok(receipt.jobs.every((j) => j.target === win.company.tasks[0].id))
  assert.ok(validM13(win.company.m13, win.company))
})
