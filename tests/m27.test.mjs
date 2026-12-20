import { pendingWork } from './office-work.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { JSDOM, VirtualConsole } from 'jsdom'
import { build } from 'esbuild'
import { load } from './load.mjs'

const [model, module27, team, people, cloud] = await Promise.all(
  ['shared/domain/office/model.ts', 'shared/domain/projects/procedures.ts', 'shared/domain/collaboration/teamwork.ts', 'shared/domain/office/talent.ts', 'frontend/modules/platform/application/cloud.ts'].map((name) => load(name)),
)
const {
  current,
  exampleRoutine,
  exampleMaterial,
  saveRoutine,
  disableRoutine,
  routineTitle,
  verifyRoutine,
  attachRoutine,
  validM27,
  prepareOrder,
  suggestedGoal,
  checkStep,
  resetRoutineChecks,
} = module27
const fresh = () => model.makeCompany('青城编辑部', true)
const basic = { ...exampleRoutine, dept: '内容部' }
const draft = (c, ref, more = {}) =>
  prepareOrder(c, ref, {
    ...exampleMaterial,
    lead: c.staff[1].id,
    goal: suggestedGoal(c.m27.routines[0].versions.at(-1)),
    ...more,
  })
async function issue(c, ref, options = {}) {
  const plan = draft(c, ref)
  const { name, text, lead, goal } = plan
  const output = await team.collaborate(
    c,
    {
      source: { id: model.uid(), name, text },
      lead,
      goal,
      pool: [c.staff[2].id],
      engine: 'extract',
      allowSkills: false,
      authorized: true,
      ...options.order,
    },
    new AbortController().signal,
    options.model,
  )
  team.saveRun(c, output)
  if (output.task) attachRoutine(c, ref, output.task.id)
  return output
}

test('M27 · explicit draft confirmation, department scoping, edit validation and old backups', () => {
  const blank = model.makeCompany('空办公室', false)
  assert.throws(() => saveRoutine(blank, basic), /部门/)
  assert.equal(model.restore(model.backup(blank), []).m27, undefined)
  const c = fresh()
  for (const invalid of [
    { name: ' ' },
    { name: '长'.repeat(61) },
    { text: ' ' },
    { text: '一\n 一 ' },
    { text: '内容\u0000' },
    { text: '项'.repeat(121) },
    { text: Array.from({ length: 13 }, (_, n) => '项' + n).join('\n') },
  ]) {
    assert.throws(() => saveRoutine(c, { ...basic, ...invalid }))
  }
  assert.equal(c.m27, undefined)
  const a = saveRoutine(c, { ...basic, text: '\n 计划 \r\n\r\n 复盘 ' })
  assert.deepEqual(c.m27.routines[0].versions[0].steps, ['计划', '复盘'])
  assert.throws(() => saveRoutine(c, basic), /同名/)
  const b = saveRoutine(c, { ...basic, dept: '总经办' })
  assert.notEqual(a.id, b.id)
  assert.throws(() => saveRoutine(c, { ...basic, dept: '设计部' }, a), /部门/)
  assert.throws(() => saveRoutine(c, basic, b), /部门/)
  assert.throws(() => saveRoutine(c, { ...basic, text: '计划\n复盘' }, a), /没有变化/)
  assert.equal(validM27(c.m27, c), true)
})

test('M27 · a handoff contains only the new material, selected target and a department lead, never prior private text or grants', () => {
  const c = fresh()
  const ref = saveRoutine(c, { ...basic, text: '检查私密会议地点\n旧单代号A99中的风险' })
  const x = draft(c, ref, { text: '活动有延期风险。' })
  assert.deepEqual(Object.keys(x).sort(), ['goal', 'lead', 'name', 'routine', 'text'])
  assert.equal(x.text, '活动有延期风险。')
  assert.match(x.goal, /风险/)
  assert.doesNotMatch(JSON.stringify(x), /私密|A99|authorized|profile/)
  assert.deepEqual(x.routine, ref)
  assert.equal(c.m27.links.length, 0)
  assert.doesNotMatch(JSON.stringify(c.m27), /活动有延期风险/)
  assert.throws(() => draft(c, ref, { text: '' }), /资料/)
  assert.throws(() => draft(c, ref, { text: '字'.repeat(30001) }), /上限/)
  assert.throws(() => draft(c, ref, { goal: '请完成' }), /目标/)
  assert.throws(() => draft(c, ref, { goal: '要点' + '字'.repeat(299) }), /目标/)
  assert.throws(() => draft(c, ref, { name: '无效\n原文' }), /资料名/)
  assert.throws(() => draft(c, ref, { lead: c.staff[2].id }), /主管/)
  assert.throws(() => verifyRoutine(fresh(), ref, c.staff[1].id), /对应版本/)
  const supervisor = c.staff[1]
  supervisor.dept = '设计部'
  assert.throws(() => verifyRoutine(c, ref, supervisor.id), /主管/)
  supervisor.dept = '内容部'
  supervisor.agent = { model: null, system: '', tools: ['build_brief'] }
  assert.throws(() => verifyRoutine(c, ref, supervisor.id), /主管/)
  delete supervisor.agent
  model.addTask(c, supervisor.id, '在办任务', Date.now())
  pendingWork(c.tasks[0])
  assert.throws(() => verifyRoutine(c, ref, supervisor.id), /主管/)
})

test('M27 · actual M13 delivery, pinned revision, disabled routines and independent checks', async () => {
  const c = fresh()
  const v1 = saveRoutine(c, basic)
  const { task } = await issue(c, v1)
  assert.equal(task.state, 'review')
  assert.match(task.work.body, /第 3 行/)
  assert.deepEqual(c.m27.links[0], { ...v1, task: task.id, checked: [] })
  assert.throws(() => attachRoutine(c, v1, task.id), /已有/)
  checkStep(c, task.id, 0, true)
  checkStep(c, task.id, 0, true)
  checkStep(c, task.id, 2, true)
  checkStep(c, task.id, 2, false)
  assert.deepEqual(c.m27.links[0].checked, [0])
  const revised = { ...basic, name: '资料核验', text: '查阅原文\n核对行动' }
  const v2 = saveRoutine(c, revised, v1)
  assert.deepEqual(v2, { id: v1.id, version: 2 })
  assert.equal(routineTitle(c, v1), basic.name)
  assert.equal(routineTitle(c, v2), revised.name)
  assert.throws(() => saveRoutine(c, basic, v1), /已更新/)
  assert.throws(() => disableRoutine(c, v1), /已更新/)
  assert.throws(() => verifyRoutine(c, v1, c.staff[1].id), /已更新/)
  const second = await issue(c, v2)
  assert.throws(() => checkStep(c, second.task.id, 2, true), /不存在/)
  for (const i of [0, 1]) checkStep(c, second.task.id, i, true)
  assert.deepEqual(c.m27.links[1].checked, [0])
  assert.equal(second.task.state, 'review')
  disableRoutine(c, v2)
  assert.throws(() => draft(c, v2), /停用/)
  assert.throws(() => saveRoutine(c, basic, v2), /停用/)
  checkStep(c, task.id, 2, true)
  assert.deepEqual(c.m27.links[1].checked, [0, 2])
  resetRoutineChecks(c, task.id)
  assert.deepEqual(c.m27.links[1].checked, [])
  assert.deepEqual(c.m27.links[0].checked, [0, 1])
  assert.deepEqual(model.restore(model.backup(c), []).m27, c.m27)
  assert.deepEqual(JSON.parse(cloud.prepareSnapshot(c).raw).company.m27, c.m27)
})

test('M27 · approval, rotating execution history and staff departure preserve the original checklist', async () => {
  const c = fresh(),
    ref = saveRoutine(c, basic)
  const { task } = await issue(c, ref)
  model.transition(c, task, 'accept', Date.now())
  const person = c.staff[1]
  people.depart(c, person.id, 'suspend', '')
  assert.throws(() => verifyRoutine(c, ref, person.id), /主管/)
  c.m13.runs = []
  checkStep(c, task.id, 0, true)
  const copy = model.restore(model.backup(c), [])
  assert.deepEqual(copy.m27, c.m27)
  assert.equal(copy.tasks[0].state, 'done')
  assert.deepEqual(copy.m27.links[0].checked, [0])
})

test('M27 · a failed attempt cannot receive a work checklist, model receipts can', async () => {
  const c = fresh(),
    ref = saveRoutine(c, basic)
  const missing = await issue(c, ref, {
    order: {
      goal: '风险',
      source: { id: 'source', name: '需求.md', text: '今天大家都按时到场。' },
    },
  })
  assert.equal(missing.task, undefined)
  assert.throws(() => attachRoutine(c, ref, missing.run.id), /主管部门/)
  assert.equal(c.m27.links.length, 0)
  const answers = [
    { steps: [{ candidate: 1, task: '查风险', lines: [3], after: 0 }] },
    { body: '图片尚未授权。', lines: [3] },
    { revise: 0, summary: '授权待核', comment: '核对后再决定。' },
  ]
  const output = await issue(c, ref, {
    order: { engine: 'model' },
    model: async () => JSON.stringify(answers.shift()),
  })
  assert.ok(output.task?.work?.collaboration)
  assert.equal(output.task.id, c.m27.links[0].task)
  c.m13.runs = []
  assert.deepEqual(model.restore(model.backup(c), []).m27, c.m27)
})

test('M27 · invalid steps, unrecognized fields, foreign references, stale versions and duplicate links fail restore', async () => {
  const c = fresh(),
    ref = saveRoutine(c, basic)
  await issue(c, ref)
  for (const forge of [
    (m) => (m.source = 'private'),
    (m) => (m.routines[0].disabled = 'true'),
    (m) => (m.routines[0].dept = '其他部门'),
    (m) => (m.routines[0].versions[0].steps = ['重复', '重复']),
    (m) => (m.routines[0].versions[0].at = -1),
    (m) => m.routines.push(m.routines[0]),
    (m) => (m.links[0].checked = [0, 0]),
    (m) => (m.links[0].checked = [4]),
    (m) => (m.links[0].version = 2),
    (m) => (m.links[0].task = 'new'),
    (m) => (m.links[0].id = 'another'),
    (m) => (m.links[0].secret = 'other'),
    (m) => m.links.push(m.links[0]),
    (m) => (m.links[0].version = '1'),
  ]) {
    const data = structuredClone(c.m27)
    forge(data)
    assert.equal(validM27(data, c), false)
    assert.throws(() => model.restore(model.backup({ ...c, m27: data }), []), /存档/)
  }
})

test('M27 · M26 seed needs confirmation, new handoff is explicit, task seed anchors checks to v1 while v2 stays available', async (t) => {
  const errors = []
  const dom = new JSDOM('<main></main>', {
    runScripts: 'dangerously',
    url: 'https://work.invalid/',
    pretendToBeVisual: true,
    virtualConsole: new VirtualConsole().on('jsdomError', (e) => errors.push(e.message)),
  })
  t.after(() => dom.window.close())
  const w = dom.window,
    d = w.document
  w.structuredClone = structuredClone
  w.TextEncoder = TextEncoder
  w.TextDecoder = TextDecoder
  const script = await build({
    stdin: {
      loader: 'tsx',
      resolveDir: process.cwd(),
      contents: `
   import { createRoot } from 'react-dom/client'
   import { useState } from 'react'
   import { makeCompany } from './shared/domain/office/model'
   import Panel from './frontend/modules/projects/views/ProceduresPanel'
   const root=createRoot(document.querySelector('main'))
   function Host({company,seed}) {
      const [c,save]=useState(company)
      window.company=c
      return <Panel c={c} seed={seed} sendToTeam={o=>window.plan=o} openTask={id=>window.opened=id}
        notify={()=>{}} mutate={(fn)=>{const next=structuredClone(c);try{fn(next);save(next);return true}catch{return false}}}/>
   }
   let version=0
   window.render=(company,seed)=>root.render(<Host key={++version} company={company||makeCompany('面板',true)} seed={seed} />)
 `,
    },
    bundle: true,
    write: false,
    format: 'iife',
    jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"production"' },
  })
  w.eval(script.outputFiles[0].text)
  const wait = () => new Promise((resolve) => setTimeout(resolve, 24))
  const click = async (label) => {
    const b = [...d.querySelectorAll('button')].find((e) => e.textContent.trim() === label)
    assert.ok(b && !b.disabled, label)
    b.click()
    await wait()
  }
  w.render(undefined, exampleRoutine)
  await wait()
  assert.equal(w.company.m27, undefined)
  assert.equal(d.querySelector('textarea').value, exampleRoutine.text)
  await click('确认保存流程')
  const c = w.company
  assert.equal(c.m27.routines[0].dept, '内容部')
  for (const [selector, value] of [
    ['input[maxlength="150"]', exampleMaterial.name],
    ['textarea[rows="5"]', exampleMaterial.text],
  ]) {
    const field = d.querySelector(selector)
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value').set.call(field, value)
    field.dispatchEvent(new w.Event('input', { bubbles: true }))
    await wait()
  }
  assert.equal(w.plan, undefined)
  await click('带入团队协作')
  assert.equal(w.plan.text, exampleMaterial.text)
  const ref = current(c.m27.routines[0])
  const { task } = await issue(c, ref)
  const revised = saveRoutine(c, { ...basic, text: '核对要点' }, ref)
  const next = await issue(c, revised)
  w.render(c, { name: '任务编号', text: task.id })
  await wait()
  assert.equal(d.querySelector('[aria-label="关联工作单"]').value, task.id)
  assert.equal(d.querySelectorAll('.m27-checks input').length, 3)
  d.querySelector('.m27-checks input').click()
  await wait()
  assert.deepEqual([...w.company.m27.links[1].checked], [0])
  assert.equal(w.company.m27.links[0].task, next.task.id)
  await click('查看工作单')
  assert.equal(w.opened, task.id)
  await click('停用流程')
  assert.equal(w.company.m27.routines[0].disabled, false)
  await click('确认停用')
  assert.equal(w.company.m27.routines[0].disabled, true)
  assert.equal(d.querySelectorAll('.m27-checks input').length, 3)
  assert.deepEqual(errors, [])
})
