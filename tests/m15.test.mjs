import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fillField } from './manual-input.mjs'
import { build } from 'esbuild'
import { JSDOM, VirtualConsole } from 'jsdom'
import { load } from './load.mjs'

const [m, kb, { defaults }] = await Promise.all(
  ['shared/domain/office/model.ts', 'shared/domain/knowledge/library.ts', 'shared/domain/employees/agent.ts'].map((file) => load(file)),
)
const setup = () => m.makeCompany('知识小组', true)
const company = { kind: 'company' }
const add = (c, text, audience = company, name = '规范.md') =>
  kb.remember(c, { name, text, audience, origin: '手写笔记' })

test('M15 retrieves exact line and column across CRLF, empty lines, long lines and surrogate pairs', () => {
  const c = setup()
  const text = '首行\r\n\r\n' + '长'.repeat(359) + '🚲安全规范：HEADSET\n短句'
  add(c, text)
  const blocks = [...kb.chunks(c.m15.docs[0])]
  assert.equal(blocks.length, 4)
  assert.ok(blocks.every((block) => block.text.isWellFormed() && block.text.length <= 360))
  const r = kb.retrieve(c, c.staff[0].id, 'headset 安全')
  assert.equal(r.hits.length, 1)
  assert.equal(r.hits[0].line, 3)
  assert.match(kb.cite(r.hits[0]), /规范\.md · 第 3 行，第 \d+ 列起/)
  assert.equal(r.hits[0].text, text.split('\n')[2].slice(r.hits[0].column - 1))
})

test('M15 filters by active employee, current department and employee tool access before ranking', () => {
  const c = setup()
  const [boss, lead, author, designer] = c.staff
  add(c, '授权须确认。')
  add(c, '授权清单由内容部维护。', { kind: 'department', dept: author.dept })
  add(c, '授权清单共有五条。', { kind: 'employee', id: author.id })
  const count = (s) => kb.retrieve(c, s.id, '授权清单').hits.length
  assert.deepEqual([boss, lead, author, designer].map(count), [1, 2, 3, 1])
  author.dept = designer.dept
  assert.equal(count(author), 2)
  lead.agent = { ...defaults(), tools: ['draft_markdown'] }
  assert.throws(() => count(lead), /原文核查/)
  c.staff = c.staff.filter((s) => s !== author)
  assert.throws(() => count(author), /选择本公司员工/)
  assert.ok(kb.validM15(c.m15, c))
  assert.throws(() => add(c, '新授权', { kind: 'employee', id: author.id }), /授权范围/)
})

test('M15 keeps independent company copies, revokes old citations, and requires disabling before deletion', () => {
  const c = setup(),
    id = add(c, '客户引语需要书面授权。')
  const q = kb.retrieve(c, c.staff[0].id, '客户引语可以公开吗？')
  const copy = m.restore(m.backup(c), [c])
  assert.equal(kb.retrieve(copy, c.staff[0].id, q.question).hits.length, 1)
  assert.throws(() => kb.evidence(copy, q, [0]), /重新检索/)
  assert.throws(() => kb.reviseAccess(c, id, 'forget'), /先停用/)
  kb.reviseAccess(c, id, 'disable')
  assert.throws(() => kb.evidence(c, q, [0]), /资料或授权/)
  assert.equal(kb.retrieve(c, q.person, q.question).hits.length, 0)
  const restored = m.restore(m.backup(c), [])
  assert.equal(kb.retrieve(restored, q.person, q.question).hits.length, 0)
  kb.reviseAccess(restored, id, company)
  assert.equal(kb.retrieve(restored, q.person, q.question).hits.length, 1)
  kb.reviseAccess(c, id, 'forget')
  assert.equal(c.m15.docs.length, 0)
  assert.equal(copy.m15.docs.length, 1)
})

test('M15 no invented answer on a miss, ignores generic question words and never evaluates hidden source text', () => {
  const c = setup()
  add(c, '会议在周五举行。\n研发会议在周三举行。')
  add(c, '内部备注', { kind: 'employee', id: c.staff[1].id })
  Object.defineProperty(c.m15.docs[0], 'text', {
    get: () => {
      throw Error('unauthorized')
    },
  })
  const ask = (q) => kb.retrieve(c, c.staff[0].id, q)
  assert.deepEqual(ask('差旅报销').hits, [])
  assert.deepEqual(ask('请问什么时候？').hits, [])
  assert.equal(ask('研发会议').hits[0].line, 2)
  assert.throws(() => ask(' '), /输入/)
})

test('M15 sends only selected evidence after consent and rejects tampering or invalid model citations', async () => {
  const c = setup(),
    s = c.staff[0]
  add(c, '审核人是小满。\n审核日期是周三。')
  add(c, '审核编号为 132。', { kind: 'employee', id: c.staff[1].id }, '绝密资料')
  const r = kb.retrieve(c, s.id, '审核人')
  const signal = new AbortController().signal
  let calls = 0
  const generate = async (person, prompt, source) => {
    calls++
    assert.equal(person, s.id)
    assert.match(prompt, /审核人/)
    assert.match(source, /\[1\] 规范\.md · 第 1 行\n审核人是小满/)
    assert.doesNotMatch(source, /周三|132|绝密/)
    return '由小满审核。[1]'
  }
  await assert.rejects(kb.answerFrom(c, r, [0], false, signal, generate), /授权/)
  const fake = structuredClone(r)
  fake.hits[0].text = '替换成不同的原文'
  await assert.rejects(kb.answerFrom(c, fake, [0], true, signal, generate), /资料或授权/)
  assert.equal(calls, 0)
  assert.match(await kb.answerFrom(c, r, [0], true, signal, generate), /小满/)
  assert.equal(calls, 1)
  for (const result of ['没有引用', '越界的引用 [1] [2]', '序号为零 [0]']) {
    await assert.rejects(
      kb.answerFrom(c, r, [0], true, signal, async () => result),
      /引用编号/,
    )
  }
  s.agent = { ...defaults(), model: null }
  await assert.rejects(kb.answerFrom(c, r, [0], true, signal, generate), /本地处理/)
  assert.equal(calls, 1)
})

test('M15 revocation or cancellation discards a model result that arrives late', async () => {
  const c = setup(),
    id = add(c, '可见范围必须核对。')
  const r = kb.retrieve(c, c.staff[0].id, '可见范围')
  const controller = new AbortController()
  await assert.rejects(
    kb.answerFrom(c, r, [0], true, controller.signal, async () => {
      kb.reviseAccess(c, id, 'disable')
      return '[1] 旧结果'
    }),
    /授权已变动/,
  )
  kb.reviseAccess(c, id, company)
  await assert.rejects(
    kb.answerFrom(c, r, [0], true, controller.signal, async () => {
      controller.abort()
      return '[1] 旧结果'
    }),
    { name: 'AbortError' },
  )
})

test('M15 validates persisted knowledge and refuses invalid grants, duplicate IDs, binary input and oversized source', () => {
  const c = setup()
  add(c, '本机知识')
  assert.throws(() => add(c, '本机知识'), /已收录/)
  assert.throws(() => add(c, '\0bad'), /UTF-8/)
  assert.throws(() => add(c, '文'.repeat(30001)), /30,000/)
  const doc = c.m15.docs[0]
  for (const data of [
    null,
    { docs: [null] },
    { docs: [doc, doc] },
    { docs: [{ ...doc, disabled: 0 }] },
    { docs: [{ ...doc, audience: { kind: 'company', id: 'extra' } }] },
    { docs: [{ ...doc, audience: { kind: 'department', dept: '外部' } }] },
    { docs: [{ ...doc, autoRun: true }] },
  ]) {
    assert.equal(kb.validM15(data, c), false)
    assert.throws(() => m.restore(m.backup({ ...c, m15: data }), []), /存档/)
  }
})

test('M15 user path saves a manual note, verifies a source, explicitly hands off a copy, then revokes', async (t) => {
  const errors = []
  const dom = new JSDOM('<main></main>', {
    runScripts: 'outside-only',
    pretendToBeVisual: true,
    virtualConsole: new VirtualConsole().on('jsdomError', (err) => errors.push(err.message)),
  })
  t.after(() => dom.window.close())
  const code = await build({
    stdin: {
      loader: 'tsx',
      resolveDir: process.cwd(),
      contents: `
      import { createRoot } from 'react-dom/client'
      import { useState } from 'react'
      import M15 from './frontend/modules/knowledge/views/LibraryPanel'
      import { makeCompany } from './shared/domain/office/model'
      function Host(){
        const [c,save]=useState(()=>makeCompany('知识演示',true))
        window.revoke=()=>{const next=structuredClone(c);next.m15.docs[0].disabled=true;save(next)}
        return <M15 c={c} mutate={(fn)=>{const next=JSON.parse(JSON.stringify(c)); fn(next); save(next); return true}}
          notify={()=>{}} share={(...a)=>window.out=a}/>
      }
      createRoot(document.querySelector('main')).render(<Host />)`,
    },
    bundle: true,
    write: false,
    format: 'iife',
    jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"production"' },
  })
  Object.assign(dom.window, { TextEncoder, TextDecoder, structuredClone })
  dom.window.eval(code.outputFiles[0].text)
  const doc = dom.window.document
  const wait = () => new Promise((resolve) => setTimeout(resolve, 22))
  const find = (text) =>
    [...doc.querySelectorAll('button')].find((b) => b.textContent.includes(text))
  const click = async (el) => {
    assert.ok(el && !el.disabled, 'Expected an enabled control. ' + errors.join(','))
    el.click()
    await wait()
  }
  await wait()
  assert.ok(!find('载入示例'))
  await click(find('添加资料'))
  await fillField(doc.querySelector('input[placeholder="例如 首发文章审核规范"]'), '首发文章审核规范.md')
  await fillField(
    doc.querySelector('textarea'),
    '# 编辑部内部规范\n\n提交首发文章前，编辑需核实案例来源。\n客户引语必须取得书面授权，未授权的引语不得公开。\n封面由设计部提交，标题不超过十四字。\n正文与封面需要 CEO 确认后才能发布。',
  )
  await click(find('确认收录并授权'))
  await fillField(doc.querySelector('[aria-label="知识库问题"]'), '客户引语可以直接公开吗？')
  await click(find('检索依据'))
  assert.match(doc.querySelector('.m15-hit').textContent, /第 4 行/)
  await click(doc.querySelector('.m15 summary'))
  assert.match(doc.querySelector('.m15-source mark').textContent, /客户引语必须取得书面授权/)
  assert.match(doc.querySelector('.m15-source').textContent, /封面由设计部/)
  assert.equal(find('带入会议').disabled, true)
  await click(doc.querySelector('.m15-check input'))
  await click(find('带入会议'))
  assert.equal(dom.window.out[0], 16)
  assert.match(dom.window.out[2], /书面授权/)
  assert.doesNotMatch(dom.window.out[2], /封面/)
  dom.window.revoke()
  await wait()
  assert.equal(doc.querySelector('.m15-hit'), null)
  assert.equal(doc.querySelector('.m15-source'), null)
  assert.equal(find('带入会议'), undefined)
  await click(find('知识台账'))
  await click(doc.querySelector('summary'))
  await click(find('重新授权'))
  await click(find('检索问答'))
  await click(find('检索依据'))
  assert.match(doc.querySelector('.m15-hit').textContent, /第 4 行/)
  await click(find('知识台账'))
  await click(doc.querySelector('summary'))
  await click(find('撤销授权'))
  await click(find('检索问答'))
  assert.equal(find('检索依据').disabled, true)
  assert.deepEqual(errors, [])
})
