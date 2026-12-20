import assert from 'node:assert/strict'
import { test } from 'node:test'
import { html, run, wait } from './browser-fixture.mjs'
import { load } from './load.mjs'
import { handleRecipe } from '../backend/dist/modules/tools/recipes.js'
import { config, createHandler, gatewayPage } from '../backend/dist/http/gateway.js'
import { cloudSettings } from '../backend/dist/bootstrap/station-settings.js'

const log = await load('frontend/modules/quality/application/trace.ts')
const recipe = await load('shared/domain/tools/recipe.ts')

test('M43–47 · event boundaries, upserts, privacy, navigation and retention', () => {
  const base = { module: 45, run: 'exhibit', step: '选取表格', status: 'running', start: 100 }
  const id = log.trace('A', base)
  assert.ok(id)
  assert.equal(log.trace('A', { ...base, id, module: 43 }), '')
  log.trace('A', {
    ...base,
    id,
    end: 152,
    status: 'done',
    url: 'https://private.invalid/',
    code: 'sk-superprivate',
  })
  assert.equal(log.trace('A', { ...base, id, status: 'failed' }), '')
  assert.equal(log.trace('A', { ...base, step: 'https://private.invalid/' }), '')
  assert.equal(log.trace('A', { ...base, end: 8, status: 'failed' }), '')
  log.linkTrace('A', 'total', 'exhibit')
  log.linkTrace('A', 'exhibit', 'exhibit')
  log.linkTrace('B', 'new', 'exhibit')
  log.trace('B', { ...base, run: 'new' })
  assert.equal(log.readTrace('B')[0].parent, undefined)
  log.trace('A', { ...base, run: 'total', module: 44, step: '统计', status: 'done', end: 189 })
  log.linkTrace('A', 'brief', 'total')
  log.trace('A', { ...base, run: 'brief', module: 43, step: '交付', status: 'done', end: 300 })
  const rows = log.readTrace('A')
  assert.equal(rows.length, 3)
  assert.doesNotMatch(JSON.stringify(rows), /private|sk-/)
  assert.deepEqual([...log.relatedRuns(rows, 'brief')], ['brief', 'total', 'exhibit'])
  assert.deepEqual([...log.relatedRuns(rows, 'exhibit')], ['exhibit', 'total', 'brief'])
  rows[0].step = 'changed'
  assert.equal(log.readTrace('A')[0].step, '选取表格')
  for (let n = 0; n < 505; n++) log.trace('A', { ...base, run: 'r' + n })
  assert.equal(log.readTrace('A').length, 500)
  log.clearTrace('A')
  assert.deepEqual(log.readTrace('A'), [])
  assert.equal(log.readTrace('B').length, 1)
})

test('M44 · numeric CSV preview is strict, no silent conversion of invalid cells', () => {
  const columns = recipe.columns('\ufeff"场,次","余位","票价"\r\n"09:00",22,-8\r\n"16:00",8,99')
  assert.deepEqual(
    columns.map((c) => c.values),
    [
      [22, 8],
      [-8, 99],
    ],
  )
  assert.deepEqual(recipe.totals(columns[1].values), [2, 91, -8, 99])
  for (const text of ['', '列\n=CMD()', '列\n1\na', '列\n1000000001', 'a,b\n1,2\n,', 'a\n"17'])
    assert.throws(() => recipe.columns(text))
})

const payload = { action: 'totals', values: [24, 8], confirmed: true }
test('M44 · server accepts only explicit fixed numerical recipes, never any source or extra fields', async () => {
  for (const invalid of [
    { confirmed: false },
    { action: 'shell' },
    { code: 'noop' },
    { values: ['24'] },
    { values: [] },
    { values: [1.2] },
    { values: [Infinity] },
    { values: new Array(200).fill(0) },
    { args: [] },
  ])
    await assert.rejects(handleRecipe({ ...payload, ...invalid }))
  await assert.rejects(handleRecipe(payload, AbortSignal.abort()))
})

test('M44 · deny both runtime routes on a synchronization station, anonymous tab or mismatched origin', async () => {
  for (const only of [true, false]) {
    const settings = only ? cloudSettings({}) : config({}, true)
    const handle = createHandler(settings, html, () => assert.fail('unexpected network'), {}, {})
    for (const endpoint of ['/api/runtime', '/api/recipe']) {
      for (const variant of ['token', 'origin', 'ok']) {
        const res = await handle(
          new Request(settings.origin + endpoint, {
            method: 'POST',
            headers: {
              host: new URL(settings.origin).host,
              'Content-Type': 'application/json',
              'X-Consors': variant === 'token' ? '' : settings.token,
              origin: variant === 'origin' ? 'https://untrusted.invalid' : settings.origin,
            },
            body: '{}',
          }),
        )
        assert.equal(res.status, only ? 404 : variant === 'ok' ? 400 : 403)
      }
    }
  }
})

const until = async (fn, debug) => {
  for (let i = 0; i < 300; i++) {
    const out = fn()
    if (out) return out
    await wait()
  }
  assert.fail('Waiting for ' + fn + ' ' + (debug?.() ?? ''))
}
async function workflow(t, served) {
  const cfg = config({}, true)
  const api = createHandler(cfg, html, () => assert.fail('unexpected external call'), {
    request: () => ({}),
  })
  const calls = []
  const bridge = {
    client: '9'.repeat(48),
    html: gatewayPage(html, cfg, true),
    fetch: async (path, options) => {
      if (path === '/api/duty') return Response.json({})
      assert.equal(path, '/api/recipe')
      calls.push(JSON.parse(options.body))
      return api(
        new Request(cfg.origin + path, {
          ...options,
          headers: { ...options.headers, origin: cfg.origin, host: new URL(cfg.origin).host },
        }),
      )
    },
  }
  const ui = await run(t, undefined, served ? bridge : undefined)
  const { click, d } = ui
  const get = (sel) => d.querySelector(sel)
  const debug = () => get('.ws-body')?.textContent.slice(-640)
  const tap = async (selector) => {
    const el = get(selector)
    assert.ok(el && !el.disabled, selector + ' ' + debug())
    el.click()
    await wait()
  }
  await click('经营工作台', 'nav button')
  assert.ok(!ui.all('button').some((button) => button.textContent.includes('试跑会展示例')))
  await click('代码运行', '[data-module]')
  await tap('.recipe summary')
  assert.equal(get('.recipe textarea').value, '')
  await ui.fill('[aria-label="内置程序表格"]', '会场,余位\n主展厅,24\n创意工坊,8')
  assert.ok(get('.recipe').open)
  assert.match(get('.recipe textarea').value, /主展厅/)
  assert.match(get('.recipe textarea').value, /创意工坊/)
  assert.ok(ui.btn('运行统计').disabled)
  await tap('[aria-label="核对数字列"]')
  await click('运行统计')
  const result = (await until(() => get('.recipe-result pre'), debug)).textContent
  assert.match(result, /余位合计 32/)
  assert.deepEqual(calls, served ? [payload] : [])
  if (served) assert.match(result, /结果一致/)
  await click('用汇总结果规划')
  assert.equal(get('[aria-label="规划原文"]').value, result)
  await click('生成计划')
  await tap('[aria-label="授权本次计划"]')
  await click('开始执行')
  const body = (await until(() => get('.m43-result pre'), debug)).textContent
  assert.match(body, /余位合计 32/)
  await click('查看执行链路')
  assert.match(get('.m47-focus')?.textContent || '', /2 条关联链路/)
  await click('导出脱敏报告')
  const raw = await ui.downloads.at(-1).blob.text()
  const report = JSON.parse(raw)
  assert.deepEqual(report.traces.map((x) => x.module).sort(), [43, 44])
  assert.equal(report.traces.filter((x) => x.parent).length, 1)
  assert.doesNotMatch(raw, /主展厅|余位合计|fair.example|执行结果|创意工坊|设计开放日/)
  const stored = Object.entries(ui.w.localStorage).filter(([k]) => k.startsWith('consors:trace:'))
  assert.equal(stored.length, 1)
  assert.doesNotMatch(stored[0][1], /主展厅|余位合计|fair.example|创意工坊/)
  assert.ok(!JSON.stringify(ui.state()).includes('consors:trace'))
}
test('M44 → 43 → 47 · packaged manual CSV, totals, brief and sanitized linked report', (t) =>
  workflow(t, false))
test('M44 → 43 → 47 · service page sends only selected integers, checks Python and Node.js', (t) =>
  workflow(t, true))
