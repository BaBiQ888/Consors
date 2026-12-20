import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setTimeout as wait } from 'node:timers/promises'
import { build } from 'esbuild'
import { JSDOM, VirtualConsole } from 'jsdom'
import { config } from '../backend/dist/http/gateway.js'
import { openDuty } from '../backend/dist/modules/workforce/application/duty.js'
import { load } from './load.mjs'

const [m, model, practice, review] = await Promise.all(
  ['frontend/modules/quality/application/traces.ts', 'shared/domain/office/model.ts', 'frontend/demos/operationsDemo.ts', 'frontend/demos/demo.ts'].map((n) => load(n)),
)
const company = () => model.makeCompany('私人演练公司', true)
const now = 1800000000000
const base = {
  id: 'receipt',
  owner: 'privateOwner',
  name: 'sensitiveModel',
  kind: 'private',
  engine: 'model',
  target: 'order',
  status: 'done',
  created: now - 9000,
  called: now - 8900,
  updated: now - 6000,
  usage: { input: 100, output: 40 },
  estimate: 300,
}
const log = (data = {}) => ({
  id: 'step',
  module: 44,
  run: 'runtime',
  step: '执行程序',
  start: now - 2400,
  end: now - 1000,
  status: 'done',
  ...data,
})

test('M47 · real SQLite receipts charge only after dispatch, prefer checked amounts, and isolate companies', async (t) => {
  const c = company(),
    owner = c.staff[0].id
  const settings = config({ CONSORS_MODEL: 'test-only' })
  const db = openDuty({
    path: ':memory:',
    settings,
    prices: [2, 3],
    transport: () =>
      Response.json({
        choices: [{ message: { content: '按时交稿。' } }],
        usage: { prompt_tokens: 80, completion_tokens: 20 },
      }),
  })
  t.after(() => db.close())
  const req = (extra = {}) =>
    db.request({ client: 'a'.repeat(48), company: c.id, action: 'sync', ...extra })
  const target = model.addTask(c, owner, '首稿', Date.now())
  const ticket = {
    id: 'trial',
    target,
    kind: 'private',
    engine: 'model',
    name: 'test-only',
    role: '秘书',
    prompt: '提取时间',
    source: { id: 'sample', name: '周报', text: '本周五交稿。' },
    scope: { company: c.id, owner, source: 'sample', task: target },
  }
  const snapshot = () => {
    c.duty = { ledger: req() }
    return m.chains(c, [])
  }
  req({ action: 'limit', calls: 0, usd: null, target: '' })
  req({ action: 'submit', ticket })
  assert.equal(snapshot()[0].state, 'blocked')
  assert.equal(m.measure(snapshot()).calls, 0)
  req({ action: 'limit', calls: 3, usd: null, target: '' })
  req({ action: 'resume', id: 'trial' })
  for (let i = 0; i < 200 && req().jobs[0]?.status !== 'done'; i++) await wait(10)
  assert.equal(req().jobs[0].status, 'done')
  const rows = snapshot()
  assert.equal(rows.length, 1)
  assert.equal(rows[0].source.id, target)
  assert.equal(m.measure(rows).input, 80)
  assert.equal(m.measure(rows).estimated, 220)
  req({ action: 'bill', id: 'trial', usd: 0 })
  const costs = m.measure(snapshot())
  assert.equal(costs.paid, 1)
  assert.equal(costs.actual, 0)
  assert.equal(costs.priced, 0)
  assert.equal(costs.estimated, 0)
  assert.equal(req({ company: 'another' }).jobs.length, 0)
})

test('M47 · local extracts with stale usage fields never count as model calls', () => {
  const c = company()
  c.duty = { ledger: { jobs: [{ ...base, engine: 'extract', actual: 300 }] } }
  const rows = m.chains(c, [])
  assert.equal(rows.length, 1)
  assert.equal(rows[0].points[0].dispatched, undefined)
  const report = JSON.parse(m.safeReport(rows))
  assert.equal(report.summary.calls, 0)
  assert.equal(report.summary.actual, 0)
  assert.equal(report.summary.input, 0)
  assert.equal(report.traces[0].steps[0].usage, null)
})

test('M47 · merge actual local team history, duplicate receipts, overlap and unknown amounts without double counting', async () => {
  const c = await practice.practiceCompany()
  const run = c.m13.runs[0]
  const first = { ...base, target: run.id, teamRun: run.id }
  const parallel = {
    ...first,
    id: 'parallel',
    updated: now - 5000,
    estimate: 17,
    usage: { input: null, output: 3 },
  }
  const missing = {
    ...first,
    id: 'incomplete',
    updated: now,
    status: 'uncertain',
    estimate: null,
    usage: undefined,
  }
  const held = {
    ...base,
    id: 'budget',
    target: 'pending',
    called: undefined,
    status: 'budget',
    reserveUSD: 500,
  }
  c.duty = { ledger: { jobs: [parallel, first, { ...first, actual: 88 }, first, held, missing] } }
  const original = JSON.stringify(c)
  const rows = m.chains(c, [])
  const team = rows.filter((r) => r.run === run.id)
  assert.equal(team.length, 1)
  assert.equal(team[0].module, 'team')
  assert.equal(team[0].source.type, 'task')
  assert.equal(team[0].state, 'done')
  assert.equal(team[0].points.filter((p) => p.kind === 'receipt').length, 3)
  assert.ok(team[0].points.length > run.steps.length)
  const stats = m.measure(rows)
  assert.deepEqual([stats.calls, stats.actual, stats.estimated, stats.unknown], [3, 88, 17, 1])
  assert.deepEqual([stats.partial, stats.input, stats.output], [2, 100, 43])
  assert.equal(rows.find((r) => r.run === 'pending').state, 'blocked')
  assert.equal(JSON.stringify(c), original)
})

test('M47 · recover post-review project links, orphan receipts, lost ledger and interrupted teams', async () => {
  const c = await review.makeDemo()
  const p = c.projects[0]
  assert.equal(m.measure(m.chains(c, [])).unlinked, 0)
  p.usage = { input: 10, output: null }
  const rows = m.chains(c, [])
  const r = rows.find((row) => row.run === p.id)
  assert.equal(r.source.type, 'project')
  assert.equal(r.state, 'review')
  assert.ok(r.points.some((s) => s.label === '保存第 2 版'))
  assert.equal(r.unlinked, true)
  assert.equal(m.measure(rows).calls, 0)
  const active = {
    id: 'order',
    lead: 'lead',
    goal: '协作',
    steps: [],
    created: now - 10000,
    status: 'interrupted',
    calls: 1,
  }
  c.duty = { ledger: { teams: [active], jobs: [{ ...base, teamRun: 'order' }] } }
  const team = m.chains(c, []).find((row) => row.run === 'order')
  assert.equal(team.state, 'failed')
  assert.equal(team.source.type, 'team')
  assert.equal(team.unlinked, false)
  assert.equal(team.end, undefined)
})

test('M47 · elapsed wall time, filters, latest run state and same-time snapshots', () => {
  const events = [
    log({ status: 'running', end: undefined }),
    log(),
    log({ id: 'retry', start: now - 1000, end: now - 1000, status: 'failed', step: '检查输出' }),
    log({ id: 'old', run: 'old', start: now - 86400001, end: now - 86400000, module: 45 }),
    log({ id: 'other', run: 'another', module: 46, status: 'blocked' }),
    log({ run: 'bad', start: now + 1 }),
  ]
  const rows = m.chains(company(), events)
  assert.equal(rows.length, 3)
  assert.equal(rows[0].points.length, 2)
  assert.equal(rows[0].state, 'failed')
  assert.equal(rows[0].end - rows[0].start, 1400)
  assert.equal(m.select(rows, { ...m.defaults, period: 'hour' }, now).length, 2)
  assert.equal(m.select(rows, { ...m.defaults, period: 'day' }, now).length, 3)
  assert.equal(
    m.select(rows, { ...m.defaults, module: '44', state: 'failed', query: '检查输出' }, now)[0].run,
    'runtime',
  )
  assert.equal(m.select(rows, { ...m.defaults, module: '44', state: 'running' }, now).length, 0)
  assert.equal(m.duration(0), '0 ms')
  assert.equal(m.duration(-1), '未知')
  assert.equal(m.measure([]).meanMs, null)
  const chart = m.example(now)
  assert.equal(chart[0].end - chart[0].start, 5000)
  assert.equal(m.measure(chart).calls, 3)
})

test('M47 · export omits payloads, titles, identifiers, models, raw timestamps and user diagnostics', () => {
  const c = company()
  c.duty = {
    ledger: {
      jobs: [
        { ...base, id: 'privateReceipt', message: 'privateError', source: { text: 'privateBody' } },
      ],
    },
  }
  const x = log({
    owner: 'privateStaff',
    step: 'privateStep',
    code: 'privateCode',
    run: 'privateRun',
  })
  const y = log({ run: 'privateChild', id: 'child', module: 43, parent: x.run })
  const rows = m.chains(c, [x, y])
  const json = m.safeReport(rows)
  assert.doesNotMatch(json, /private|sensitive|私人|179999999|180000000|order|Receipt/)
  assert.equal(JSON.parse(json).traces[1].parent, 1)
  assert.equal(JSON.parse(json).summary.estimated, 300)
  assert.equal(JSON.parse(json).traces[2].steps[0].usage.input, 100)
})

const script = await build({
  stdin: {
    resolveDir: process.cwd(),
    loader: 'tsx',
    contents: `
 import {createRoot} from 'react-dom/client'
 import Monitor from './frontend/modules/quality/views/TracesPanel'
 import {trace,readTrace,linkTrace} from './frontend/modules/quality/application/trace'
 const root=createRoot(document.querySelector('main'))
 Object.assign(window,{trace,readTrace,linkTrace,flush:()=>root.unmount()})
 window.render=(c,seed,key='same')=>root.render(<Monitor key={key} c={c} seed={seed} openTask={x=>window.opened=x} openProject={x=>window.opened=x}/>)
 `,
  },
  bundle: true,
  write: false,
  jsx: 'automatic',
  format: 'iife',
  define: { 'process.env.NODE_ENV': '"production"' },
})
function page(t) {
  const errors = [],
    downloads = []
  const virtualConsole = new VirtualConsole().on('jsdomError', (e) => errors.push(e.message))
  const dom = new JSDOM('<main></main>', {
    virtualConsole,
    url: 'https://fixture.invalid',
    runScripts: 'outside-only',
  })
  const w = dom.window,
    d = w.document
  Object.assign(w, { Blob, TextEncoder, TextDecoder, structuredClone })
  w.URL.createObjectURL = (b) => {
    downloads.push(b)
    return 'blob:test'
  }
  w.URL.revokeObjectURL = () => {}
  w.HTMLAnchorElement.prototype.click = () => {}
  w.eval(script.outputFiles[0].text)
  t.after(() => {
    w.flush()
    w.close()
    assert.deepEqual(errors, [])
  })
  const all = (s) => [...d.querySelectorAll(s)]
  const click = async (text) => {
    const b = all('button').find((b) => b.textContent.trim() === text)
    assert.ok(b && !b.disabled, text + ' / ' + all('button').map((b) => b.textContent.trim()))
    b.click()
    await wait(20)
  }
  return { w, d, all, click, downloads }
}

test('M47 · panel local event refresh, handoff linkage and cross-company isolation', async (t) => {
  const { w, d, all, click, downloads } = page(t)
  const c = company(),
    other = company()
  w.trace(c.id, log({ run: 'first', id: 'one', module: 45, step: '采集表格' }))
  w.linkTrace(c.id, 'second', 'first')
  w.trace(c.id, log({ run: 'second', id: 'two', module: 44, step: '整理场次' }))
  w.linkTrace(c.id, 'third', 'second')
  w.trace(c.id, log({ run: 'third', id: 'three', module: 43, step: '汇总资料' }))
  w.trace(c.id, log({ run: 'unrelated', id: 'ignore', step: '独立步骤' }))
  w.trace(other.id, log({ step: '另一公司' }))
  w.render(c, { name: '执行链路', text: 'second' })
  await wait(40)
  const list = () => all('.m47-list button')
  assert.equal(list().length, 3)
  assert.match(d.querySelector('.m47-detail h3').textContent, /整理场次/)
  assert.doesNotMatch(d.body.textContent, /独立步骤|另一公司/)
  await click('导出脱敏报告')
  assert.equal(JSON.parse(await downloads[0].text()).traces.length, 3)
  await click('取消定位')
  assert.equal(list().length, 4)
  await click('查看关联 · 3')
  assert.equal(list().length, 3)
  w.trace(
    c.id,
    log({ run: 'third', id: 'new', module: 43, step: '交付完毕', start: now, end: now }),
  )
  await wait(24)
  assert.match(d.body.textContent, /交付完毕/)
  w.render(other)
  await wait(20)
  assert.match(d.body.textContent, /另一公司/)
  assert.doesNotMatch(d.body.textContent, /交付完毕|独立步骤/)
  await click('清除本地步骤')
  await click('取消')
  assert.equal(w.readTrace(other.id).length, 1)
  await click('清除本地步骤')
  await click('确认清除')
  assert.equal(w.readTrace(other.id).length, 0)
  assert.equal(w.readTrace(c.id).length, 5)
})

test('M47 · status filter and export use only current company receipts, source links open the original task and project', async (t) => {
  const { w, d, click, downloads } = page(t)
  const c = company()
  const id = model.addTask(c, c.staff[0].id, '自有任务', now)
  c.duty = { ledger: { jobs: [{ ...base, status: 'uncertain', estimate: null }] } }
  const before = JSON.stringify(c)
  w.render(c)
  await wait(40)
  await click('查看任务')
  assert.equal(w.opened, id)
  assert.doesNotMatch(d.body.textContent, /查看演练|虚构记录|M[0-9]+/)
  assert.match(d.body.textContent, /自有任务/)
  const filter = d.querySelector('[aria-label="执行状态"]')
  filter.value = 'failed'
  filter.dispatchEvent(new w.Event('change', { bubbles: true }))
  await wait(20)
  assert.match(d.body.textContent, /返回状态不明/)
  assert.equal(d.querySelectorAll('.m47-list button').length, 1)
  await click('导出脱敏报告')
  const report = JSON.parse(await downloads[0].text())
  assert.equal(report.demo, false)
  assert.equal(report.summary.unknown, 1)
  assert.equal(report.summary.chains, 1)
  assert.equal(JSON.stringify(c), before)
  assert.equal(w.localStorage.length, 0)
  const sample = await review.makeDemo()
  w.render(sample)
  await wait(30)
  await click('查看项目')
  assert.equal(w.opened, sample.projects[0].id)
})

test('M47 · typed failure categories hide provider content and distinguish budget from rejected calls', () => {
  const c = company()
  c.duty = {
    ledger: {
      jobs: [
        {
          ...base,
          id: 'blocked',
          target: 'a',
          status: 'budget',
          called: undefined,
          message: 'secret',
        },
        { ...base, id: 'error', target: 'b', status: 'failed', message: '密钥无效，secret' },
        { ...base, id: 'needs', target: 'c', status: 'needsInput', message: '更改密钥，secret' },
        { ...base, id: 'rate', target: 'd', status: 'failed', message: '模型服务限流，secret' },
      ],
    },
  }
  const rows = m.chains(c, [])
  assert.doesNotMatch(JSON.stringify(rows), /secret/)
  assert.deepEqual(rows.map((r) => r.points[0].fault).sort(), [
    'authorization',
    'budget',
    'input',
    'rate',
  ])
  const file = JSON.parse(m.safeReport(rows))
  assert.equal(file.summary.calls, 3)
  assert.equal(file.traces.filter((t) => t.steps[0].dispatchMs === 100).length, 3)
})
