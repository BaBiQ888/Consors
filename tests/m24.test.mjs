import { test } from 'node:test'
import assert from 'node:assert/strict'
import { load } from './load.mjs'
import { build } from 'esbuild'
import { JSDOM, VirtualConsole } from 'jsdom'

const [m, shop, tools, hr, finance] = await Promise.all(
  ['shared/domain/office/model.ts', 'shared/domain/organization/marketplace.ts', 'shared/domain/tools/skills.ts', 'shared/domain/office/talent.ts', 'shared/domain/organization/finance.ts'].map((k) => load(k)),
)
const make = () => m.makeCompany('本机工作室', true)
const dec = Date.parse('2026-12-31T15:59:59.999Z')
const jan = dec + 1
const apply = (c, key, fields) => shop.reviewTemplate(c, key).apply(c, true, fields)
const info = { name: '鹿遥', seat: '', dept: '内容部', rating: 4 }

test('M24 validates legacy events across months without renewing or charging', () => {
  const c = make()
  c.m24 = {
    version: 1,
    events: [
      { id: 'a', at: dec, key: 'team', amount: 4000000, staff: '' },
      { id: 'b', at: dec, key: 'studio', amount: 5000000, staff: '' },
      { id: 'c', at: dec, key: 'team', amount: 0, staff: '' },
      { id: 'd', at: jan, key: 'studio', amount: 5000000, staff: '' },
      { id: 'e', at: jan, key: 'basic', amount: 0, staff: '' },
      { id: 'f', at: jan, key: 'intake', amount: 750000, staff: '' },
      { id: 'g', at: jan, key: 'intake', amount: 0, staff: '' },
    ],
  }
  const old = structuredClone(c.m24)
  const copy = m.restore(m.backup(c), [])
  assert.deepEqual(copy.m24, old)
  assert.deepEqual(shop.priorTemplates(copy).map((row) => row.id), ['f', 'g'])
  assert.ok(shop.priorTemplates(copy).every((row) => !('amount' in row)))
  for (const key of ['basic', 'team', 'studio', 'constructor', '__proto__'])
    assert.throws(() => shop.reviewTemplate(copy, key), /模板/)
  apply(copy, 'intake')
  apply(copy, 'growth', info)
  assert.deepEqual(copy.m24, old)
  assert.equal(copy.m19, undefined)
  assert.equal(copy.duty, undefined)
  assert.deepEqual(m.restore(m.backup(copy), []).m24, old)
})

test('M24 requires explicit confirmation once in the original company', () => {
  const c = make()
  const review = shop.reviewTemplate(c, 'intake')
  const stale = shop.reviewTemplate(c, 'intake')
  assert.throws(() => review.apply(c, false), /确认/)
  assert.throws(() => review.apply(make(), true), /公司/)
  assert.equal(c.m14, undefined)
  review.apply(c, true)
  assert.throws(() => stale.apply(c, true), /已安装/)
  tools.uninstall(c, shop.skillId('intake'))
  assert.throws(() => review.apply(c, true), /重新核对/)
  assert.equal(c.m14.installed.length, 0)
  assert.equal(c.m24, undefined)
})

test('M24 template actions do not inspect or change real model receipts or charges', () => {
  const c = make()
  c.duty = {
    ledger: {
      jobs: [
        { called: dec, owner: c.staff[0].id, name: 'test', id: 'issued', actual: 360 },
        { called: dec, owner: c.staff[0].id, name: 'test', id: 'estimated', estimate: 200 },
        { owner: c.staff[0].id, name: 'test', id: 'reserved', reserved: true },
      ],
    },
  }
  const before = structuredClone(c.duty)
  apply(c, 'intake')
  apply(c, 'growth', info)
  assert.equal(c.m24, undefined)
  assert.deepEqual(c.duty, before)
  assert.equal(finance.report(c, 'all', dec).totalCost, 560)
  assert.doesNotMatch(c.events.map((e) => e.text).join(' '), /订阅|订单|模拟|\$/)
})

test('M24 hires through M17, releases on departure and keeps archived attribution', () => {
  const c = make()
  assert.throws(() => apply(c, 'growth', { ...info, name: c.staff[0].name }), /同名/)
  assert.throws(() => apply(c, 'growth', { ...info, seat: c.staff[0].seat }), /工位/)
  const id = apply(c, 'growth', info)
  const e = c.staff.find((s) => s.id === id)
  assert.equal(c.staff.length, 5)
  assert.equal(e.persona, 'inventive')
  assert.equal(e.agent.model, null)
  assert.deepEqual(e.agent.tools, ['build_brief', 'cite_lines'])
  assert.throws(() => apply(c, 'growth', info), /入职/)
  hr.depart(c, e.id, 'suspend', '')
  assert.throws(() => apply(c, 'growth', info), /停用/)
  hr.reactivate(c, e.id, e.seat)
  hr.depart(c, e.id, 'resign', '')
  const reused = apply(c, 'growth', { ...info, seat: e.seat })
  assert.notEqual(reused, e.id)
  assert.equal(c.m24, undefined)
  const clone = m.restore(m.backup(c), [c])
  assert.deepEqual(clone.m17.records, c.m17.records)
  assert.equal(clone.m17.departed[0].id, id)
  const blank = m.makeCompany('新公司', false)
  apply(blank, 'delivery', { ...info, dept: '总经办', seat: 'D1' })
  assert.equal(blank.staff[0].seat, 'D1')
})

test('M24 only expands a full office with consent and a successful hire', () => {
  const c = make()
  apply(c, 'growth', info)
  const second = { ...info, name: '柏舟' }
  const before = structuredClone(c)
  assert.throws(() => apply(c, 'delivery', second), /空间不足/)
  assert.throws(() => apply(c, 'delivery', { ...info, expand: true }), /同名/)
  assert.deepEqual(c, before)
  const result = apply(c, 'delivery', { ...second, expand: true })
  assert.equal(c.layout.expanded, true)
  assert.equal(c.staff.at(-1).id, result)
  assert.equal(c.items.at(-1).id, c.staff.at(-1).seat)
  assert.equal(c.m24, undefined)
  assert.deepEqual(m.restore(m.backup(c), []).layout, c.layout)
  assert.throws(() => apply(c, 'research', { ...info, name: '壹', expand: true }), /扩建状态/)
})

test('M24 prebuilt growth office accepts the new hire without expanding or affecting the partner', async () => {
  const [studio, partner] = await (await load('frontend/modules/organization/application/expansion.ts')).samplePair()
  const original = structuredClone(partner)
  const seat = hr.freeSeats(studio)[0].id
  apply(studio, 'growth', { ...info, seat, dept: studio.depts[0] })
  apply(studio, 'intake')
  assert.equal(studio.staff.at(-1).seat, seat)
  assert.deepEqual(partner, original)
  const restored = m.restore(m.backup(studio), [studio, partner])
  assert.equal(restored.m24, undefined)
  assert.equal(finance.report(restored, 'all').net, 30000000)
})

test('M24 skills install without grants, require M14 authorization, and reinstall without grants', () => {
  const c = make(),
    owner = c.staff[0].id
  const id = shop.skillId('intake')
  apply(c, 'intake')
  assert.throws(() => apply(c, 'intake'), /已安装/)
  assert.equal(c.m14.installed.length, 1)
  assert.throws(() => tools.authorize(c, owner, id), /授权/)
  tools.setGrant(c, id, owner, true)
  const skill = tools.authorize(c, owner, id)
  assert.match(tools.fillSkill(skill.body, '试用输入'), /试用输入/)
  const copy = m.restore(m.backup(c), [c])
  assert.throws(() => tools.authorize(copy, owner, id), /授权/)
  tools.uninstall(c, id)
  apply(c, 'intake')
  assert.throws(() => tools.authorize(c, owner, id), /授权/)
  assert.equal(c.m24, undefined)
  assert.equal(make().m14, undefined)
})

test('M24 backup rejects invalid prices, unknown or duplicate references, order and private fields', () => {
  const c = make()
  const staff = apply(c, 'quality', info)
  c.m24 = {
    version: 1,
    events: [
      { id: 'a', at: dec, key: 'team', amount: 4000000, staff: '' },
      { id: 'b', at: dec, key: 'audit', amount: 1250000, staff: '' },
      { id: 'c', at: jan, key: 'quality', amount: 3000000, staff },
    ],
  }
  assert.equal(shop.validM24(c.m24, c), true)
  assert.equal(shop.availability(c, 'quality').active.id, staff)
  for (const manipulate of [
    (d) => (d.events[0].amount = 0),
    (d) => (d.events[1].amount = 0),
    (d) => (d.events[2].staff = 'missing'),
    (d) => (d.events[1].key = 'constructor'),
    (d) => (d.events[1].id = d.events[0].id),
    (d) => (d.events[2].secret = 'key'),
    (d) => (d.events[2].at = dec - 1),
    (d) => (d.version = 2),
    (d) => d.events.push({ ...d.events[2], id: 'copy', amount: 0 }),
  ]) {
    const data = structuredClone(c.m24)
    manipulate(data)
    assert.equal(shop.validM24(data, c), false)
    assert.throws(() => m.restore(m.backup({ ...c, m24: data }), []), /存档/)
  }
})

test('M24 panel removes offers and fake bills while preserving real actions and history', async (t) => {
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
  const js = await build({
    stdin: {
      loader: 'tsx',
      resolveDir: process.cwd(),
      contents: `
      import {createRoot} from 'react-dom/client'
      import {useState} from 'react'
      import Panel from './frontend/modules/organization/views/MarketplacePanel'
      import {makeCompany} from './shared/domain/office/model'
      function Host(){
        const [c,save]=useState(()=>({
          ...makeCompany('模板测试', true),
          m24: {version:1, events:[
            {id:'p', at:1, key:'team', amount:4000000, staff:''},
            {id:'s', at:2, key:'audit', amount:1250000, staff:''},
          ]},
        }))
        window.company=c
        return <Panel c={c} notify={s=>{throw Error(s)}} mutate={fn=>{const next=structuredClone(c);fn(next);save(next);return true}}/>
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
  const wait = () => new Promise((resolve) => setTimeout(resolve, 25))
  const click = async (name) => {
    const b = [...d.querySelectorAll('button')].find((b) => b.textContent.trim() === name)
    assert.ok(b && !b.disabled, name + d.body.textContent)
    b.click()
    await wait()
  }
  await wait()
  const history = structuredClone(w.company.m24)
  function noOffers() {
    assert.doesNotMatch(d.body.textContent, /试算|模拟|套餐|升级|订阅|月费|续订|购买|账单|USD|\$/)
    assert.equal(d.querySelector('[aria-label="试算请求次数"]'), null)
  }
  noOffers()
  await click('查看并录用')
  noOffers()
  await click('返回')
  assert.equal(w.company.staff.length, 4)
  await click('查看并录用')
  await click('确认入职')
  assert.equal(w.company.staff.length, 5)
  assert.match(d.body.textContent, /鹿遥 · 已入职/)
  await click('技能市场')
  noOffers()
  await click('预览并安装')
  noOffers()
  await click('确认安装')
  assert.equal(w.company.m14.installed[0].owners.length, 0)
  await click('使用记录')
  noOffers()
  assert.match(d.body.textContent, /需求澄清单未授权/)
  assert.match(d.body.textContent, /鹿遥 · 入职/)
  assert.match(d.body.textContent, /历史模板记录.*引语核对表/)
  assert.deepEqual(structuredClone(w.company.m24), history)
  assert.deepEqual(errors, [])
})
