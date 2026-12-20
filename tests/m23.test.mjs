import { pendingWork } from './office-work.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { JSDOM, VirtualConsole } from 'jsdom'
import { load } from './load.mjs'

const [model, m] = await Promise.all([load('shared/domain/office/model.ts'), load('shared/domain/collaboration/partnerships.ts')])
const at = 1800000000000
const offer = { amount: '82.31', due: '周五下班前' }
const material = { ...m.sampleSource, minutes: 1 }
const accept = { kind: 'accept' }
const manual = { mode: 'manual', body: '删去未授权引语，配图由阿禾核对。' }
function start(sign = true) {
  const c = model.makeCompany('客户', true)
  const p = model.makeCompany('承接', true)
  const id = m.postRequest(c, p, m.sampleRequest, at)
  if (sign) {
    m.quote(p, c, id, offer, at)
    m.sign(c, p, id, at)
  }
  return { c, p, id, worker: p.staff[0].id }
}
const top = (c) => c.m23.orders[0]

test('M23 binds both roles and the quote amount, disallows replay and same-name impersonation', () => {
  const { c, p, id } = start(false)
  const other = model.makeCompany(p.name, true)
  assert.throws(() => m.postRequest(c, c, m.sampleRequest, at))
  assert.throws(() => m.postRequest(c, p, m.sampleRequest, at, id))
  assert.throws(() => m.quote(c, p, id, offer, at))
  assert.throws(() => m.sign(c, p, id, at))
  other.m23 = structuredClone(p.m23)
  assert.throws(() => m.quote(other, c, id, offer, at))
  for (const amount of ['0', '-0.12', '1000000.01', '12.001', '1e9', 'NaN', '2abc']) {
    assert.throws(() => m.quote(p, c, id, { ...offer, amount }, at))
  }
  m.quote(p, c, id, offer, at)
  assert.equal(top(c).offer.cents, 8231)
  assert.throws(() => m.quote(p, c, id, { amount: '10', due: '次日' }, at))
  assert.throws(() => m.sign(p, c, id, at))
  assert.throws(() => m.grantSource(c, p, id, material, at))
  top(p).offer.cents = 1
  assert.equal(top(c).offer.cents, 8231)
  assert.throws(() => m.sign(c, p, id, at))
  top(p).offer.cents = 8231
  m.sign(c, p, id, at)
  assert.throws(() => m.sign(c, p, id, at))
  assert.throws(() => m.closeRequest(c, p, id, at))
  assert.equal(m.phase(top(c)), 'active')
  for (const decline of [true, false]) {
    const x = start(false)
    m.closeRequest(decline ? x.p : x.c, decline ? x.c : x.p, x.id, at)
    assert.equal(m.phase(top(x.c)), 'closed')
    assert.throws(() => m.quote(x.p, x.c, x.id, offer, at))
  }
})

test('M23 private source stays client-side, temporary previews require a fresh order-scoped grant and active staff', () => {
  const { c, p, id, worker } = start()
  const hidden = 'only-client-secret'
  c.events.push({ time: at, text: hidden })
  const grant = m.grantSource(c, p, id, material, at)
  const second = m.postRequest(c, p, { title: '独立合同', brief: '不同资料' }, at)
  m.quote(p, c, second, offer, at)
  m.sign(c, p, second, at)
  const other = m.grantSource(c, p, second, { ...material, text: hidden }, at)
  assert.throws(() => m.preview(p, c, id, worker, other, at))
  assert.throws(() => m.preview(p, c, id, c.staff[0].id, grant, at))
  assert.throws(() => m.preview(p, c, id, worker, grant, at - 1))
  assert.throws(() => m.grantSource(c, p, id, material, at))
  const preview = m.preview(p, c, id, worker, grant, at + 10)
  assert.match(preview, /风险 · 第 3 行/)
  assert.doesNotMatch(preview, /only-client-secret/)
  assert.doesNotMatch(JSON.stringify(p), /only-client-secret|客户引语尚未获书面授权/)
  assert.equal(p.m23.sources.length, 0)
  const draft = { mode: 'extract', worker, grant, note: '' }
  p.staff[0].agent = { model: null, system: '', tools: [] }
  assert.throws(() => m.deliver(p, c, id, 1, draft, at + 10))
  delete p.staff[0].agent
  const s = p.staff.shift()
  assert.throws(() => m.deliver(p, c, id, 1, draft, at + 10))
  p.staff.unshift(s)
  model.addTask(p, worker, '忙碌任务', at)
  pendingWork(p.tasks[0])
  assert.throws(() => m.preview(p, c, id, worker, grant, at + 10))
  p.tasks = []
  m.revokeSource(c, p, id, grant, at + 100)
  assert.equal(c.m23.sources.length, 1)
  assert.equal(c.m23.sources[0].order, second)
  assert.throws(() => m.preview(p, c, id, worker, grant, at + 101))
  assert.throws(() => m.deliver(p, c, id, 1, draft, at + 101))
  assert.throws(() => m.revokeSource(c, p, id, grant, at + 101))
  assert.ok(m.validM23(c.m23, c) && m.validM23(p.m23, p))
})

test('M23 expiry is exclusive, changing the grant invalidates an earlier preview, independent manual submissions still work', () => {
  const { c, p, id, worker } = start()
  for (const minutes of [0, 1.5, 10081, Infinity])
    assert.throws(() => m.grantSource(c, p, id, { ...material, minutes }, at))
  const grant = m.grantSource(c, p, id, material, at)
  m.preview(p, c, id, worker, grant, at + 59999)
  const draft = { mode: 'extract', worker, grant, note: '' }
  assert.throws(() => m.preview(p, c, id, worker, grant, at + 60000))
  assert.throws(() => m.deliver(p, c, id, 1, draft, at + 60001))
  const newer = m.grantSource(c, p, id, { ...material, text: '更新后的资料。' }, at + 60001)
  assert.notEqual(newer, grant)
  assert.equal(c.m23.sources.length, 1)
  assert.throws(() => m.deliver(p, c, id, 1, draft, at + 60002))
  assert.throws(() => m.revokeSource(c, p, id, grant, at + 60002))
  m.deliver(p, c, id, 1, manual, at + 120002)
  assert.equal(top(c).versions[0].body, manual.body)
})

test('M23 immutable versions, return reasons, acceptance at most once and no implicit money or task changes', () => {
  const { c, p, id, worker } = start()
  const grant = m.grantSource(c, p, id, material, at)
  const draft = { mode: 'extract', worker, grant, note: '仅供核对。' }
  const first = m.preview(p, c, id, worker, grant, at)
  m.deliver(p, c, id, 1, draft, at)
  assert.equal(top(c).versions[0].body, first + '\n\n补充说明\n仅供核对。')
  assert.throws(() => m.deliver(p, c, id, 1, draft, at))
  assert.throws(() => m.review(p, c, id, 1, accept, at))
  assert.throws(() => m.review(c, p, id, 1, { kind: 'revise', note: '  ' }, at))
  m.review(c, p, id, 1, { kind: 'revise', note: '补充配图信息' }, at)
  assert.throws(() => m.review(c, p, id, 1, accept, at))
  assert.throws(() => m.deliver(p, c, id, 1, manual, at))
  m.deliver(p, c, id, 2, manual, at)
  assert.throws(() => m.review(c, p, id, 1, accept, at))
  m.review(c, p, id, 2, accept, at)
  assert.throws(() => m.review(c, p, id, 2, accept, at))
  assert.throws(() => m.deliver(p, c, id, 3, manual, at))
  assert.throws(() => m.preview(p, c, id, worker, grant, at))
  assert.deepEqual(c.m23, p.m23)
  assert.notEqual(top(c), top(p))
  for (const team of [c, p]) {
    assert.equal(m.phase(top(team)), 'done')
    assert.equal(team.m23.sources.length, 0)
    assert.equal(top(team).permission, undefined)
    assert.equal(team.m19, undefined)
    assert.equal(team.tasks.length, 0)
    assert.ok(m.validM23(team.m23, team))
    assert.equal(top(team).versions[0].change.note, '补充配图信息')
    assert.equal(top(team).versions[1].body, manual.body)
  }
  const receipt = m.contractText(top(c), c.name, p.name)
  assert.match(receipt, /验收通过 v2/)
  assert.match(receipt, /补充配图信息/)
  assert.match(receipt, /USD 82.31/)
})

test('M23 snapshots omit grants and ledger, import strips forged live links, malformed data is rejected', () => {
  const { c, p, id } = start()
  m.grantSource(c, p, id, material, at)
  assert.ok(m.validM23(c.m23, c))
  const raw = model.backup(c)
  assert.doesNotMatch(raw, /首发排期|客户引语尚未获书面授权|首发校对与上线核查|"m23"/)
  const format = { format: 'consors-company', version: 1, company: c }
  const copy = model.restore(JSON.stringify(format), [c])
  assert.equal(copy.m23, undefined)
  assert.notEqual(c.id, copy.id)
  assert.equal(m.validM23(c.m23, p), false)
  for (const data of [
    null,
    {},
    p.m23,
    { orders: [null], sources: [] },
    { ...c.m23, extra: 'x' },
    { orders: [top(c), top(c)], sources: c.m23.sources },
    ...[
      { offer: { cents: 0, due: '周四', at } },
      { accepted: at },
      { trail: [] },
      { signed: at - 1 },
      { permission: { ...top(c).permission, end: at } },
      { raw: 'secret' },
      { versions: [null] },
    ].map((x) => ({ orders: [{ ...top(c), ...x }], sources: c.m23.sources })),
  ]) {
    assert.equal(m.validM23(data, c), false)
    assert.throws(() =>
      model.restore(JSON.stringify({ ...format, company: { ...c, m23: data } }), []),
    )
  }
})

test('M23 panel runs both sides through a real local excerpt, revision, handoff and contract download', async (t) => {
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
  w.URL.createObjectURL = () => 'blob:contract'
  w.HTMLAnchorElement.prototype.click = function () {
    w.filename = this.download
  }
  const js = await build({
    stdin: {
      loader: 'tsx',
      resolveDir: process.cwd(),
      contents: `
        import {createRoot} from 'react-dom/client'
        import {useState} from 'react'
        import Panel from './frontend/modules/collaboration/views/PartnershipsPanel'
        import {makeCompany} from './shared/domain/office/model'
        function Host(){
          const [companies,save]=useState(()=>[makeCompany('委托方',true)])
          const [active,visit]=useState(companies[0].id)
          const [seed,carry]=useState()
          const c=companies.find(x=>x.id===active)
          window.all=companies
          return <Panel key={active} c={c} seed={seed}
            partners={companies.filter(p=>p!==c).map(({id,name})=>({id,name}))}
            exchange={(id,fn)=>{const copy=structuredClone(companies);fn(copy.find(x=>x.id===active),copy.find(x=>x.id===id));save(copy);return true}}
            createPartner={name=>{const p=makeCompany(name,true);save([...companies,p]);return p.id}}
            share={(...args)=>window.shared=args}
            visitCompany={(id,mod,nextSeed)=>{carry(nextSeed);visit(id)}}/>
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
  const btn = (name) => [...d.querySelectorAll('button')].find((b) => b.textContent.trim() === name)
  const click = async (name) => {
    const b = btn(name)
    assert.ok(b && !b.disabled, name + ' · ' + d.body.textContent)
    b.click()
    await wait()
  }
  const enter = async (value, selector = 'textarea') => {
    const field = d.querySelector(selector)
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value').set.call(field, value)
    field.dispatchEvent(new w.Event('input', { bubbles: true }))
    await wait()
  }
  await wait()
  await enter('承接工作室', '#m23-new')
  await click('新建合作公司')
  async function request() {
    await enter(m.sampleRequest.title, '[aria-label="委托项目名称"]')
    await enter(m.sampleRequest.brief)
    await click('发送需求')
  }
  await request()
  for (const name of ['切到合作公司', '提交报价', '切到合作公司', '确认签约']) await click(name)
  await enter(m.sampleSource.text, '[aria-label="委托原文"]')
  for (const name of ['授权资料', '切到合作公司', '按行摘录']) await click(name)
  assert.match(d.body.textContent, /风险 · 第 3 行/)
  assert.doesNotMatch(JSON.stringify(w.all[1]), /客户引语尚未获书面授权/)
  await click('提交交付')
  await click('切到合作公司')
  assert.equal(btn('送到知识库'), undefined)
  await enter('配图内容再核对')
  await click('退回修改')
  await click('切到合作公司')
  await enter('更新后的验收正文')
  await click('按行摘录')
  const actual = w.Date.now
  w.Date.now = () => actual() + 3600001
  w.dispatchEvent(new w.Event('focus'))
  await wait()
  assert.match(d.body.textContent, /资料已过期/)
  assert.equal(d.querySelector('.m23-grant'), null)
  assert.equal(d.querySelector('textarea').value, '更新后的验收正文')
  await click('提交交付')
  await click('切到合作公司')
  await click('验收通过')
  await click('送到知识库')
  assert.deepEqual([...w.shared], [15, m.sampleRequest.title, '更新后的验收正文'])
  await click('转到专业办公')
  assert.equal(w.shared[0], 18)
  await click('下载合同与版本')
  assert.match(w.filename, /合同-.*\.md$/)
  assert.equal(top(w.all[0]).versions.length, 2)
  assert.equal(w.all[0].m23.sources.length, 0)
  const first = top(w.all[0]).id
  await click('发起新委托')
  await request()
  assert.notEqual(top(w.all[0]).id, first)
  const select = d.querySelector('[aria-label="选择外包工作单"]')
  select.value = first
  select.dispatchEvent(new w.Event('change', { bubbles: true }))
  await wait()
  await click('切到合作公司')
  assert.equal(d.querySelector('[aria-label="选择外包工作单"]').value, first)
  assert.equal(btn('提交报价'), undefined)
  assert.ok(btn('送到知识库'))
  assert.deepEqual(errors, [])
})
