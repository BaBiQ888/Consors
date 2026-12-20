import { pendingWork, readyForReview } from './office-work.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { JSDOM, VirtualConsole } from 'jsdom'
import { load } from './load.mjs'
const [m, hr, plan, people, kb, tools, docs] = await Promise.all(
  ['shared/domain/office/model.ts', 'shared/domain/office/talent.ts', 'shared/domain/employees/plan.ts', 'shared/domain/office/people.ts', 'shared/domain/knowledge/library.ts', 'shared/domain/tools/skills.ts', 'shared/domain/projects/documents.ts'].map((file) =>
    load(file),
  ),
)
const hire = (c, patch = {}) =>
  hr.hire(c, 0, {
    name: '初晴',
    role: '策划',
    dept: c.depts[0] || '总经办',
    boss: '',
    seat: '',
    rating: 4,
    ...patch,
  })
const career = () => m.makeCompany('编辑社', true)
const copy = (c) => m.restore(m.backup(c), [])

test('M17 面试、同题试岗按实际原文分配不同工作重点，支持空白公司及自动工位', () => {
  const results = hr.roster.map((p) => hr.trial(p.persona, '具体分工和风险', hr.sample))
  assert.equal(new Set(results.map((r) => r.first)).size, 4)
  assert.match(results[0].lines[0], /备选标题/)
  assert.match(results[1].lines[0], /负责/)
  assert.match(results[2].lines[0], /尚未/)
  assert.ok(results.every((r) => r.ms >= 0))
  assert.throws(() => hr.trial('careful', '', hr.sample))
  assert.throws(() => hr.trial('driver', '角色', ''))
  const c = m.makeCompany('空白', false)
  const key = hire(c, { seat: 'D1' })
  assert.equal(c.staff[0].id, key)
  assert.deepEqual(c.depts, ['总经办'])
  assert.equal(c.staff[0].agent.model, null)
  assert.throws(() => hire(c), /同名/)
  assert.throws(() => hire(c, { name: '新手', seat: 'D1' }), /不可用/)
  assert.equal(copy(c).staff.length, 1)
  const d = career()
  const id = hire(d)
  assert.equal(d.staff.find((s) => s.id === id).seat, 'D5')
  assert.equal(copy(d).staff.length, 5)
})

test('M17 训练影响实际分工、晋升与调岗不扩大权限，拒绝循环上级', () => {
  const c = career()
  const key = hire(c)
  const s = c.staff.at(-1),
    profile = structuredClone(s.agent)
  const before = plan.match(c, s, 'risks').score
  hr.train(c, key, 'careful')
  assert.equal(plan.match(c, s, 'risks').score, before + 2)
  assert.match(people.styleInstruction(s), /谨慎型/)
  hr.promote(c, key)
  assert.equal(s.grade, '资深')
  hr.promote(c, key)
  hr.promote(c, key)
  assert.throws(() => hr.promote(c, key), /最高/)
  hr.transfer(c, key, { role: '审校', dept: '内容部', boss: c.staff[1].id })
  assert.equal(s.role, '审校')
  assert.deepEqual(s.agent, profile)
  assert.throws(
    () => hr.transfer(c, c.staff[1].id, { role: '编辑', dept: '内容部', boss: key }),
    /成环/,
  )
  assert.equal(copy(c).staff.at(-1).grade, '总监')
})

test('M17 未完成任务、周期授权、会议、审核阻止离岗，停用后归档与复职保留历史', () => {
  const c = career(),
    [sec, lead, editor] = c.staff
  const legacy = m.addTask(c, lead.id, '历史记录', 900)
  const task = m.addTask(c, lead.id, '工作', 1000)
  pendingWork(c.tasks[0])
  assert.throws(() => hr.depart(c, lead.id, 'suspend', ''), /待办/)
  readyForReview(c.tasks[0])
  assert.throws(() => hr.depart(c, lead.id, 'suspend', ''), /待办/)
  m.transition(c, c.tasks[0], 'accept', 51000)
  assert.throws(() => hr.depart(c, lead.id, 'suspend', editor.id), /下属/)
  c.duty = { ledger: { schedules: [{ owner: lead.id, title: '每日交接' }], jobs: [] } }
  assert.throws(() => hr.depart(c, lead.id, 'resign', ''), /待办/)
  delete c.duty
  c.m16 = { meetings: [{ members: [lead], issues: [{}], title: '评审' }] }
  assert.throws(() => hr.transfer(c, lead.id, { role: '审校', dept: '内容部', boss: '' }), /待办/)
  delete c.m16
  hr.depart(c, lead.id, 'suspend', sec.id)
  assert.equal(editor.boss, sec.id)
  assert.ok(!c.staff.includes(lead))
  assert.equal(copy(c).tasks[0].id, task)
  assert.equal(copy(c).tasks[1].id, legacy)
  assert.ok(hr.freeSeats(c).some((d) => d.id === lead.seat))
  hr.reactivate(c, lead.id, lead.seat)
  assert.equal(c.staff.at(-1).agent.model, null)
  assert.equal(c.m17.departed.length, 0)
  assert.equal(copy(c).staff.length, 4)
  hr.depart(c, lead.id, 'resign', '')
  assert.throws(() => hr.reactivate(c, lead.id, lead.seat), /停用/)
  assert.equal(copy(c).staff.length, 3)
})

test('M17 撤销市场技能和专属记录、移交未处理批注，复职时不会恢复旧权限', () => {
  const c = career(),
    [sec, lead] = c.staff
  tools.install(c, tools.localCatalog[0])
  tools.setGrant(c, tools.localCatalog[0].id, lead.id, true)
  kb.remember(c, {
    name: '内部规范',
    text: '不可外传',
    origin: '手写笔记',
    audience: { kind: 'employee', id: lead.id },
  })
  const file = docs.saveRevision(c, {
    title: '交接表',
    source: '测试',
    content: { kind: 'docx', text: '按要求检查版本。' },
  })
  docs.addNote(c, file, 1, lead.id, '已核对')
  docs.toggleNote(c, file, c.m18.files[0].notes[0].id)
  docs.addNote(c, file, 1, lead.id, '请交接正文')
  hr.depart(c, lead.id, 'suspend', sec.id)
  assert.deepEqual(c.m14.installed[0].owners, [])
  assert.equal(c.m15.docs[0].disabled, true)
  assert.deepEqual(
    c.m18.files[0].notes.map((n) => n.assignee),
    [sec.name, lead.name],
  )
  assert.equal(copy(c).m18.files[0].notes[0].assignee, sec.name)
  hr.reactivate(c, lead.id, lead.seat)
  assert.equal(c.m15.docs[0].disabled, true)
  assert.deepEqual(c.m14.installed[0].owners, [])
})

test('M17 拒绝篡改的离职身份、虚假复职和非法档案', () => {
  const c = career(),
    [s] = c.staff
  hr.depart(c, s.id, 'suspend', '')
  for (const mutation of [
    { departed: [c.staff[0]] },
    { suspended: ['other'] },
    { departed: [{ ...s, look: 99 }] },
    { departed: [null] },
    { records: [{ id: s.id, at: -1, text: '伪造事件' }] },
    { suspended: [s.id, s.id] },
  ])
    assert.throws(() => copy({ ...c, m17: { ...c.m17, ...mutation } }))
})

test('M17 面板从试岗到录用、培训、停用、复职', async (t) => {
  const errors = []
  const dom = new JSDOM('<main></main>', {
    runScripts: 'outside-only',
    pretendToBeVisual: true,
    virtualConsole: new VirtualConsole().on('jsdomError', (err) => errors.push(err.message)),
  })
  t.after(() => dom.window.close())
  Object.assign(dom.window, { structuredClone, TextEncoder, TextDecoder })
  const result = await build({
    stdin: {
      loader: 'tsx',
      resolveDir: process.cwd(),
      contents: `
      import {createRoot} from 'react-dom/client'
      import {useState} from 'react'
      import M17 from './frontend/modules/office/views/TalentPanel'
      import {makeCompany} from './shared/domain/office/model'
      function Host(){
        const [c,save]=useState(()=>makeCompany('招聘部',true))
        window.c=c
        return <M17 c={c} mutate={(fn)=>{const next=structuredClone(c);fn(next);save(next);return true}}/>
      }
      createRoot(document.querySelector('main')).render(<Host/>)
      `,
    },
    bundle: true,
    format: 'iife',
    write: false,
    jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"production"' },
  })
  const w = dom.window,
    doc = w.document
  w.eval(result.outputFiles[0].text)
  const wait = () => new Promise((resolve) => setTimeout(resolve, 20))
  async function click(name) {
    const find = () =>
      typeof name === 'string'
        ? [...doc.querySelectorAll('button')].find((b) => b.textContent.includes(name))
        : name
    for (let i = 0; i < 40 && (!find() || find().disabled); i++) await wait()
    const el = find()
    assert.ok(el && !el.disabled, 'Expected enabled button ' + name + ', ' + errors.join(','))
    el.click()
    await wait()
  }
  await wait()
  const input = async (label, value) => {
    const el = doc.querySelector('[aria-label="' + label + '"]')
    assert.equal(el.value, '')
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, value)
    el.dispatchEvent(new w.Event('input', { bubbles: true }))
    await wait()
  }
  assert.ok([...doc.querySelectorAll('button')].find((b) => b.textContent.trim() === '开始同题试岗')?.disabled)
  await input('试岗要求', '核对名单完成时间和授权风险。')
  await input('试岗材料', '小林周四负责核对名单。授权函尚待确认。')
  await click('开始同题试岗')
  assert.equal(doc.querySelectorAll('.m17-sample').length, 4)
  await click('确认录用')
  assert.doesNotMatch(doc.body.textContent, /对照试做|采访交接/)
  const train = [...doc.querySelectorAll('button')].find((b) => b.textContent.trim() === '完成培训')
  assert.ok(train.disabled)
  const driver = [...doc.querySelectorAll('.m17-course')].find(
    (b) => b.querySelector('b').textContent === people.personalities.driver.name,
  )
  await click(driver)
  await click('完成培训')
  await click('晋升为资深')
  assert.equal(w.c.staff.at(-1).grade, '资深')
  assert.equal(w.c.staff.at(-1).persona, 'driver')
  await click('交接与离岗')
  await click(doc.querySelector('.m17-check input'))
  await click('确认停用')
  assert.equal(w.c.staff.length, 4)
  await click('确认复职')
  assert.equal(w.c.staff.length, 5)
  assert.equal(copy(w.c).m17.departed.length, 0)
  assert.deepEqual(errors, [])
})
