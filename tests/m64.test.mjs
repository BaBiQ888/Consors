import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setTimeout as wait } from 'node:timers/promises'
import { Worker } from 'node:worker_threads'
import { JSDOM, VirtualConsole } from 'jsdom'
import { build } from 'esbuild'
import { load } from './load.mjs'

const [
  { makeCompany, interrupt },
  { activeProject, editProject, latest, validPortfolio, runningSteps, savePlan },
  { defaults },
  { exampleSchedulePlan },
  { previewExecution, runExecution },
  { approveStep, returnStep },
] = await Promise.all(
  ['shared/domain/office/model.ts', 'shared/domain/projects/deliveryProject.ts', 'shared/domain/employees/agent.ts', 'frontend/modules/projects/application/scheduling.ts', 'frontend/modules/projects/application/execution.ts', 'frontend/modules/projects/application/approval.ts'].map((n) => load(n)),
)
const yes = { approved: true }
const office = (adjust = () => {}) => {
  const c = makeCompany('独立工作室', true)
  const plan = exampleSchedulePlan(c)
  adjust(plan)
  savePlan(c, plan)
  return c
}
function grant(c, calls = 10) {
  c.duty = {
    pending: [],
    ack: [],
    ledger: {
      jobs: [],
      limits: { '': { calls, usd: null } },
      totals: { used: 0, held: 0, amount: 0, unknown: 0 },
    },
  }
}
function defer() {
  let resolve
  const promise = new Promise((done) => {
    resolve = done
  })
  return { promise, resolve }
}
async function until(fn, name = 'waiting for state') {
  for (let i = 0; i < 400; i++) {
    if (fn()) return
    await wait(12)
  }
  assert.fail(name)
}
const step = (c, id) => activeProject(c).states[id]
const view = (c) => activeProject(c)
const enabled = { approved: true, engine: 'model' }

test('M64 · explicit authorization, availability, capability and stale writes gate the first request', async () => {
  const c = office()
  const before = structuredClone(c.portfolio)
  const start = (options) => runExecution(c, options)
  await assert.rejects(start({ approved: 1 }), /授权/)
  await assert.rejects(start({ ...yes, concurrency: 4 }), /并发/)
  await assert.rejects(start({ ...yes, canWrite: () => false }), /存档/)
  await assert.rejects(start({ ...yes, mutate: () => false }), /存档/)
  const employee = c.staff[0]
  employee.agent = { ...defaults(), tools: ['draft_markdown'] }
  assert.ok(previewExecution(c, view(c), 'local', 3).error)
  await assert.rejects(start(yes), /权限/)
  employee.agent = defaults()
  grant(c)
  c.duty.ledger.jobs.push({ owner: employee.id, target: 'other', status: 'calling' })
  await assert.rejects(start(yes), /权限/)
  c.duty.ledger.jobs = []
  employee.agent.model = null
  await assert.rejects(start({ ...enabled, model: assert.fail }), /权限/)
  assert.deepEqual(c.portfolio, before)
})

test('M64 · the three root assignments precede compilation with original blank line numbers', async () => {
  const c = office((p) => {
    p.source = '\r\n' + p.source.replaceAll('\n', '\r')
  })
  const progress = []
  const run = await runExecution(c, { ...yes, progress: (ids) => progress.push(ids) })
  assert.equal(run.status, 'done')
  assert.equal(run.peak, 3)
  assert.equal(run.calls, 0)
  assert.equal(run.completed, 4)
  assert.deepEqual(progress[2], ['facts', 'actions', 'risks'])
  assert.deepEqual(progress.at(-2), ['summary'])
  const v = latest(view(c), 'summary')
  assert.deepEqual(v.inputs, { facts: 1, actions: 1, risks: 1 })
  assert.match(v.body, /36 个预约名额。〔第 2 行〕/)
  for (const n of [2, 3, 4, 5]) assert.ok(v.body.includes('〔第 ' + n + ' 行〕'))
  assert.equal(runningSteps(view(c)).size, 0)
  assert.ok(validPortfolio(c.portfolio))
  await assert.rejects(runExecution(c, yes), /没有可启动/)
})

test('M64 · 本机摘录将日期后的核对任务交给行动稿，汇总保留三项依据', async () => {
  const c = office(p => {
    p.source = '读书会周六在山野书店举行。林夏周五核对座位。暴雨可能导致交通延误。'
  })
  const result = await runExecution(c, yes)
  assert.deepEqual([result.status, result.completed, result.failed, result.calls], ['done', 4, 0, 0])
  const summary = latest(view(c), 'summary')
  for (const [kind, quote] of Object.entries({
    facts: '读书会周六在山野书店举行。',
    actions: '林夏周五核对座位。',
    risks: '暴雨可能导致交通延误。',
  })) {
    const body = latest(view(c), kind).body
    assert.equal(body, quote + '〔第 1 行〕')
    assert.ok(summary.body.includes(body))
  }
  assert.ok(validPortfolio(c.portfolio))
})

test('M64 · the first available worker starts a ready successor while an unrelated branch is still active', async () => {
  const c = office((p) => {
    p.steps[2].owner = p.steps[0].owner
    p.steps[2].deps = ['facts']
  })
  grant(c)
  const replies = Array.from({ length: 4 }, defer)
  const sent = []
  const model = (...args) => {
    sent.push(args)
    return replies[sent.length - 1].promise
  }
  const running = runExecution(c, { ...enabled, model, concurrency: 2 })
  assert.equal(sent.length, 2)
  assert.notEqual(sent[0][0], sent[1][0])
  assert.deepEqual(sent[0].slice(4), ['private', view(c).id])
  await assert.rejects(runExecution(c, { ...enabled, model }), /正在执行/)
  replies[0].resolve('甲稿')
  await until(() => sent.length === 3)
  assert.equal(sent[2][0], sent[0][0])
  assert.match(sent[2][2], /甲稿/)
  assert.doesNotMatch(sent[1][2], /甲稿/)
  replies[2].resolve('丙稿')
  await until(() => step(c, 'risks').phase === 'review')
  assert.equal(sent.length, 3)
  replies[1].resolve('乙稿')
  await until(() => sent.length === 4)
  assert.match(sent[3][2], /甲稿[\s\S]*乙稿[\s\S]*丙稿/)
  replies[3].resolve('汇编')
  const result = await running
  assert.deepEqual([result.peak, result.completed, result.calls], [2, 4, 4])
  assert.ok(validPortfolio(c.portfolio))
})

test('M64 · missing evidence stops only its branch, and a separately authorized retry preserves successful versions', async () => {
  const c = office((p) => {
    p.source = p.source.split('\n').slice(0, 3).join('\n')
  })
  const failed = await runExecution(c, yes)
  assert.deepEqual([failed.status, failed.completed, failed.failed], ['failed', 2, 1])
  assert.equal(step(c, 'risks').phase, 'failed')
  assert.equal(step(c, 'summary').phase, 'pending')
  const saved = structuredClone(step(c, 'facts'))
  grant(c)
  let calls = 0
  const retry = await runExecution(c, {
    ...enabled,
    model: async () => (++calls === 1 ? '材料没有提及风险' : '另请核实风险。'),
  })
  assert.equal(retry.completed, 2)
  assert.equal(calls, 2)
  assert.deepEqual(step(c, 'facts'), saved)
  assert.ok(validPortfolio(c.portfolio))
})

test('M64 · a return changes only that branch and the summary records its new inputs', async () => {
  const c = office()
  await runExecution(c, yes)
  editProject(c, view(c), (p) => {
    for (const s of p.steps) approveStep(p, s.id, 1, true)
    returnStep(p, 'facts', 1, '仅保留第 2 行', true)
  })
  assert.equal(step(c, 'summary').phase, 'stale')
  const r = await runExecution(c, yes)
  assert.deepEqual([r.completed, r.peak], [2, 1])
  const summary = latest(view(c), 'summary')
  assert.equal(summary.number, 2)
  assert.deepEqual(summary.inputs, { facts: 2, actions: 1, risks: 1 })
  assert.doesNotMatch(summary.body, /36 个预约名额/)
  assert.match(summary.body, /旧书/)
  assert.match(step(c, 'facts').versions[0].body, /36 个预约名额/)
  assert.equal(step(c, 'risks').phase, 'approved')
  assert.ok(validPortfolio(c.portfolio))
})

test('M64 · invalid model text fails only its branch, keeping other drafts for the next batch', async () => {
  for (const invalid of ['\ufeff', '\ufffe', '\uffff']) {
    const c = office()
    grant(c)
    const first = view(c).steps[0].owner
    const batch = await runExecution(c, {
      ...enabled,
      model: async (owner) => (owner === first ? '稿' + invalid + '件' : '独立成果'),
    })
    assert.deepEqual([batch.status, batch.failed, batch.completed], ['failed', 1, 2])
    assert.equal(step(c, 'facts').phase, 'failed')
    assert.equal(step(c, 'summary').phase, 'pending')
    const retained = structuredClone([step(c, 'actions'), step(c, 'risks')])
    const retry = await runExecution(c, { ...enabled, retryConfirmed: true, model: async () => '修订稿' })
    assert.equal(retry.calls, 2)
    assert.deepEqual([step(c, 'actions'), step(c, 'risks')], retained)
    assert.ok(validPortfolio(c.portfolio))
  }
})

test('M64 · company and project caps, mid-batch exhaustion, canceled requests and late replies', async () => {
  const c = office()
  grant(c, 3)
  await assert.rejects(runExecution(c, { ...enabled, model: assert.fail }), /额度/)
  grant(c)
  c.duty.ledger.limits[view(c).id] = { calls: 3, usd: null }
  await assert.rejects(runExecution(c, { ...enabled, model: assert.fail }), /额度/)
  grant(c)
  const paused = defer()
  const ctrl = new AbortController()
  const running = runExecution(c, { ...enabled, model: () => paused.promise, signal: ctrl.signal })
  assert.equal(runningSteps(view(c)).size, 3)
  const recovered = structuredClone(c)
  interrupt(recovered)
  assert.ok(validPortfolio(recovered.portfolio))
  assert.equal(runningSteps(view(recovered)).size, 0)
  assert.equal(step(recovered, 'facts').phase, 'stopped')
  ctrl.abort()
  const result = await running
  assert.equal(result.status, 'stopped')
  assert.equal(runningSteps(view(c)).size, 0)
  await assert.rejects(runExecution(c, { ...enabled, model: assert.fail }), /先核对/)
  paused.resolve('迟到的正文')
  await wait(5)
  assert.doesNotMatch(JSON.stringify(c.portfolio), /迟到的正文/)
  const retry = await runExecution(c, {
    ...enabled,
    retryConfirmed: true,
    concurrency: 1,
    model: async () => {
      c.duty.ledger.totals.used = 10
      return '第一项'
    },
  })
  assert.deepEqual([retry.status, retry.calls, retry.completed], ['failed', 1, 1])
  assert.equal(step(c, 'facts').phase, 'review')
  assert.match(step(c, 'actions').note, /额度/)
  assert.ok(validPortfolio(c.portfolio))
})

test('M64 · failing locally after a missing model receipt still requires billing confirmation', async () => {
  const c = office((p) => {
    p.source = p.source.split('\n').slice(0, 3).join('\n')
  })
  grant(c)
  const first = await runExecution(c, {
    ...enabled,
    model: async () => {
      throw Error()
    },
  })
  assert.ok(first.failed)
  const local = await runExecution(c, yes)
  assert.equal(local.failed, 1)
  await assert.rejects(runExecution(c, { ...enabled, model: assert.fail }), /先核对/)
})

test('M64 · revoked profiles cannot publish late model data, raw errors are never logged, retries need fresh consent', async () => {
  const c = office()
  grant(c)
  let calls = 0
  const result = await runExecution(c, {
    ...enabled,
    model: async (owner) => {
      calls++
      if (calls === 1) {
        c.staff.find((s) => s.id === owner).agent = { ...defaults(), model: null }
        return '权限撤销后的机密稿'
      }
      if (calls === 2) throw Error('支付机密异常')
      return '风险可见'
    },
  })
  assert.equal(result.status, 'failed')
  assert.equal(result.failed, 2)
  assert.equal(calls, 3)
  assert.doesNotMatch(JSON.stringify(c.portfolio), /权限撤销后的机密稿|支付机密异常/)
  assert.equal(step(c, 'risks').phase, 'review')
  assert.equal(step(c, 'summary').phase, 'pending')
  assert.ok(validPortfolio(c.portfolio))
})

test('M64 · project drift blocks delivery and never applies an outstanding answer to another company', async () => {
  const c = office()
  const another = office()
  grant(c)
  const paused = defer()
  let current = c
  const running = runExecution(c, {
    ...enabled,
    model: () => paused.promise,
    mutate: (fn) => {
      fn(current)
      return true
    },
  })
  current = another
  paused.resolve('不能越权保存')
  await assert.rejects(running, /存档/)
  assert.equal(view(another).events.length, 1)
  assert.ok(validPortfolio(another.portfolio))
  assert.doesNotMatch(JSON.stringify(c), /不能越权保存/)
})

test('M64 · a packed worker uses isolated messages and the panel renews consent on settings changes', async (t) => {
  const bundle = async (contents, extra = {}) =>
    (
      await build({
        stdin: { loader: 'tsx', contents, resolveDir: process.cwd() },
        bundle: true,
        write: false,
        format: 'iife',
        jsx: 'automatic',
        minify: true,
        target: 'es2020',
        define: { 'process.env.NODE_ENV': '"production"', ...extra },
      })
    ).outputFiles[0].text
  const source = await bundle(
    "import {extractStep} from './frontend/modules/projects/application/worker64';self.onmessage=e=>self.postMessage(extractStep(e.data))",
  )
  const ui = await bundle(
    `
 import {createRoot} from 'react-dom/client'
 import Panel from './frontend/modules/projects/views/ExecutionPanel'
 const root=createRoot(document.querySelector('main'))
 function paint(){root.render(<Panel c={window.company} navigate={id=>window.target=id} mutate={fn=>{
   const draft=structuredClone(window.company);fn(draft);window.company=draft;paint();return true
 }}/>)}
 paint()
 `,
    { __CONSORS_64__: JSON.stringify(source) },
  )
  const errors = []
  const dom = new JSDOM('<main></main>', {
    url: 'https://offline.invalid',
    runScripts: 'outside-only',
    pretendToBeVisual: true,
    virtualConsole: new VirtualConsole().on('jsdomError', (e) => errors.push(e.message)),
  })
  const w = dom.window
  const workers = new Set()
  const texts = []
  const files = new Set()
  let starts = 0,
    peak = 0
  t.after(() => {
    for (const worker of workers) void worker.terminate()
    w.close()
    assert.deepEqual(errors, [])
  })
  Object.assign(w, { TextEncoder, TextDecoder, structuredClone })
  w.company = office()
  w.Blob = Blob
  w.URL.createObjectURL = (blob) => {
    texts.push(blob.text())
    const id = 'blob:' + texts.length
    files.add(id)
    return id
  }
  w.URL.revokeObjectURL = (id) => files.delete(id)
  w.Worker = class {
    constructor(url) {
      if (!files.has(url)) throw Error('missing worker')
      const bootstrap =
        "import {parentPort} from 'node:worker_threads'; globalThis.self={postMessage:value=>parentPort.postMessage(value)};parentPort.on('message',data=>self.onmessage({data}));"
      this.worker = new Worker(
        new URL(
          'data:text/javascript;base64,' + Buffer.from(bootstrap + source).toString('base64'),
        ),
      )
      this.worker.on('message', (data) => this.onmessage({ data }))
      this.worker.on('error', (error) => {
        errors.push(error.message)
        this.onerror()
      })
      workers.add(this.worker)
      peak = Math.max(peak, workers.size)
      starts++
    }
    postMessage(value) {
      this.worker.postMessage(value)
    }
    terminate() {
      workers.delete(this.worker)
      void this.worker.terminate()
    }
  }
  w.eval(ui)
  const field = (name) => w.document.querySelector('[aria-label="' + name + '"]')
  const click = (name) =>
    [...w.document.querySelectorAll('button')].find((x) => x.textContent.trim() === name)
  const approved = () => field('授权本批执行')
  const start = () => click('开始执行')
  await until(start)
  assert.equal(start().disabled, true)
  approved().click()
  await until(() => !start().disabled)
  const select = field('同时执行人数')
  select.value = '2'
  select.dispatchEvent(new w.Event('change', { bubbles: true }))
  await until(() => start().disabled && !approved().checked)
  assert.equal(starts, 0)
  approved().click()
  await until(() => !start().disabled)
  start().click()
  await until(() => click('前往版本审批'), 'panel should enable review')
  assert.equal(peak, 2)
  assert.equal(starts, 4)
  assert.equal(files.size, 0)
  for (const value of texts) assert.equal(await value, source)
  assert.match(latest(view(w.company), 'summary').body, /〔第 4 行〕/)
  assert.doesNotMatch(JSON.stringify(w.localStorage), /山野书店|预约名额|小周/)
  click('前往版本审批').click()
  assert.equal(w.target, 65)
})
