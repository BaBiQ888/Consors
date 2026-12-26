import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { JSDOM, VirtualConsole } from 'jsdom'
import { build } from 'esbuild'
import { load } from './load.mjs'

const [
  { playbackCause, replayProject, playbackReport, playbackDuration },
  { savePlan, record, submitVersion, validPortfolio },
  { approveStep, returnStep, reviseStep },
] = await Promise.all(['frontend/modules/quality/application/playback.ts', 'shared/domain/projects/deliveryProject.ts', 'frontend/modules/projects/application/approval.ts'].map((name) => load(name)))
const time = 1800000000000
const a = 'private-facts',
  b = 'private-risk',
  d = 'private-brief'
function project() {
  const c = {
    id: 'private-company',
    staff: [
      { id: 'private-east', name: '青竹' },
      { id: 'private-west', name: '阿言' },
    ],
  }
  const p = savePlan(
    c,
    {
      title: '青山读书会',
      goal: '测试目标',
      source: '正文材料',
      due: time + 100000,
      steps: [
        {
          id: a,
          owner: c.staff[0].id,
          title: '核对场地',
          kind: 'facts',
          minutes: 10,
          prompt: '场地',
          deps: [],
        },
        {
          id: b,
          owner: c.staff[1].id,
          title: '清点风险',
          kind: 'risks',
          minutes: 20,
          prompt: '风险',
          deps: [],
        },
        {
          id: d,
          owner: c.staff[0].id,
          title: '整理简报',
          kind: 'summary',
          minutes: 5,
          prompt: '汇总',
          deps: [a, b],
        },
      ],
    },
    undefined,
    time,
  )
  return { p, c }
}
function fixture() {
  const { p, c } = project()
  const start = (step, ms) => record(p, { type: 'start', step, at: time + ms, engine: 'local' })
  const submit = (step, ms) => submitVersion(p, step, '保密稿件', 'local', time + ms)
  start(a, 10)
  start(b, 10)
  submit(a, 10)
  submit(b, 20)
  start(d, 30)
  submit(d, 40)
  approveStep(p, b, 1, true, time + 50)
  returnStep(p, a, 1, '保密意见', true, time + 60)
  reviseStep(p, a, 1, '手动修订', true, time + 70)
  approveStep(p, a, 2, true, time + 80)
  start(d, 85)
  submit(d, 90)
  approveStep(p, d, 2, true, time + 100)
  record(p, { type: 'export', at: time + 110, note: '保密摘要' })
  record(p, { type: 'export', at: time + 120 })
  assert.ok(validPortfolio(c.portfolio))
  return { p, c }
}

test('M67 · 重建同毫秒并行与上游退回，跳步时不借用最终状态', () => {
  const { p } = fixture()
  const before = structuredClone(p)
  const at = (n) => replayProject(p, n)
  const phases = (n) => at(n).rows.map((r) => r.phase)
  assert.deepEqual(phases(1), ['pending', 'pending', 'pending'])
  assert.deepEqual(phases(3), ['running', 'running', 'pending'])
  assert.deepEqual(phases(4), ['review', 'running', 'pending'])
  assert.equal(at(3).summary.peakParallel, 2)
  assert.equal(at(7).summary.reviewed, 0)
  assert.equal(at(8).summary.firstPassRate, 1)
  assert.deepEqual(phases(10), ['returned', 'approved', 'stale'])
  assert.deepEqual(
    at(10).rows.map((r) => r.version),
    [1, 1, 1],
  )
  assert.equal(at(10).summary.firstPassRate, 0.5)
  assert.equal(at(10).summary.deliveryMs, null)
  assert.deepEqual(
    at(11).rows.map((r) => r.version),
    [2, 1, 1],
  )
  assert.deepEqual(phases(11), ['review', 'approved', 'stale'])
  assert.deepEqual(
    at(15).rows.map((r) => r.version),
    [2, 1, 2],
  )
  assert.deepEqual(replayProject(p).summary, {
    tasks: 3,
    approved: 3,
    attempts: 4,
    peakParallel: 2,
    firstPass: 1,
    reviewed: 3,
    firstPassRate: 1 / 3,
    returns: 1,
    invalidations: 1,
    affected: 1,
    exports: 2,
    deliveryMs: 110,
  })
  assert.deepEqual(p, before)
})

test('M67 · 尚未执行、失败重试、停止及再次失效的计量互不混淆', () => {
  const { p, c } = project()
  const zero = replayProject(p, -1)
  assert.equal(zero.step, 1)
  for (const metric of ['firstPassRate', 'peakParallel', 'deliveryMs'])
    assert.equal(zero.summary[metric], null)
  for (const [id, kind] of [
    [a, 'fail'],
    [b, 'stop'],
    [a, 'stop'],
  ]) {
    record(p, { type: 'start', step: id, at: time })
    record(p, { type: kind, step: id, at: time })
    p.states[id].phase = kind === 'stop' ? 'stopped' : 'failed'
  }
  assert.ok(validPortfolio(c.portfolio))
  assert.equal(replayProject(p).summary.peakParallel, 1)
  assert.equal(replayProject(p).summary.attempts, 3)
  assert.equal(replayProject(p).summary.reviewed, 0)
  assert.equal(replayProject(p, 3).rows[0].phase, 'failed')
  assert.equal(replayProject(p, 90).rows[0].phase, 'stopped')
  const { p: again, c: c2 } = fixture()
  returnStep(again, a, 2, '复核', true, time + 121)
  assert.ok(validPortfolio(c2.portfolio))
  const result = replayProject(again)
  assert.equal(result.summary.invalidations, 2)
  assert.equal(result.summary.affected, 1)
  assert.equal(result.summary.returns, 2)
  assert.equal(result.summary.approved, 1)
  assert.equal(result.summary.deliveryMs, 110)
  assert.equal(result.summary.reviewed, 3)
})

test('M67 · 从连续下游失效记录定位上游原因，时间不同或无依赖则不关联', () => {
  const { p } = fixture()
  assert.deepEqual(playbackCause(p, 10), { step: 9, title: '核对场地' })
  assert.equal(playbackCause(p, 9), undefined)
  p.events.splice(10, 0, { type: 'invalidate', at: time + 60, step: b })
  p.steps[2].deps = [a]
  p.steps[1].deps = [d]
  assert.deepEqual(playbackCause(p, 11), { step: 9, title: '核对场地' })
  p.steps[1].deps = []
  assert.equal(playbackCause(p, 11), undefined)
  p.events[9].at++
  assert.equal(playbackCause(p, 10), undefined)
})

test('M67 · 首次请求用时保留零，负或缺失耗时不伪造有效值', () => {
  const { p } = fixture()
  for (const event of p.events) event.at = time
  assert.equal(replayProject(p).summary.deliveryMs, 0)
  p.events.at(-2).at = time - 3
  assert.equal(replayProject(p).summary.deliveryMs, null)
  assert.deepEqual([null, 0, 999, 5500, 130000, 3660000, 97200000].map(playbackDuration), [
    '—',
    '0 毫秒',
    '999 毫秒',
    '5.5 秒',
    '2 分 10 秒',
    '1 时 1 分',
    '1 天 3 时',
  ])
})

test('M67 · 脱敏复盘只保留相对时间和序号关系，不写原始文字、时间和编号', () => {
  const { p } = fixture()
  const report = playbackReport(p)
  assert.doesNotMatch(report, /private|[一-龥]|1800000000/)
  assert.ok(!report.includes(p.id))
  const json = JSON.parse(report)
  assert.equal(json.schema, 'consors-replay-v1')
  assert.deepEqual(
    json.tasks.map((t) => t.worker),
    [1, 2, 1],
  )
  assert.deepEqual(json.summary, replayProject(p).summary)
  assert.equal(json.events.length, p.events.length)
  assert.deepEqual(json.events[8], { number: 9, type: 'return', task: 1, version: 1, offsetMs: 60 })
  assert.equal(json.events.at(-1).offsetMs, 120)
  p.events[0].type = 'private-key'
  assert.throws(() => playbackReport(p), /无法识别/)
})

const script = (
  await build({
    stdin: {
      loader: 'tsx',
      resolveDir: process.cwd(),
      contents: `
    import {createRoot} from 'react-dom/client'
    import Panel from './frontend/modules/quality/views/PlaybackPanel'
    const root=createRoot(document.querySelector('main'))
    window.paint=c=>root.render(<Panel c={c} navigate={id=>window.visited.push(id)} mutate={()=>{throw Error('回放不应修改公司')}}/>)
  `,
    },
    bundle: true,
    write: false,
    format: 'iife',
    jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"production"' },
  })
).outputFiles[0].text

async function mount(t, c) {
  const errors = [],
    downloads = [],
    visited = []
  const dom = new JSDOM('<main></main>', {
    runScripts: 'outside-only',
    pretendToBeVisual: true,
    virtualConsole: new VirtualConsole().on('jsdomError', (e) => errors.push(e.message)),
  })
  const { window: w } = dom
  t.after(() => {
    w.close()
    assert.deepEqual(errors, [])
  })
  w.visited = visited
  w.fetch = () => assert.fail('不应联网')
  w.Blob = Blob
  w.URL.createObjectURL = (blob) => {
    downloads.push({ blob })
    return 'blob:report'
  }
  w.URL.revokeObjectURL = () => {}
  w.HTMLAnchorElement.prototype.click = function () {
    downloads.at(-1).name = this.download
  }
  // Advance just the player's 1× timer on demand; React keeps its real scheduler.
  const timers = new Map()
  const schedule = w.setTimeout.bind(w),
    clear = w.clearTimeout.bind(w)
  let key = -1
  w.setTimeout = (fn, ms, ...args) => {
    if (ms !== 1000 && ms !== 250) return schedule(fn, ms, ...args)
    timers.set(--key, { fn, ms })
    return key
  }
  w.clearTimeout = (id) => {
    timers.delete(id)
    clear(id)
  }
  w.eval(script)
  w.paint(c)
  const get = (sel) => w.document.querySelector(sel)
  const field = (label) => get('[aria-label="' + label + '"]')
  const button = (label) =>
    field(label) ||
    [...w.document.querySelectorAll('button')].find((b) => b.textContent.trim() === label)
  const until = async (check) => {
    for (let i = 0; i < 240; i++) {
      if (check()) return
      await wait(10)
    }
    assert.fail(w.document.body.textContent.slice(-450))
  }
  async function press(label) {
    await until(() => button(label) && !button(label).disabled)
    button(label).click()
    await wait(0)
  }
  function set(label, val) {
    const el = field(label)
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, String(val))
    el.dispatchEvent(new w.Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }))
  }
  async function advance(ms) {
    await until(() => [...timers.values()].some((item) => item.ms === ms))
    const [id, task] = [...timers].find(([, item]) => item.ms === ms)
    timers.delete(id)
    task.fn()
  }
  await until(() => get('main h3'))
  return { w, field, press, until, set, advance, button, visited, downloads, timers, get }
}

test('M67 · 可播放暂停、变速、跳步、定位异常与拖动，导出覆盖所有事件，导航按真实进度', async (t) => {
  const { p, c } = fixture()
  const before = structuredClone(c)
  const { field, press, until, set, advance, button, visited, downloads, timers, get } =
    await mount(t, c)
  const pos = () => Number(field('回放进度').value)
  assert.equal(pos(), 17)
  assert.equal(button('下一步').disabled, true)
  await press('播放回放')
  await until(() => pos() === 1)
  await advance(1000)
  await until(() => pos() === 2)
  set('回放速度', 4)
  await advance(250)
  await until(() => pos() === 3)
  await press('暂停回放')
  await until(() => timers.size === 0)
  assert.equal(pos(), 3)
  await press('下一步')
  await until(() => pos() === 4)
  await press('上一步')
  await until(() => pos() === 3)
  await press('下一处异常')
  await until(() => pos() === 9)
  assert.match(get('.m67-player p').textContent, /保密意见/)
  set('回放进度', 10)
  await until(() => pos() === 10 && get('.m67-board').textContent.includes('需重做'))
  await press('查看原因 · 第 9 条 · 核对场地')
  await until(() => pos() === 9)
  set('定位项目事件', 16)
  await until(() => pos() === 16)
  await press('播放回放')
  await advance(250)
  await until(() => pos() === 17 && button('播放回放'))
  await press('跳到开头')
  await until(() => pos() === 1)
  await press('导出脱敏复盘')
  assert.equal(downloads.length, 1)
  assert.match(downloads[0].name, /\.json$/)
  assert.equal(await downloads[0].blob.text(), playbackReport(p))
  await press('前往交付打包')
  await press('返回项目排期')
  assert.deepEqual(visited, [66, 63])
  assert.deepEqual(c, before)
})

test('M67 · 项目切换会取消旧计时，空项目禁用回放，项目缺失时可返回排期', async (t) => {
  const { w, press, button, until, visited, timers, field } = await mount(t, fixture().c)
  await press('播放回放')
  await until(() => timers.size > 0)
  const { c, p } = project()
  w.paint(c)
  await until(() => button('前往并行执行') && timers.size === 0)
  assert.equal(button('播放回放').disabled, true)
  assert.equal(field('回放进度').max, '1')
  await press('前往并行执行')
  for (const task of p.steps) submitVersion(p, task.id, '任务正文', 'local', time + 200)
  p.rev++
  w.paint(structuredClone(c))
  await press('前往版本审批')
  w.paint({ id: 'empty' })
  await until(() => !field('回放进度'))
  await press('返回项目排期')
  assert.deepEqual(visited, [64, 65, 63])
})
