import { test } from 'node:test'
import assert from 'node:assert/strict'
import { load } from './load.mjs'
import { build } from 'esbuild'
import { JSDOM, VirtualConsole } from 'jsdom'

const [m, f] = await Promise.all([load('shared/domain/office/model.ts'), load('shared/domain/organization/finance.ts')])
const company = () => m.makeCompany('经营工作室', true)
const day = '2026-12-17'
const now = new Date(2026, 11, 17, 12).getTime()
const draft = { kind: 'income', amount: 100000000, day, target: '', note: '稿费' }
const add = (c, data = {}) => f.record(c, { ...draft, ...data }, true, now)
const ledger = (c) => {
  add(c)
  add(c, { kind: 'expense', amount: 40000000, note: '设计费' })
}

test('M19 money requires explicit confirmation, microdollar precision and valid links', () => {
  const c = company()
  assert.equal(f.amountOf('0.000001'), 1)
  assert.equal(f.amountOf('3.25'), 3250000)
  assert.equal(f.amountOf('1000000'), 1e12)
  for (const s of ['0', '-1', '0.0000001', '2.01E4', '1000001', 'Infinity', '1..2'])
    assert.equal(f.amountOf(s), 0)
  assert.throws(() => f.record(c, draft, false, now), /确认/)
  for (const item of [
    { kind: 'invalid' },
    { amount: 1.5 },
    { amount: -1 },
    { amount: NaN },
    { note: ' ' },
    { day: '2026-02-30' },
    { day: '2026-12-18' },
    { target: 'bad' },
  ]) {
    assert.throws(() => add(c, item), /检查/)
  }
  assert.equal(c.m19, undefined)
  assert.equal(f.report(c, 'all', now).roi, null)
})

test('M19 confirmed income and costs, explicit void and backup produce the same historical ledger', () => {
  const c = company()
  ledger(c)
  const original = f.report(c, 'week', now)
  assert.equal(original.net, 60000000)
  assert.equal(original.roi, 1.5)
  const restored = m.restore(m.backup(c), [c])
  assert.notEqual(restored.id, c.id)
  assert.equal(f.report(restored, 'all', now).roi, 1.5)
  const id = restored.m19.entries[0].id
  f.voidEntry(restored, id, now)
  assert.throws(() => f.voidEntry(restored, id, now))
  const revised = f.report(restored, 'all', now)
  assert.equal(revised.entries.length, 2)
  assert.equal(revised.roi, null)
  assert.equal(revised.net, 100000000)
  assert.equal(f.report(c, 'all', now).roi, 1.5)
  for (const data of [
    null,
    { entries: [null] },
    { entries: [c.m19.entries[0], c.m19.entries[0]] },
    { entries: [{ ...c.m19.entries[0], voided: -1 }] },
    { entries: [{ ...c.m19.entries[0], amount: 1e14 }] },
    { entries: [{ ...c.m19.entries[0], input: 'test' }] },
  ]) {
    assert.equal(f.validM19(data, c), false)
    assert.throws(() => m.restore(m.backup({ ...c, m19: data }), []))
  }
})

test('M19 receipt date, unknown charges, estimates, actual zero and unreleased reservations', () => {
  const c = company(),
    owner = c.staff[0].id
  ledger(c)
  const common = {
    owner,
    called: now,
    target: 'meeting1',
    name: 'engine',
    usage: { input: 4, output: 8 },
  }
  c.m16 = { meetings: [{ id: 'meeting1', title: '发布会' }] }
  c.duty = {
    ledger: {
      jobs: [
        { ...common, id: 'A', actual: 1e6, estimate: 2e6 },
        { ...common, id: 'B', actual: 0, estimate: 1e6 },
        { ...common, id: 'C', estimate: 3e6 },
        { ...common, id: 'D', usage: { input: null, output: null }, reserveUSD: 8e6 },
        { ...common, id: 'E', called: undefined, reserved: true, reserveUSD: 4e6 },
        { ...common, id: 'F', called: now - 86400000 * 8, actual: 1e6 },
      ],
    },
  }
  const r = f.report(c, 'week', now)
  assert.equal(r.usage.length, 4)
  assert.equal(r.usage[0].title, '发布会')
  assert.equal(r.personnel[0].calls, 4)
  assert.equal(r.actual, 1e6)
  assert.equal(r.estimated, 3e6)
  assert.equal(r.estimatedCount, 1)
  assert.equal(r.totalCost, 44e6)
  assert.equal(r.unknown, 1)
  assert.equal(r.tokens, 36)
  assert.equal(r.missingTokens, 1)
  assert.equal(r.roi, null)
  assert.equal(r.net, null)
  c.duty.ledger.jobs[3].actual = 6e6
  assert.equal(f.report(c, 'today', now).roi, 1)
  assert.equal(f.report(c, 'month', now).totalCost, 51e6)
})

test('M19 day boundaries, project revisions, deduplicated team participation and no simulated work', () => {
  const c = company()
  const [sec, lead, editor, designer] = c.staff
  m.addTask(c, sec.id, '测试演示', now)
  const people = [editor, editor, designer].map((member) => ({ member }))
  const job = {
    id: 'j1',
    owner: lead.id,
    created: now - 5000,
    title: '团队交付',
    state: 'done',
    work: { finished: now, body: '正文', plan: { parts: people } },
  }
  c.tasks.push(job, { ...job, id: 'j2', created: now - 86400000 * 7 })
  c.m13 = {
    runs: [
      {
        id: 'j1',
        steps: [
          { who: lead.id, action: '退回第 1 项' },
          { who: editor.id, action: '交稿' },
        ],
      },
    ],
  }
  c.projects = [
    {
      id: 'p1',
      title: '首发',
      stage: 'review',
      created: now - 15000,
      members: { lead, editor, designer, sec },
      review: {
        versions: [
          { at: now, kind: 'initial' },
          { at: now, kind: 'edit' },
          { at: now, kind: 'revision' },
        ],
      },
    },
  ]
  add(c, { target: 'j1', day: '2026-12-11' })
  add(c, { target: 'p1', day: '2026-12-10' })
  const r = f.report(c, 'week', now)
  assert.equal(r.from, '2026-12-11')
  assert.equal(r.work.length, 2)
  assert.equal(r.passed, 1)
  assert.equal(r.waiting, 1)
  assert.equal(r.average, 10000)
  assert.equal(r.returnCount, 2)
  assert.equal(r.team, 2)
  assert.equal(r.personnel.find((s) => s.id === editor.id).jobs, 2)
  assert.equal(r.personnel.find((s) => s.id === sec.id).passed, 0)
  assert.equal(r.revenue, 100000000)
  assert.equal(f.report(c, 'month', now).revenue, 200000000)
})

test('M19 CSV escapes quoted cells, neutralizes formula prefixes, excludes bodies', () => {
  const c = company()
  c.staff[0].name = '@cmd'
  c.tasks = [
    {
      id: 't',
      title: ' -4+5',
      state: 'done',
      created: now,
      owner: c.staff[0].id,
      work: { body: '不要导出这行' },
    },
  ]
  add(c, { note: ' =SUM(1,2)"x"', target: 't' })
  const out = f.csv(f.report(c, 'all', now), '+company')
  assert.ok(out.startsWith('\uFEFF'))
  for (const text of ["'+company", "'@cmd", "' -4+5", '\'=SUM(1,2)""x""'])
    assert.ok(out.includes(text), text)
  assert.doesNotMatch(out, /不要导出这行/)
})

test('M19 panel confirms both kinds, renders ROI, exports, then voids a cost', async (t) => {
  const errors = []
  const dom = new JSDOM('<main></main>', {
    runScripts: 'outside-only',
    pretendToBeVisual: true,
    virtualConsole: new VirtualConsole().on('jsdomError', (e) => errors.push(e.message)),
  })
  t.after(() => dom.window.close())
  const w = dom.window,
    d = w.document
  Object.assign(w, { TextEncoder, TextDecoder, structuredClone })
  let download
  w.URL.createObjectURL = () => 'blob:local'
  w.HTMLAnchorElement.prototype.click = function () {
    download = this.download
  }
  const js = await build({
    stdin: {
      loader: 'tsx',
      resolveDir: process.cwd(),
      contents: `
    import { createRoot } from 'react-dom/client'
    import { useState } from 'react'
    import Panel from './frontend/modules/organization/views/FinancePanel'
    import { makeCompany } from './shared/domain/office/model'
    function Host(){
      const [c,save]=useState(()=>makeCompany('核算',true))
      return <Panel c={c} mutate={fn=>{const next=structuredClone(c);fn(next);save(next);return true}}/>
    }
    createRoot(document.querySelector('main')).render(<Host />)`,
    },
    bundle: true,
    write: false,
    format: 'iife',
    jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"production"' },
  })
  w.eval(js.outputFiles[0].text)
  const wait = () => new Promise((resolve) => setTimeout(resolve, 24))
  const button = (title) =>
    [...d.querySelectorAll('button')].find((b) => b.textContent.trim() === title)
  const click = async (el) => {
    assert.ok(el && !el.disabled, d.body.textContent)
    el.click()
    await wait()
  }
  const input = async (field, value) => {
    Object.getOwnPropertyDescriptor(w.HTMLInputElement.prototype, 'value').set.call(field, value)
    field.dispatchEvent(new w.Event('input', { bubbles: true }))
    await wait()
  }
  await wait()
  for (const [amount, note] of [
    ['100', '稿费'],
    ['40', '排版'],
  ]) {
    await click(button('登记收支'))
    if (amount === '40') {
      const kind = d.querySelector('form select')
      kind.value = 'expense'
      kind.dispatchEvent(new w.Event('change', { bubbles: true }))
      await wait()
    }
    await input(d.querySelector('input[inputmode]'), amount)
    await input(d.querySelector('input[maxlength="100"]'), note)
    assert.ok(button('确认记账').disabled)
    await click(d.querySelector('form input[type=checkbox]'))
    await click(button('确认记账'))
  }
  assert.match(d.querySelector('.m19-summary').textContent, /150%/)
  await click(button('导出 CSV'))
  assert.match(download, /经营分析.*\.csv$/)
  await click(button('作废'))
  await click(button('确认作废'))
  assert.doesNotMatch(d.querySelector('.m19-summary').textContent, /150%/)
  assert.match(d.body.textContent, /已作废/)
  assert.deepEqual(errors, [])
})
