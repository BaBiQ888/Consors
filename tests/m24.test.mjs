import { test } from 'node:test'
import assert from 'node:assert/strict'
import { load } from './load.mjs'
import { build } from 'esbuild'
import { JSDOM, VirtualConsole } from 'jsdom'

const [m, shop, tools, hr, finance] = await Promise.all(
  ['shared/domain/office/model.ts', 'shared/domain/organization/marketplace.ts', 'shared/domain/tools/skills.ts', 'shared/domain/office/talent.ts', 'shared/domain/organization/finance.ts'].map((k) => load(k)),
)
const make = () => m.makeCompany('沙盒工作室', true)
const dec = Date.parse('2026-12-31T15:59:59.999Z')
const jan = dec + 1
const buy = (c, key, now = dec, fields) =>
  shop.checkout(c, shop.quote(c, key, now), true, fields, now)
const bill = (c, now = dec) => shop.statement(c, shop.cycle(now), now)
const info = { name: '鹿遥', seat: '', dept: '内容部', rating: 4 }

test('M24 month-end upgrades, deferred downgrades, renewal and cancellation never stack fees', () => {
  const c = make()
  assert.equal(shop.cycle(dec), '2026-12')
  assert.equal(shop.cycle(jan), '2027-01')
  assert.equal(bill(c).total, 0)
  assert.equal(buy(c, 'team').amount, 4000000)
  assert.equal(buy(c, 'studio').amount, 5000000)
  assert.equal(buy(c, 'team').amount, 0)
  assert.equal(bill(c).total, 9000000)
  assert.equal(bill(c, jan).total, 4000000)
  assert.equal(buy(c, 'studio').amount, 0)
  assert.equal(bill(c, jan).total, 9000000)
  assert.equal(buy(c, 'basic', jan).amount, 0)
  assert.equal(bill(c, jan).total, 9000000)
  assert.equal(bill(c, Date.parse('2027-02-01T00:00:00+08:00')).total, 0)
  assert.equal(shop.statement(c, '2026-12', jan).renewal, 'studio')
  assert.equal(shop.statement(c, '2026-12', jan).total, 9000000)
  assert.throws(() => shop.statement(c, '2027-02', jan), /账期/)
  assert.equal(shop.validM24(c.m24, c), true)
  assert.equal(c.m19, undefined)
})

test('M24 confirmation binds to company, price, current quote, clock and calendar month', () => {
  const c = make(),
    q = shop.quote(c, 'team', dec),
    stale = shop.quote(c, 'intake', dec)
  assert.throws(() => shop.checkout(c, q, false, undefined, dec), /确认/)
  assert.throws(() => shop.checkout(make(), q, true, undefined, dec), /重新核对/)
  assert.throws(() => shop.checkout(c, q, true, undefined, jan), /重新核对/)
  assert.throws(() => shop.checkout(c, { ...q, amount: 0 }, true, undefined, dec), /重新核对/)
  assert.throws(() => shop.quote(c, '__proto__', dec), /商品/)
  assert.equal(c.m24, undefined)
  shop.checkout(c, q, true, undefined, dec)
  assert.throws(() => shop.checkout(c, q, true, undefined, dec), /已选定/)
  assert.throws(() => shop.checkout(c, stale, true, undefined, dec), /重新核对/)
  assert.throws(() => shop.quote(c, 'studio', dec - 1), /时钟/)
  assert.equal(c.m24.events.length, 1)
  assert.equal(c.m14, undefined)
})

test('M24 only issued calls count, with exact overage and independent provider reconciliation', () => {
  const c = make()
  assert.equal(bill(c).ledger, false)
  const common = {
    name: '本机测试',
    owner: c.staff[0].id,
    called: dec,
    usage: { input: 1, output: 2 },
  }
  c.duty = {
    ledger: {
      jobs: [
        ...Array.from({ length: 9 }, (_, i) => ({
          ...common,
          id: 'actual' + i,
          actual: i * 10,
          estimate: 50000,
        })),
        { ...common, id: 'unpriced' },
        { ...common, id: 'unknown', reserveUSD: 50000 },
        { ...common, id: 'estimate', estimate: 200 },
        { ...common, id: 'reserved', called: undefined, reserved: true },
        { ...common, id: 'future', called: jan, actual: 1000 },
      ],
    },
  }
  const before = structuredClone(c.duty)
  const b = bill(c)
  assert.equal(b.calls.length, 12)
  assert.equal(b.actual, 360)
  assert.equal(b.estimated, 200)
  assert.equal(b.unknown, 2)
  assert.deepEqual(b.usage, { excess: 2, amount: 200000, subtotal: 200000 })
  assert.equal(b.total, 200000)
  assert.equal(bill(c, jan).calls.length, 1)
  assert.equal(bill(c, jan).total, 0)
  buy(c, 'team')
  assert.equal(bill(c).total, 4000000)
  assert.equal(shop.usageCost('team', 101).subtotal, 4060000)
  assert.equal(shop.usageCost('studio', 300).amount, 0)
  assert.equal(shop.usageCost('studio', 301).amount, 30000)
  assert.deepEqual(c.duty, before)
  assert.equal(finance.report(c, 'all', dec).totalCost, 560)
})

test('M24 employee license hires through M17, releases on departure and keeps archived attribution', () => {
  const c = make()
  assert.throws(() => buy(c, 'growth', dec, { ...info, name: c.staff[0].name }), /同名/)
  assert.throws(() => buy(c, 'growth', dec, { ...info, seat: c.staff[0].seat }), /工位/)
  assert.equal(c.m24, undefined)
  const order = buy(c, 'growth', dec, info)
  const e = c.staff.find((s) => s.id === order.staff)
  assert.equal(c.staff.length, 5)
  assert.equal(e.persona, 'inventive')
  assert.equal(e.agent.model, null)
  assert.deepEqual(e.agent.tools, ['build_brief', 'cite_lines'])
  assert.throws(() => buy(c, 'growth', dec, info), /入职/)
  hr.depart(c, e.id, 'suspend', '')
  assert.throws(() => buy(c, 'growth', dec, info), /停用/)
  hr.reactivate(c, e.id, e.seat)
  hr.depart(c, e.id, 'resign', '')
  const reused = buy(c, 'growth', dec, { ...info, seat: e.seat })
  assert.equal(reused.amount, 0)
  assert.notEqual(reused.staff, e.id)
  assert.equal(bill(c).total, 2000000)
  const clone = m.restore(m.backup(c), [c])
  assert.deepEqual(clone.m24, c.m24)
  assert.equal(clone.m17.departed[0].id, order.staff)
  const blank = m.makeCompany('新公司', false)
  buy(blank, 'delivery', dec, { ...info, dept: '总经办', seat: 'D1' })
  assert.equal(blank.staff[0].seat, 'D1')
})

test('M24 only expands a full office with consent and a successful hire', () => {
  const c = make()
  buy(c, 'growth', dec, info)
  const second = { ...info, name: '柏舟' }
  const before = structuredClone(c)
  assert.throws(() => buy(c, 'delivery', dec, second), /空间不足/)
  assert.throws(() => buy(c, 'delivery', dec, { ...info, expand: true }), /同名/)
  assert.deepEqual(c, before)
  const result = buy(c, 'delivery', dec, { ...second, expand: true })
  assert.equal(c.layout.expanded, true)
  assert.equal(c.staff.at(-1).id, result.staff)
  assert.equal(c.items.at(-1).id, c.staff.at(-1).seat)
  assert.equal(c.m24.events.length, 2)
  assert.deepEqual(m.restore(m.backup(c), []).layout, c.layout)
  assert.throws(() => buy(c, 'research', dec, { ...info, name: '壹', expand: true }), /扩建状态/)
})

test('M24 prebuilt growth office accepts the new hire without expanding or affecting the partner', async () => {
  const [studio, partner] = await (await load('frontend/modules/organization/application/expansion.ts')).samplePair()
  const original = structuredClone(partner)
  const seat = hr.freeSeats(studio)[0].id
  buy(studio, 'team')
  buy(studio, 'basic')
  buy(studio, 'growth', dec, { ...info, seat, dept: studio.depts[0] })
  buy(studio, 'intake')
  assert.equal(studio.staff.at(-1).seat, seat)
  assert.deepEqual(partner, original)
  const restored = m.restore(m.backup(studio), [studio, partner])
  assert.equal(bill(restored).total, 6750000)
  assert.equal(finance.report(restored, 'all').net, 30000000)
})

test('M24 skills install without grants, require M14 authorization, and reinstall at zero', () => {
  const c = make(),
    owner = c.staff[0].id
  const id = shop.skillId('intake')
  const q = shop.quote(c, 'intake', dec)
  shop.checkout(c, q, true, undefined, dec)
  assert.throws(() => shop.checkout(c, q, true, undefined, dec), /已安装/)
  assert.equal(c.m14.installed.length, 1)
  assert.throws(() => tools.authorize(c, owner, id), /授权/)
  tools.setGrant(c, id, owner, true)
  const skill = tools.authorize(c, owner, id)
  assert.match(tools.fillSkill(skill.body, '试用输入'), /试用输入/)
  const copy = m.restore(m.backup(c), [c])
  assert.throws(() => tools.authorize(copy, owner, id), /授权/)
  tools.uninstall(c, id)
  assert.equal(buy(c, 'intake').amount, 0)
  assert.throws(() => tools.authorize(c, owner, id), /授权/)
  assert.equal(bill(c).purchases, 750000)
  assert.equal(make().m14, undefined)
})

test('M24 backup rejects invalid prices, unknown or duplicate references, order and private fields', () => {
  const c = make()
  buy(c, 'team')
  buy(c, 'audit')
  buy(c, 'quality', jan, info)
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

test('M24 CSV differentiates invoices, neutralizes formulas, and omits prompts and delivery bodies', () => {
  const c = make()
  buy(c, 'studio')
  buy(c, 'intake')
  c.staff[0].name = '=2+3'
  c.duty = {
    ledger: {
      jobs: [
        { id: 'testjob', called: dec, owner: c.staff[0].id, name: '@模型"X"', prompt: '秘密内容' },
      ],
    },
  }
  const text = shop.billCsv(bill(c), '+公司')
  assert.ok(text.startsWith('\uFEFF'))
  for (const value of [
    "'+公司",
    "'=2+3",
    '\'@模型""X""',
    '9.750000',
    '未知',
    'testjob',
    '模拟套餐',
  ])
    assert.ok(text.includes(value), value)
  assert.doesNotMatch(text, /秘密内容|{{input}}/)
})

test('M24 panel supports forecast, review, plan changes, hiring, installing and CSV', async (t) => {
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
  let file = ''
  w.URL.createObjectURL = () => 'blob:local'
  w.HTMLAnchorElement.prototype.click = function () {
    file = this.download
  }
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
        const [c,save]=useState(()=>makeCompany('计费',true))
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
  const field = d.querySelector('[aria-label="试算请求次数"]')
  Object.getOwnPropertyDescriptor(w.HTMLInputElement.prototype, 'value').set.call(field, '101')
  field.dispatchEvent(new w.Event('input', { bubbles: true }))
  await wait()
  assert.match(d.body.textContent, /\$4\.06/)
  assert.equal(w.company.m24, undefined)
  await click('升级到团队版')
  await click('返回')
  assert.equal(w.company.m24, undefined)
  await click('升级到团队版')
  await click('确认变更')
  await click('取消订阅')
  await click('确认变更')
  assert.match(d.body.textContent, /下月 基础版/)
  await click('员工市场')
  await click('查看并录用')
  await click('确认入职')
  assert.equal(w.company.staff.length, 5)
  await click('技能市场')
  await click('预览并安装')
  await click('确认安装')
  assert.equal(w.company.m14.installed[0].owners.length, 0)
  await click('账单明细')
  assert.match(d.body.textContent, /\$6\.75/)
  await click('上月')
  assert.doesNotMatch(d.body.textContent, /\$6\.75/)
  await click('下月')
  assert.match(d.body.textContent, /\$6\.75/)
  await click('导出账单 CSV')
  assert.match(file, /模拟账单_\d{4}-\d\d\.csv/)
  assert.deepEqual(errors, [])
})
