import { test } from 'node:test'
import assert from 'node:assert/strict'
import { JSDOM, VirtualConsole } from 'jsdom'
import { build } from 'esbuild'
import { load } from './load.mjs'

const [m, kb, model, { trialInput }, { defaults }] = await Promise.all(
  ['frontend/modules/knowledge/application/memoryStore.ts', 'shared/domain/knowledge/library.ts', 'shared/domain/office/model.ts', 'frontend/application/pipeline.ts', 'shared/domain/employees/agent.ts'].map((file) => load(file)),
)
function setup() {
  const c = model.makeCompany('记忆小组', true)
  const values = new Map()
  const store = { getItem: (key) => values.get(key) ?? null, setItem: (k, v) => values.set(k, v) }
  return { c, person: c.staff[0].id, peer: c.staff[1].id, store }
}
const rows = (...args) => m.resolveMemoryStore(...args).flatMap((s) => s.rows)

test('M54 offline CLI preserves exact source order, ignores distractors and is deterministic', () => {
  const sample = m.recallFromMemoryStore(trialInput)
  assert.deepEqual(sample.hits.map((h) => h.line).sort(), [2, 4, 6])
  assert.equal(
    sample.text,
    '青禾耳机支持签收后 7 天内无理由退货。\n退款在 3 个工作日内原路退回。\n刻字定制不支持无理由退货。',
  )
  assert.deepEqual(m.recallFromMemoryStore(trialInput), sample)
  assert.equal(m.recallFromMemoryStore({ ...trialInput, goal: '火星探险' }).text, '')
  const res = m.recallFromMemoryStore({ name: 'a', text: '前言\r\n\r\n  质保两年。 🧭 ', goal: '保修' })
  assert.equal(res.text, '  质保两年。 🧭 ')
  assert.equal(res.hits[0].line, 3)
})

test('M54 persisted personal memory joins evidence across tasks, with company and reader isolation', () => {
  const { c, person, peer, store } = setup()
  const initial = model.backup(c)
  const first = m.indexMemoryStore(c, person, { name: '项目', text: '海风计划 | 负责人 | 周宁' })
  const second = m.indexMemoryStore(c, person, { name: '组织', text: '周宁属于运营组。\n无关内容。' })
  m.writeMemoryStore(c, person, [], [first, second], store)
  const read = m.readMemoryStore(c, person, store)
  assert.equal(model.backup(c), initial)
  const active = rows(c, person, read)
  const hits = m.queryMemoryStore(active, '海风计划')
  assert.deepEqual(
    hits.map((h) => h.text),
    ['海风计划 | 负责人 | 周宁', '周宁属于运营组。'],
  )
  assert.match(hits[1].reason, /海风计划 → 周宁.*项目 第 1 行/)
  assert.equal(m.packMemoryHits(active, hits, [hits[1].id]), '周宁属于运营组。')
  assert.throws(() => m.packMemoryHits(active, hits, [active[2].id]), /重新召回/)
  assert.deepEqual(rows(c, peer, read), [])
  assert.deepEqual(m.readMemoryStore(c, peer, store), [])
  assert.deepEqual(rows({ ...c, id: 'another' }, person, read), [])
  assert.equal(m.queryMemoryStore(rows(c, person, [second]), '海风计划').length, 0)
  assert.throws(() => m.writeMemoryStore(c, person, [], [], store), /更新/)
  m.writeMemoryStore(c, person, read, [{ ...first, data: null }], store)
  assert.doesNotMatch(store.getItem(m.memoryStoreKey(c, person)), /海风|周宁|sparse/)
})

test('M54 linked M15 data is resolved before ranking, invalidated by revocation, expiry or staff changes', () => {
  const { c, person, peer, store } = setup()
  const id = kb.remember(c, {
    name: '内部手册',
    text: '秋季工作坊 | 对接 | 杜娟',
    origin: '手写笔记',
    audience: { kind: 'employee', id: person },
  })
  assert.throws(() => m.indexMemoryStore(c, peer, { m15: id }), /读取范围/)
  const expires = Date.now() + 60000
  const linked = [m.indexMemoryStore(c, person, { m15: id }, expires)]
  m.writeMemoryStore(c, person, [], linked, store)
  assert.doesNotMatch(store.getItem(m.memoryStoreKey(c, person)), /秋季|内部手册|杜娟/)
  const hits = m.queryMemoryStore(rows(c, person, linked), '秋季工作坊')
  assert.equal(hits[0].relation.to, '杜娟')
  assert.deepEqual(rows(c, person, linked, expires), [])
  kb.reviseAccess(c, id, { kind: 'employee', id: peer })
  assert.deepEqual(rows(c, person, linked), [])
  assert.throws(() => m.packMemoryHits(rows(c, person, linked), hits, [hits[0].id]), /重新召回/)
  kb.reviseAccess(c, id, { kind: 'company' })
  kb.updateText(c, c.m15.docs[0], '春季工作坊 | 对接 | 杜娟')
  assert.deepEqual(rows(c, person, linked), [])
  kb.reviseAccess(c, id, 'forget')
  assert.deepEqual(rows(c, person, linked), [])
  c.staff[0].agent = { ...defaults(), tools: ['draft_markdown'] }
  assert.throws(() => rows(c, person, linked), /原文核查/)
  c.staff.shift()
  assert.throws(() => rows(c, person, linked), /选择本公司员工/)
})

test('M54 optional imported embeddings rank without lexical overlap, validate widths, model and values', () => {
  const { c, person, store } = setup()
  const doc = { name: '备忘', text: '北方\n\n南方' }
  const data = m.indexMemoryStore(c, person, doc, 0, {
    space: 'geo-v1',
    rows: [
      [1, 0],
      [0.3, 0.7],
    ],
  })
  m.writeMemoryStore(c, person, [], [data], store)
  const active = rows(c, person, m.readMemoryStore(c, person, store))
  const hits = m.queryMemoryStore(active, 'summer', { space: 'geo-v1', values: [0, 1] })
  assert.equal(hits.length, 1)
  assert.equal(hits[0].line, 3)
  assert.equal(hits[0].reason, '导入向量')
  assert.ok(Math.abs(hits[0].score - 0.7 / Math.hypot(0.3, 0.7)) < 1e-8)
  assert.throws(() => m.queryMemoryStore(active, 'summer', { space: 'other', values: [0, 1] }), /同空间/)
  assert.throws(() => m.queryMemoryStore(active, 'summer', { space: 'geo-v1', values: [0, 1, 0] }), /同维度/)
  for (const invalid of [
    [],
    [
      [1, 2],
      [0, 0],
    ],
    [
      [1, 2],
      [1, 2, 3],
    ],
    [
      [1, 2],
      [1, Infinity],
    ],
  ])
    assert.throws(() => m.indexMemoryStore(c, person, doc, 0, { space: 'm', rows: invalid }), /非零向量/)
  assert.throws(() => m.indexMemoryStore(c, person, doc, Date.now() - 1), /有效期/)
})

test('M54 malformed or full storage reports failures without overwriting existing values', () => {
  const { c, person, store } = setup()
  const key = m.memoryStoreKey(c, person)
  assert.throws(
    () =>
      m.writeMemoryStore(c, person, [], [], {
        ...store,
        setItem: () => {
          throw Error('full')
        },
      }),
    /未保存/,
  )
  store.setItem(key, '{invalid')
  assert.throws(() => m.readMemoryStore(c, person, store), /停止写入/)
  assert.throws(() => m.writeMemoryStore(c, person, [], [], store), /停止写入/)
  assert.equal(store.getItem(key), '{invalid')
})

async function browser(t) {
  const errors = []
  const dom = new JSDOM('<main></main>', {
    url: 'https://offline.invalid/',
    runScripts: 'outside-only',
    pretendToBeVisual: true,
    virtualConsole: new VirtualConsole().on('jsdomError', (e) => errors.push(e.message)),
  })
  t.after(() => {
    dom.window.close()
    assert.deepEqual(errors, [])
  })
  const code = await build({
    stdin: {
      loader: 'tsx',
      resolveDir: process.cwd(),
      contents: `
    import {createRoot} from 'react-dom/client'
    import Panel from './frontend/modules/knowledge/views/MemoryStorePanel'
    import {makeCompany} from './shared/domain/office/model'
    import {remember,reviseAccess} from './shared/domain/knowledge/library'
    const c=makeCompany('测试',true)
    const id=remember(c,{name:'海风手册',text:'海风计划属于海风组。',origin:'手写笔记',audience:{kind:'company'}})
    window.revoke=()=>reviseAccess(c,id,'disable')
    window.doc=id
    const root=createRoot(document.querySelector('main'))
    let run=0
    window.reset=(seed)=>root.render(<Panel key={++run} seed={seed} c={c} share={(...args)=>window.out=args} notify={()=>{}} />)
    window.reset()`,
    },
    bundle: true,
    write: false,
    format: 'iife',
    jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"production"' },
  })
  const w = dom.window
  Object.assign(w, { TextDecoder, TextEncoder, structuredClone })
  w.eval(code.outputFiles[0].text)
  const all = (sel) => [...w.document.querySelectorAll(sel)]
  const btn = (label) => all('button').find((b) => b.textContent.trim() === label)
  const wait = () => new Promise((resolve) => setTimeout(resolve, 24))
  async function click(target) {
    const b = typeof target === 'string' ? btn(target) : target
    assert.ok(b && !b.disabled, 'Expected enabled ' + target + ' / ' + errors)
    b.click()
    await wait()
  }
  await wait()
  return { w, wait, all, btn, click }
}

test('M54 staged inputs remain temporary, allow selection and transfer only intended content', async (t) => {
  const { w, all, click, wait } = await browser(t)
  w.reset(trialInput)
  await wait()
  await click('召回依据')
  assert.equal(all('.m54-hit input:checked').length, 0)
  assert.doesNotMatch(w.document.body.textContent, /载入售后示例|转交全文/)
  await click('全选依据')
  assert.equal(all('.m54-hit input:checked').length, 3)
  await click('转交上下文引擎')
  assert.equal(w.out[0], 53)
  assert.equal(w.out[2], m.recallFromMemoryStore(trialInput).text)
  assert.ok(w.out[5])
  await click(all('.m54-hit input')[0])
  await click('转交上下文引擎')
  assert.doesNotMatch(w.out[2], /7 天/)
  assert.doesNotMatch(JSON.stringify(w.localStorage), /青禾|耳机|m54:/)
  w.reset({ name: '新任务', goal: '工作坊', text: '工作坊 | 负责人 | 程雪' })
  await wait()
  await click('召回依据')
  assert.equal(all('.m54-hit input:checked').length, 0)
  assert.doesNotMatch(JSON.stringify(w.localStorage), /工作坊|程雪|m54:/)
  await click('保存到个人记忆')
  w.reset()
  await wait()
  await click('工作坊')
  assert.match(all('.m54-hit')[0].textContent, /程雪/)
  await click('撤回')
  await click('确认撤回')
  assert.doesNotMatch(JSON.stringify(w.localStorage), /工作坊|程雪/)
  await click('删除')
  await click('确认删除')
  assert.equal(all('.m54-source').length, 0)
})

test('M54 UI rechecks live permission on transfer even if a previously checked hit is still displayed', async (t) => {
  const { w, all, click, wait } = await browser(t)
  const select = all('[aria-label="新增记忆来源"]')[0]
  select.value = w.doc
  select.dispatchEvent(new w.Event('change', { bubbles: true }))
  await wait()
  await click('从知识库摄取')
  await click('海风计划')
  await click('全选依据')
  w.revoke()
  await click('转交上下文引擎')
  assert.equal(w.out, undefined)
  assert.equal(all('.m54-hit').length, 0)
  assert.equal(all('.m54-edge').length, 0)
  assert.doesNotMatch(w.document.body.textContent, /海风/)
})
