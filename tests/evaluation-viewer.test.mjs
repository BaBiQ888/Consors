import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { JSDOM, VirtualConsole } from 'jsdom'
import { EvaluationService } from '../backend/dist/modules/evaluation/application/service.js'

const html = readFileSync('frontend/evaluation/index.html', 'utf8')

function viewer(t) {
  const errors = []
  const { window } = new JSDOM(html, {
    runScripts: 'dangerously',
    virtualConsole: new VirtualConsole().on('jsdomError', (error) => errors.push(error)),
  })
  t.after(() => {
    window.close()
    assert.deepEqual(errors, [])
  })
  const { document } = window
  const get = selector => document.querySelector(selector)
  const select = (id, text) => {
    const input = get('#slot' + id + ' input')
    const file = new window.File([text], 'private-name.json', { type: 'application/json' })
    Object.defineProperty(input, 'files', { configurable: true, value: [file] })
    input.dispatchEvent(new window.Event('change'))
  }
  async function load(id, value) {
    const info = get('#slot' + id + ' .info')
    await new Promise((resolve) => {
      const observer = new window.MutationObserver(() => {
        if (info.textContent.includes('正在读取')) return
        observer.disconnect()
        resolve()
      })
      observer.observe(info, { childList: true })
      select(id, typeof value === 'string' ? value : JSON.stringify(value))
    })
  }
  return { document, get, load, select }
}

// Use the actual projection without executing a model. Both modes here are fixtures.
const service = new EvaluationService(async ({ id }) => ({
  phase: id === 'missing' ? 'help' : 'done',
  actions: ['read_source', id === 'missing' ? 'help' : 'finish'],
  result: id === 'missing' ? '请确认开馆日期。' : '周三开馆。',
  reviewed: false, calls: 2, inputTokens: 60, outputTokens: 15, unknownUsage: 0,
  estimatedMicros: id === 'review' ? null : 90, durationMs: 56,
}))
const baseline = () => service.run({ mode: 'controlled', selection: 'all', maxMicros: null })

test('M87 报告工作台 · 两份报告按场景对照，区分缺测、费用未知与主动求助', async (t) => {
  const { get, document, load } = viewer(t)
  assert.equal(get('[src],link,a,form'), null)
  assert.match(get('meta[http-equiv]').content, /default-src 'none'/)
  assert.equal(get('table'), null)
  await load('A', await baseline())
  await load('B', await service.run({
    mode: 'live', selection: 'missing', routeId: 'e'.repeat(16), maxMicros: 100,
  }))
  assert.match(get('#slotA').textContent, /通过 2 \/ 3/)
  assert.match(get('#slotB').textContent, /真实请求/)
  const tables = document.querySelectorAll('table')
  assert.equal(tables.length, 3)
  assert.deepEqual([...tables[0].querySelectorAll('tbody tr:first-child td')].map(x => x.textContent),
    ['通过', '未评测'])
  assert.match(tables[1].textContent, /查阅材料 → 求助/)
  assert.match(tables[1].textContent, /\$0\.000090/)
  assert.match(tables[2].textContent, /无有效复核回信/)
  assert.match(tables[2].textContent, /未知/)
  assert.doesNotMatch(document.body.textContent, /private-name|周三开馆。/)
  get('#slotA button').click()
  assert.equal(document.activeElement, get('#slotA input'))
  assert.equal(document.querySelectorAll('table').length, 1)
  assert.equal(get('caption').textContent, '日期缺失')
})

test('M87 报告工作台 · 无效文件替换旧结果，拒绝篡改、陌生字段与超限输入', async (t) => {
  const { get, document, load } = viewer(t)
  const report = await baseline()
  await load('A', report)
  assert.ok(get('table'))
  for (const value of [
    '{', 'x'.repeat(65537), { ...report, version: 2 }, { ...report, mode: 'dry-run' },
    { ...report, summary: { ...report.summary, calls: 999 } },
    { ...report, reports: [report.reports[0], ...report.reports.slice(0, 2)] },
    { ...report, reports: [{ ...report.reports[0], actions: ['<img src=x>'] }, ...report.reports.slice(1)] },
    { ...report, secret: 'private-content' },
  ]) {
    await load('A', value)
    assert.ok(get('#slotA .error'))
    assert.equal(get('table'), null)
    assert.equal(get('img'), null)
    assert.doesNotMatch(document.body.textContent, /private-name|private-content/)
  }
})

test('M87 报告工作台 · 清除操作使仍在读取的文件失效', async (t) => {
  const { get, select, load } = viewer(t)
  const report = await baseline()
  select('A', JSON.stringify(report))
  get('#slotA button').click()
  await load('B', report)
  assert.match(get('#slotA').textContent, /已清除/)
  assert.equal(get('table thead tr').cells.length, 2)
})

test('M87 报告工作台 · 逐笔时间、Token 和预估费用可核对，缺值保留未知', async (t) => {
  const { load, get } = viewer(t)
  const report = await baseline()
  const row = report.reports[0]
  const at = Date.UTC(2026, 11, 19, 1, 23, 45)
  const first = { at, inputTokens: 20, outputTokens: 5, estimatedMicros: 30 }
  const second = { at: at + 1, inputTokens: 40, outputTokens: 10, estimatedMicros: 60 }
  row.receipts = [first, second]
  report.reports[2].receipts = [first, { ...second, outputTokens: null, estimatedMicros: null }]
  await load('A', report)
  const details = get('details')
  assert.match(details.textContent, /查看 2 笔调用/)
  assert.equal(details.querySelectorAll('li').length, 2)
  assert.equal(details.querySelector('time').dateTime, new Date(at).toISOString())
  assert.match(details.textContent, /20 \/ 5/)
  assert.match(details.textContent, /\$0\.000060/)
  assert.match(get('table:last-child details').textContent, /40 \/ 未知/)
  assert.match(get('table:last-child details').textContent, /预估费用\s+未知/)
  assert.match(get('table:nth-child(2)').textContent, /未提供明细/)
  for (const receipts of [
    [first], [first, first], [{ ...first, at: -1 }, second],
    [{ ...first, text: 'private-content' }, second], [{ ...first, outputTokens: '5' }, second],
  ]) {
    row.receipts = receipts
    await load('A', report)
    assert.ok(get('#slotA .error'))
    assert.equal(get('details'), null)
  }
})
