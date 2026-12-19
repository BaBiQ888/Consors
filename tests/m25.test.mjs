import { test } from 'node:test'
import assert from 'node:assert/strict'
import { JSDOM } from 'jsdom'
import { build } from 'esbuild'
import { load } from './load.mjs'

const [m25, model, supervisor, m13, cloud] = await Promise.all(
  ['shared/domain/office/industries.ts', 'shared/domain/office/model.ts', 'shared/domain/employees/supervision.ts', 'shared/domain/collaboration/teamwork.ts', 'frontend/modules/platform/application/cloud.ts'].map((name) => load(name)),
)

test('M25 · legacy and blank companies keep their existing teams without imported activity', () => {
  const old = model.makeCompany('原工作室', true)
  const content = m25.createFromTemplate('  编辑社  ', 'content')
  const empty = m25.createFromTemplate('留白', 'empty')
  assert.equal(content.name, '编辑社')
  assert.deepEqual(content.depts, old.depts)
  assert.deepEqual(
    content.staff.map((s) => [s.name, s.role, s.dept, s.seat]),
    old.staff.map((s) => [s.name, s.role, s.dept, s.seat]),
  )
  assert.equal(content.staff[2].boss, content.staff[1].id)
  assert.deepEqual(empty.staff, [])
  assert.deepEqual(empty.depts, [])
  assert.deepEqual(empty.items, model.makeCompany('空', false).items)
  assert.equal(m25.firstOrder(empty), undefined)
  assert.equal(m25.firstOrder(old), undefined)
  assert.equal(m25.firstOrder(model.restore(model.backup(old), [])), undefined)
  for (const c of [content, empty]) {
    assert.deepEqual(c.tasks, [])
    assert.equal(c.duty, undefined)
    assert.equal(c.m13, undefined)
  }
})

test('M25 · each new company owns its roster, desks and the editable order copy', () => {
  const a = m25.createFromTemplate('研发甲', 'software')
  const b = m25.createFromTemplate('研发乙', 'software')
  const untouched = structuredClone(b)
  const order = m25.firstOrder(a)
  assert.notEqual(a.id, b.id)
  assert.ok(!a.staff.some((x) => b.staff.some((y) => x.id === y.id)))
  a.staff[0].name = '更名'
  a.staff[1].role = '开发总监'
  a.items[0].rotation = 2
  order.text = '客户私有需求'
  a.depts.push('数据组')
  assert.deepEqual(b, untouched)
  assert.ok(!m25.firstOrder(b).text.includes('客户私有需求'))
  assert.ok(!JSON.stringify(a).includes('客户私有需求'))
  const restored = model.restore(cloud.prepareSnapshot(a).raw, [])
  assert.equal(restored.staff[0].name, '更名')
  assert.equal(restored.staff[1].role, '开发总监')
  assert.deepEqual(restored.depts, a.depts)
  assert.deepEqual(m25.firstOrder(restored), m25.firstOrder(b))
})

test('M25 · only named built-ins may cross the template boundary', () => {
  const company = m25.createFromTemplate('团队', 'assistant')
  for (const id of [null, '__proto__', 'constructor', 'other', '', false]) {
    assert.throws(() => m25.createFromTemplate('工作室', id), /有效/)
    assert.equal(m25.validM25({ template: id }, company), false)
  }
  for (const name of ['  ', '超'.repeat(25), '含\0字符', '换\n行']) {
    assert.throws(() => m25.createFromTemplate(name, 'design'), /公司名称/)
  }
  for (const data of [false, null, {}, [], { template: 'software', text: '不可嵌入的指令' }]) {
    assert.equal(m25.validM25(data, company), false)
    assert.throws(() => model.restore(model.backup({ ...company, m25: data }), []), /存档格式/)
  }
})

const expected = {
  content: '未经书面同意不得发布',
  software: '同步失败率连续五分钟超过 1%',
  design: '插画的印刷授权尚未取得',
  consulting: '样本缺少商圈店和未下单顾客',
  assistant: '园区访客通行证尚未确认',
}
for (const [id, evidence] of Object.entries(expected)) {
  test(
    'M25 → M13 · ' + m25.templateTitle(id) + ' 对默认和跨部门名单均可交付、逐行复核和恢复',
    async () => {
      const c = m25.createFromTemplate('首单公司', id)
      assert.equal(c.staff.length, 4)
      const leaders = supervisor.supervisors(c)
      assert.equal(leaders.length, 1)
      const [lead] = leaders
      assert.equal(lead.id, c.staff[1].id)
      const pool = supervisor.candidates(c, lead)
      assert.equal(pool.length, 3)
      assert.equal(pool.filter((p) => p.relation === 'direct').length, id === 'content' ? 1 : 2)
      const { name, text, goal } = m25.firstOrder(c)
      const source = { name, text, id: 'example' }
      const candidates = (cross) =>
        pool.filter((p) => cross || p.relation !== 'partner').map((p) => p.member.id)
      const execute = (authorized, cross) =>
        m13.collaborate(
          c,
          {
            lead: lead.id,
            pool: candidates(cross),
            goal,
            source,
            engine: 'extract',
            authorized,
            allowSkills: false,
          },
          new AbortController().signal,
        )
      await assert.rejects(execute(false, false), /授权/)
      assert.equal(c.tasks.length, 0)
      for (const cross of [false, true]) {
        const result = await execute(true, cross)
        assert.equal(result.run.status, 'review', result.run.message)
        assert.equal(result.run.calls, 0)
        const { body, parts, plan } = result.task.work
        assert.ok(body.includes(evidence))
        for (const kind of ['facts', 'actions', 'risks']) {
          const part = parts.find((p) => p.kind === kind)
          assert.ok(part?.count > 0)
          assert.match(part.body, /第 \d+ 行/)
        }
        const actions = parts.find((p) => p.kind === 'actions')
        assert.equal(actions.count, 3)
        assert.match(actions.body, /周[一二三四五]/)
        if (id === 'design' || id === 'content') {
          assert.equal(parts.find((p) => p.kind === 'titles')?.count, 2)
        }
        assert.ok(plan.parts.every((p) => candidates(cross).includes(p.member.id)))
        assert.equal(new Set(plan.parts.map((p) => p.member.id)).size, candidates(cross).length)
        if (cross) m13.saveRun(c, result)
      }
      assert.equal(c.tasks.length, 1)
      model.transition(c, c.tasks[0], 'accept', Date.now())
      const copy = model.restore(model.backup(c), [])
      assert.equal(copy.tasks[0].state, 'done')
      assert.deepEqual(copy.m25, { template: id })
      assert.equal(m25.firstOrder(copy).goal, goal)
    },
  )
}

test('M25 · picker works inside a form and in the workbench, with one active choice and no implicit submit', async (t) => {
  const dom = new JSDOM('<main></main>', { runScripts: 'outside-only' })
  t.after(() => dom.window.close())
  const w = dom.window,
    d = w.document
  Object.assign(w, { TextEncoder, TextDecoder, structuredClone })
  const bundle = await build({
    stdin: {
      loader: 'tsx',
      resolveDir: process.cwd(),
      contents: `
      import {createRoot} from 'react-dom/client'
      import {useState} from 'react'
      import Picker from './frontend/modules/office/views/IndustriesTemplates'
      function Host(){
        const [id,choose]=useState('content')
        return <>
          <form onSubmit={e=>{e.preventDefault();window.submitted=true}}><Picker value={id} onChange={choose}/></form>
          <div className="ws-body"><Picker value={id} onChange={choose}/></div>
        </>
      }
      createRoot(document.querySelector('main')).render(<Host/>)
    `,
    },
    bundle: true,
    write: false,
    format: 'iife',
    jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"production"' },
  })
  w.eval(bundle.outputFiles[0].text)
  const pause = () => new Promise((resolve) => setTimeout(resolve, 15))
  for (let i = 0; i < 50 && !d.querySelector('.templates'); i++) await pause()
  const choices = [...d.querySelectorAll('form .templates button')]
  assert.equal(choices.length, 6)
  assert.equal(choices[1].dataset.template, 'empty')
  assert.ok(choices.every((x) => x.type === 'button'))
  for (const id of m25.templateIds) {
    const holder = id === 'assistant' ? '.ws-body' : 'form'
    d.querySelector(holder + ' [data-template=' + id + ']').click()
    await pause()
    for (const where of ['form', '.ws-body']) {
      const selected = d.querySelectorAll(where + ' .templates .picked[aria-pressed=true]')
      assert.equal(selected.length, 1)
      assert.equal(selected[0].getAttribute('aria-label'), m25.templateTitle(id))
      const preview = d.querySelector(where + ' .m25-preview')
      assert.equal(preview.querySelectorAll('.m25-roles span').length, id === 'empty' ? 0 : 4)
      assert.ok(preview.textContent.includes(m25.templatePreview(id).goal || '从第一位员工开始'))
    }
  }
  assert.equal(w.submitted, undefined)
})
