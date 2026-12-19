import { test } from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { JSDOM, VirtualConsole } from 'jsdom'
import { load } from './load.mjs'

const [model, replay, practice, projects, review, hr, routines, knowledge] = await Promise.all(
  ['shared/domain/office/model.ts', 'shared/domain/projects/retrospective.ts', 'frontend/demos/operationsDemo.ts', 'frontend/demos/demo.ts', 'shared/domain/projects/review.ts', 'shared/domain/office/talent.ts', 'shared/domain/projects/procedures.ts', 'shared/domain/knowledge/library.ts'].map((n) =>
    load(n),
  ),
)
const restore = (c) => model.restore(model.backup(c), [])
const draft = {
  name: '来源核查',
  note: '这一单缺少客户授权，下次先核对签字。',
  steps: ['定位原文证据', '核实外部使用范围', '列出待决问题'],
}
const approved = (c) => replay.deliveries(c).find((x) => x.approved)

test('M26 · real team handoff preserves contributor history when detailed steps rotate or a member leaves', async () => {
  const c = await practice.practiceCompany()
  const row = approved(c)
  const t = c.tasks.find((t) => t.id === row.id)
  const original = structuredClone(c)
  const run = c.m13.runs[0]
  const data = replay.replay(c, row)
  assert.equal(row.id, run.id)
  assert.ok(data.members.includes(c.staff.find((s) => s.id === run.lead).name))
  assert.equal(data.events[1].label, run.steps[0].action)
  assert.equal(data.events[1].at, run.steps[0].at)
  assert.equal(data.events[1].actor, run.steps[0].name)
  assert.equal(data.events.at(-1).at, undefined)
  assert.equal(data.events.at(-2).body, t.work.body)
  assert.deepEqual(c, original)
  const worker = t.work.plan.parts[0].member
  hr.depart(c, worker.id, 'resign', '')
  c.m13.runs = []
  const old = replay.replay(restore(c), row)
  assert.ok(old.members.includes(worker.name))
  assert.ok(old.events.some((v) => v.source === '分工回执' && v.actor === worker.name))
  assert.ok(old.remarks.some((r) => r.includes('详细协作记录已不可用')))
  assert.ok(old.events.find((v) => v.label === '执行摘要').at === undefined)
})

test('M26 · meeting timeline links the selected decision only, awaiting work can be viewed but never attributed to an earlier draft', async () => {
  const c = await practice.practiceCompany(),
    m = c.m16.meetings[0],
    i = m.issues[0]
  const t = c.tasks.find((v) => v.id === i.resolution.task)
  model.addTask(c, c.staff[0].id, '计时演示', Date.now())
  const rows = replay.deliveries(c)
  assert.equal(rows.length, 2)
  const row = rows.find((d) => d.id === t.id)
  const out = replay.replay(c, row)
  assert.equal(out.events.filter((v) => v.source === '会议发言').length, i.posts.length)
  assert.equal(
    out.events.find((v) => v.actor === 'CEO' && v.label === '插话').detail,
    i.posts.find((v) => v.kind === '插话').text,
  )
  assert.equal(out.events.find((v) => v.source === '议题决议').at, i.resolution.at)
  assert.throws(() => replay.record(c, row, draft, ''), /验收/)
  t.work.body = '修改过的交付'
  model.transition(c, t, 'accept', Date.now())
  assert.throws(() => replay.record(c, row, draft, ''), /验收/)
  const fresh = replay.deliveries(c).find((d) => d.id === row.id)
  replay.record(c, fresh, draft, '')
  assert.ok(replay.hasRecap(c, row.id))
  assert.equal(replay.replay(c, fresh).events.at(-2).body, '修改过的交付')
})

test('M26 · article history distinguishes approved V2 from newer V3, exposes decision, feedback and delta', async () => {
  const c = await projects.makeDemo()
  const row = approved(c)
  const p = c.projects.find((x) => x.id === row.id)
  assert.equal(row.version, 2)
  assert.equal(p.review.versions.length, 3)
  const out = replay.replay(c, row)
  assert.equal(out.revisions, 1)
  assert.ok(out.events.some((v) => v.label === '批准 V2'))
  assert.ok(out.events.some((v) => v.source === '项目决策' && v.detail.includes(p.decision.reason)))
  const v2 = out.events.find((v) => v.label === '按批注返工 · V2')
  assert.ok(v2.detail.includes(p.review.versions[1].feedback.note))
  assert.ok(replay.changes(v2).some((d) => d.includes('＋')))
  const entry = replay.record(c, row, draft, '')
  assert.equal(entry.version, 2)
  review.restoreVersion(c, p, 1, Date.now())
  assert.throws(() => replay.record(c, row, draft, entry.id), /验收/)
  const copy = restore(c)
  assert.deepEqual(copy.m26.entries, [entry])
  review.approve(c, p, 4, Date.now())
  assert.throws(() => replay.record(c, row, draft, entry.id), /验收/)
  assert.equal(replay.record(c, approved(c), draft, entry.id).version, 4)
  assert.deepEqual(restore(c).m26, c.m26)
})

test('M26 · stale/double save, foreign id, injected extra fields and invalid versions are rejected', async () => {
  const c = await practice.practiceCompany(),
    row = approved(c)
  assert.equal(restore(c).m26, undefined)
  assert.throws(() => replay.replay(model.makeCompany('另一家公司', true), row), /未找到/)
  for (const bad of [
    { note: '' },
    { steps: ['A', 'A'] },
    { steps: ['A\nB'] },
    { steps: ['A\tB'] },
    { steps: ['a'.repeat(121)] },
    { name: 'a'.repeat(61) },
  ]) {
    assert.throws(() => replay.record(c, row, { ...draft, ...bad }, ''))
  }
  const a = replay.record(c, row, draft, '')
  assert.throws(() => replay.record(c, row, draft, ''), /新复盘/)
  assert.throws(() => replay.record(c, row, draft, a.id), /相同/)
  const b = replay.record(c, row, { ...draft, note: '改为先核对签字' }, a.id)
  assert.equal(restore(c).m26.entries[1].id, a.id)
  for (const change of [
    { target: 'notHere' },
    { version: 0 },
    { kind: 'project' },
    { id: a.id },
    { steps: [''] },
    { at: -1 },
    { token: 'extra' },
  ]) {
    const forged = structuredClone(c)
    Object.assign(forged.m26.entries[0], change)
    assert.ok(!replay.validM26(forged.m26, forged))
    assert.throws(() => restore(forged))
  }
  assert.equal(b.id, c.m26.entries[0].id)
  const entries = Array.from({ length: 300 }, (_, i) => ({ ...b, id: 'entry' + i }))
  c.m26 = { entries }
  assert.ok(replay.validM26(c.m26, c))
  assert.throws(() => replay.record(c, row, draft, entries[0].id), /300/)
  assert.equal(c.m26.entries.length, 300)
  assert.ok(!replay.validM26({ entries: [...entries, a] }, c))
})

test('M26 → M27/M15 · candidate handoffs omit the task data, step list omits private feedback, no automatic grant', async () => {
  const c = await practice.practiceCompany(),
    row = approved(c)
  const saved = replay.record(c, row, draft, '')
  const state = structuredClone(c)
  const checklist = replay.transfer(saved, 27)
  const content = replay.transfer(saved, 15)
  assert.deepEqual(checklist, { name: draft.name, text: draft.steps.join('\n') })
  assert.ok(content.text.includes(draft.note))
  assert.ok(!content.text.includes(row.title))
  assert.ok(!content.text.includes(c.tasks.find((t) => t.id === row.id).work.body))
  assert.deepEqual(c, state)
  const ref = routines.saveRoutine(c, { ...checklist, dept: c.staff[1].dept })
  knowledge.remember(c, { ...content, origin: '工作台', audience: { kind: 'company' } })
  assert.equal(c.m27.routines.length, 1)
  assert.deepEqual(c.m27.routines[0].versions[0].steps, draft.steps)
  routines.attachRoutine(c, ref, row.id)
  routines.checkStep(c, row.id, 0, true)
  const link = replay.replay(c, row).events.find((e) => e.source === '部门流程当前自查状态')
  assert.match(link.detail, /已检查 · 定位原文证据/)
  assert.match(link.detail, /待检查 · 列出待决问题/)
  assert.ok(restore(c).m15.docs.some((d) => d.text === content.text))
})

async function panel(t, c, seed) {
  const errors = []
  const dom = new JSDOM('<main></main>', {
    runScripts: 'outside-only',
    pretendToBeVisual: true,
    virtualConsole: new VirtualConsole().on('jsdomError', (e) => errors.push(e.message)),
  })
  const w = dom.window,
    d = w.document
  Object.assign(w, { TextEncoder, TextDecoder, structuredClone, Blob, initial: c, seed })
  const files = []
  w.URL.createObjectURL = (b) => {
    files.push({ blob: b })
    return 'blob:test'
  }
  w.URL.revokeObjectURL = () => {}
  w.HTMLAnchorElement.prototype.click = function () {
    files.at(-1).name = this.download
  }
  t.after(() => {
    w.close()
    assert.deepEqual(errors, [])
  })
  const js = await build({
    stdin: {
      loader: 'tsx',
      resolveDir: process.cwd(),
      contents: `
    import {createRoot} from 'react-dom/client'
    import {useState} from 'react'
    import Panel from './frontend/modules/projects/views/RetrospectivePanel'
    let state=window.initial
    window.shared=[]
    function App(){
      const [c,save]=useState(state)
      window.c=c
      return <Panel c={c} seed={window.seed} openTask={id=>window.opened=id}
        notify={msg=>window.notice=msg}
        share={(...args)=>window.shared.push(args)}
        navigate={module=>window.module=module}
        mutate={(write)=>{
          const copy=structuredClone(state)
          try{write(copy)}catch(e){window.notice=e.message;return false}
          state=copy
          save(state)
          return true
        }} />
    }
    createRoot(document.querySelector('main')).render(<App/>)
  `,
    },
    bundle: true,
    write: false,
    format: 'iife',
    jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"production"' },
  })
  w.eval(js.outputFiles[0].text)
  const wait = () => new Promise((resolve) => setTimeout(resolve, 18))
  for (let n = 0; n < 100 && !d.querySelector('.m26'); n++) await wait()
  const find = (name) =>
    [...d.querySelectorAll('button')].find((b) => b.textContent.trim() === name)
  const click = async (name) => {
    const button = find(name)
    assert.ok(button && !button.disabled, name + ' unavailable')
    button.click()
    await wait()
  }
  const type = async (name, value) => {
    const el = d.querySelector('[aria-label="' + name + '"]')
    Object.getOwnPropertyDescriptor(w.HTMLTextAreaElement.prototype, 'value').set.call(el, value)
    el.dispatchEvent(new w.Event('input', { bubbles: true }))
    await wait()
  }
  return { w, d, find, click, type, files }
}

test('M26 面板逐步回放、建议清单、存档、下载复盘、取消或确认转交，知识和流程分别预览', async (t) => {
  const c = await practice.practiceCompany()
  const item = approved(c)
  const { w, d, find, click, type, files } = await panel(t, c, { name: '任务编号', text: item.id })
  assert.equal(d.querySelector('[aria-label="选择复盘交付"]').value, item.id)
  assert.ok(find('上一步').disabled)
  await click('下一步')
  assert.equal(d.querySelector('[aria-label="回放节点"]').value, '1')
  await click('上一步')
  await click('跳至最后一步')
  assert.match(d.querySelector('.m26-event').textContent, /验收通过/)
  await click('采用建议清单')
  assert.ok(d.querySelector('[aria-label="选择复盘交付"]').disabled)
  await type('改进意见', '请勿转交到流程的内部意见')
  await click('保存复盘')
  assert.ok(w.c.m26.entries.length === 1)
  assert.ok(!d.querySelector('[aria-label="选择复盘交付"]').disabled)
  await click('存为部门流程')
  assert.equal(w.shared.length, 0)
  const source = d.querySelector('.m26-share pre').textContent
  assert.ok(!source.includes('内部意见'))
  await click('取消转交')
  assert.equal(w.shared.length, 0)
  await click('送到知识库')
  assert.ok(d.querySelector('.m26-share pre').textContent.includes('内部意见'))
  await click('确认转交')
  assert.equal(w.shared.length, 1)
  assert.equal(w.shared[0][0], 15)
  await click('存为部门流程')
  await click('确认转交')
  assert.equal(w.shared[1][0], 27)
  assert.equal(w.shared[1][2], source)
  await click('下载复盘')
  assert.ok(files[0].name.endsWith('.md'))
  assert.equal(await files[0].blob.text(), w.shared[0][2] + '\n')
  assert.equal(restore(w.c).m26.entries[0].note, '请勿转交到流程的内部意见')
})

test('M26 空公司、未验收定位和异常编号不展示其他记录的正文', async (t) => {
  const empty = await panel(t, model.makeCompany('空公司', false))
  await empty.click('前往团队协作')
  assert.equal(empty.w.module, 13)
  const c = await practice.practiceCompany()
  const pending = replay.deliveries(c).find((d) => !d.approved)
  const task = await panel(t, c, { name: '任务编号', text: pending.id })
  assert.ok(!task.find('保存复盘'))
  await task.click('打开任务验收')
  assert.equal(task.w.opened, pending.id)
  const missing = await panel(t, c, { name: '项目编号', text: pending.id })
  assert.ok(!missing.find('下一步'))
  assert.ok(!missing.d.querySelector('.m26-event'))
})

test('M26 · 重新批准 V2 时按该版本恢复复盘与转交内容，仍拒绝原样重复保存', async (t) => {
  const c = await projects.makeDemo()
  const row = approved(c)
  const p = c.projects.find((item) => item.id === row.id)
  const v2 = replay.record(c, row, draft, '')
  review.restoreVersion(c, p, 1, Date.now())
  review.approve(c, p, 4, Date.now())
  const v4 = replay.record(c, approved(c), { ...draft, note: '仅供第四版' }, v2.id)
  review.restoreVersion(c, p, 2, Date.now())
  review.approve(c, p, 2, Date.now())
  const { d, click } = await panel(t, restore(c), { name: '项目编号', text: row.id })
  assert.equal(d.querySelector('[aria-label="改进意见"]').value, draft.note)
  await click('送到知识库')
  const preview = d.querySelector('.m26-share pre').textContent
  assert.ok(preview.includes(draft.note))
  assert.ok(!preview.includes(v4.note))
  assert.throws(() => replay.record(c, approved(c), draft, v4.id), /相同/)
  assert.throws(() => replay.record(c, approved(c), draft, v2.id), /新复盘/)
  assert.equal(c.m26.entries.length, 2)
})
