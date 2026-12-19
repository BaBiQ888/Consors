import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync } from 'node:fs'
import { build } from 'esbuild'
import { JSDOM } from 'jsdom'
import { load } from './load.mjs'

const [model, tools, duty, dispatch, execution, collaboration, work] = await Promise.all([
  load('shared/domain/office/model.ts'),
  load('shared/domain/tools/skills.ts'),
  load('shared/application/duty.ts'),
  load('shared/application/dispatch.ts'),
  load('shared/application/execution.ts'),
  load('shared/domain/collaboration/teamwork.ts'),
  load('shared/domain/platform/work.ts'),
])

test('共享层 · 在真实编译依赖图中不允许循环或业务规则反向加载公司入口', async () => {
  const files = readdirSync('shared', { recursive: true })
    .filter((x) => x.endsWith('.ts'))
    .map((x) => 'shared/' + x)
  assert.ok(files.includes('shared/domain/office/model.ts'))
  const { metafile } = await build({
    entryPoints: files,
    outdir: 'unused',
    bundle: true,
    write: false,
    metafile: true,
    format: 'esm',
    platform: 'browser',
  })
  const seen = new Set()
  function walk(path, chain) {
    assert.ok(!chain.includes(path), [...chain, path].join(' → '))
    if (seen.has(path)) return
    seen.add(path)
    for (const { path: target } of metafile.inputs[path].imports) {
      if (!target.startsWith('shared/')) continue
      assert.notEqual(target, 'shared/domain/office/model.ts', path + ' 应直接使用业务规则')
      walk(target, [...chain, path])
    }
  }
  for (const path of files) walk(path, [])
})

test('共享层 · 浏览器文档须显式提供，工具撤权和恢复副本均不能继续读取', (t) => {
  const c = model.makeCompany('测试公司', true)
  const owner = c.staff[2].id
  const tool = tools.localCatalog.find((item) => item.id === 'html')
  tools.install(c, tool)
  tools.setGrant(c, tool.id, owner, true)
  const { window } = new JSDOM('')
  t.after(() => window.close())
  const html = '<script>window.flag=true</script><p>周四交稿</p><nav>导航</nav>'
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'document')
  Object.defineProperty(globalThis, 'document', { value: window.document, configurable: true })
  try {
    assert.throws(() => tools.plainPage(html), /文档环境/)
    assert.throws(() => tools.runLocalTool(c, owner, tool.id, html), /文档环境/)
    assert.equal(tools.runLocalTool(c, owner, tool.id, html, window.document), '周四交稿')
    const copy = model.restore(model.backup(c), [c])
    assert.throws(() => tools.runLocalTool(copy, owner, tool.id, html, window.document), /授权/)
    tools.setGrant(c, tool.id, owner, false)
    assert.throws(() => tools.runLocalTool(c, owner, tool.id, html, window.document), /授权/)
  } finally {
    if (previous) Object.defineProperty(globalThis, 'document', previous)
    else delete globalThis.document
  }
})

function pending() {
  const c = model.makeCompany('测试公司', true)
  const owner = c.staff[2].id
  const target = model.addTask(c, owner, '一次交付', 100)
  const ref = { id: 'run1', kind: 'private', target }
  c.tasks[0].work = {
    attempt: ref.id,
    engine: 'extract',
    name: '本机',
    sourceName: '资料.md',
    sourceSize: 1,
    prompt: '摘录',
    step: '授权检查',
    trace: [],
  }
  duty.getDuty(c).pending = [{ ...ref, sent: 100 }]
  const result = { output: { body: '本次授权内容', usage: { input: 0, output: 0 } } }
  const receipt = { ...ref, owner, status: 'done', updated: 105, result }
  const sync = (patch = {}) =>
    duty.reconcile(
      c,
      { jobs: [{ ...receipt, ...patch }], limits: {}, totals: {}, prices: null },
      [],
    )
  return { c, ref, receipt, result, sync }
}

test('共享层 · 拒绝错类、错人、无目标的回执，仍可接收当前有效交付', () => {
  const { c, ref, result, sync } = pending()
  const t = c.tasks[0]
  const wrong = { ...ref, kind: 'audit' }
  assert.equal(duty.activeRef(c, ref), true)
  assert.equal(duty.activeRef(c, wrong), false)
  dispatch.settle(c, wrong, 105, result)
  dispatch.settle(c, { ...ref, scope: { company: 'other', owner: t.owner } }, 105, result)
  dispatch.settle(c, { ...ref, scope: { company: c.id, owner: 'other' } }, 105, result)
  for (const patch of [
    { owner: c.staff[0].id },
    { target: '' },
    { id: 'stale' },
    { kind: 'audit' },
  ]) {
    sync(patch)
    assert.equal(t.state, 'doing')
    assert.equal(t.work.body, undefined)
    assert.equal(t.work.trace.length, 0)
    assert.equal(c.duty.pending.length, 1)
  }
  sync()
  sync()
  assert.equal(t.state, 'review')
  assert.equal(t.work.body, result.output.body)
  assert.deepEqual(c.duty.ack, [ref.id])
  assert.equal(c.duty.pending.length, 0)
})

test('共享层 · 失败、取消、结果不明均不能采纳随附的结果，先到的取消通知能结束等待', () => {
  for (const status of ['failed', 'cancelled', 'uncertain']) {
    const { c, sync } = pending()
    sync({ status })
    assert.notEqual(c.tasks[0].state, 'review')
    assert.equal(c.tasks[0].work.body, undefined)
    assert.deepEqual(c.tasks[0].work.trace, [])
    assert.deepEqual(c.duty.pending, [])
  }
  const { c, sync } = pending()
  sync({
    status: 'cancelled',
    target: undefined,
    owner: undefined,
    kind: undefined,
    result: undefined,
  })
  assert.equal(c.duty.pending.length, 0)
  assert.equal(c.tasks[0].state, 'failed')
})

test('共享层 · 重开只接续匹配当前操作类型、目标与尝试号的待办', () => {
  for (const change of [{ kind: 'agent' }, { target: 'elsewhere' }, { id: 'old' }]) {
    const { c } = pending()
    Object.assign(c.duty.pending[0], change)
    model.interrupt(c)
    assert.equal(c.tasks[0].state, 'stopped')
  }
  const { c } = pending()
  model.interrupt(c)
  assert.equal(c.tasks[0].state, 'doing')
  const copy = model.restore(model.backup(c), [c])
  assert.equal(copy.tasks[0].state, 'stopped')
  assert.equal(copy.duty, undefined)
})

test('共享层 · 正文交接在模型调用和检查点恢复前核对公司、任务及设计接收人', async () => {
  const job = {
    kind: 'article',
    target: 'project',
    id: 'attempt',
    name: '受控',
    role: '内容编辑',
    prompt: '写稿',
    engine: 'model',
    scope: { company: 'firm', owner: 'editor', task: 'draft', source: 'project' },
    designer: { company: 'firm', owner: 'artist', task: 'layout', source: 'draft' },
    source: { id: 'project', name: '资料.md', text: '测试资料' },
    title: '试稿',
    decision: { route: 'feature', reason: '说明', evidence: '' },
  }
  const written = { body: '# 试稿\n\n内容', at: 1, usage: { input: 2, output: 3 } }
  let calls = 0
  const generate = async () => {
    calls++
    return written
  }
  const signal = new AbortController().signal
  for (const change of [{ company: 'other' }, { owner: 'editor' }, { task: 'draft' }]) {
    for (const checkpoint of [undefined, written]) {
      await assert.rejects(
        execution.execute({ ...job, designer: { ...job.designer, ...change } }, signal, {
          written: checkpoint,
          generate,
        }),
        /交接/,
      )
    }
  }
  assert.equal(calls, 0)
  await assert.rejects(
    execution.execute({ ...job, designer: { ...job.designer, source: 'old' } }, signal, {
      written,
      generate,
    }),
    /交接/,
  )
  const delivered = await execution.execute(job, signal, { written, generate })
  assert.equal(delivered.output.body, '试稿')
  assert.equal(calls, 0)
})

test('共享层 · 协作成果不能替换主管、夹带未核对的任务或覆盖其他公司的记录', async () => {
  const c = model.makeCompany('协作室', true)
  const [, lead, editor, designer] = c.staff
  const order = {
    lead: lead.id,
    pool: [editor.id, designer.id],
    goal: collaboration.exampleGoal,
    authorized: true,
    source: { id: 'input', name: '记录.md', text: work.sampleText },
    engine: 'extract',
    allowSkills: false,
  }
  const result = await collaboration.collaborate(c, order, new AbortController().signal)
  assert.equal(result.run.status, 'review')
  for (const change of [
    (x) => (x.task.owner = editor.id),
    (x) => (x.task.id = 'other'),
    (x) => (x.task.state = 'doing'),
    (x) => (x.run.status = 'stopped'),
    (x) => (x.task.work.sourceName = 'other.md'),
    (x) => x.task.work.parts.pop(),
    (x) => (x.company = 'other'),
  ]) {
    const copy = structuredClone(result)
    change(copy)
    assert.throws(() => collaboration.saveRun(c, copy))
    assert.equal(c.tasks.length, 0)
    assert.equal(c.m13, undefined)
  }
  collaboration.saveRun(c, result)
  assert.equal(c.tasks.length, 1)
  assert.equal(model.restore(model.backup(c), []).tasks[0].work.body, result.task.work.body)
})

test('共享层 · 协作中临时新增工具授权不扩大已接单权限，撤销原文读取后不再调用模型', async () => {
  const scenario = async (mode) => {
    const c = model.makeCompany('团队协作室', true)
    const [, lead, worker] = c.staff
    const plan = { steps: [{ candidate: 1, task: '核对初稿', lines: [1], after: 0 }] }
    const order = {
      lead: lead.id,
      pool: [worker.id],
      goal: '核对行动',
      authorized: true,
      allowSkills: true,
      engine: 'model',
      source: { name: '记录.md', id: 'src', text: '周五交付。' },
    }
    const mask = tools.localCatalog.find((t) => t.id === 'mask')
    tools.install(c, mask)
    let calls = 0
    const result = await collaboration.collaborate(
      c,
      order,
      new AbortController().signal,
      async () => {
        calls++
        if (calls === 1) {
          if (mode === 'grant') tools.setGrant(c, mask.id, worker.id, true)
          return JSON.stringify(plan)
        }
        if (calls === 2) {
          if (mode === 'grant') return JSON.stringify({ skill: 'mask' })
          worker.agent = { model: '', system: '', tools: ['build_brief', 'draft_markdown'] }
          return JSON.stringify({ read: [1] })
        }
        throw Error('未授权重复发送')
      },
    )
    return { calls, result }
  }
  for (const mode of ['grant', 'revoke']) {
    const { result, calls } = await scenario(mode)
    assert.equal(calls, 2, mode)
    assert.equal(result.run.status, 'failed')
    assert.match(result.run.message, /授权|权限/)
    assert.equal(result.task, undefined)
  }
})
