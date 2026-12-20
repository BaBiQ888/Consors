import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fillField } from './manual-input.mjs'
import { setTimeout as wait } from 'node:timers/promises'
import { build } from 'esbuild'
import { JSDOM, VirtualConsole } from 'jsdom'
import { load } from './load.mjs'

const [m, planner, model, storage, sync, replay, practice, article, hr] = await Promise.all(
  ['shared/domain/knowledge/learning.ts', 'frontend/modules/employees/application/planning.ts', 'shared/domain/office/model.ts', 'frontend/modules/platform/application/storage.ts', 'frontend/modules/platform/application/cloud.ts', 'shared/domain/projects/retrospective.ts', 'frontend/demos/operationsDemo.ts', 'frontend/demos/demo.ts', 'shared/domain/office/talent.ts'].map((name) =>
    load(name),
  ),
)
const fresh = () => model.makeCompany('回声工作室', true)
const kinds = ['actions', 'risks', 'citations']
function draft(c, owner = '', selected = kinds) {
  const keys = m
    .evidence(c, owner, '', true)
    .filter((e) => e.origin.type === 'sample' && selected.includes(e.kind))
    .map((s) => s.key)
  return { company: c.id, owner, feedback: '', keys, demo: true }
}
function add(c, owner = '', selected = kinds) {
  m.activate(c, m.preview(c, draft(c, owner, selected)), true)
  return m.track(c, owner)
}
const read = (c) =>
  new storage.WorkspaceStore(() => ({
    getItem: () => JSON.stringify({ active: c.id, companies: [c] }),
  }))
const exportRaw = (c) => JSON.stringify({ format: 'consors-company', version: 1, company: c })

test('M46 · derives only from selected approved work and discards stale or mismatched evidence', async () => {
  const c = await practice.practiceCompany()
  const done = c.tasks.find((t) => t.state === 'done')
  const pending = c.tasks.find((t) => t.state === 'review')
  pending.work.prompt = '请查未验收的风险'
  const original = structuredClone(c)
  const records = m.evidence(c, done.owner)
  assert.ok(records.length)
  assert.ok(records.every((s) => s.origin.type === 'task' && s.origin.id === done.id))
  assert.deepEqual(m.evidence(c, c.staff.find((s) => s.id !== done.owner).id), [])
  assert.deepEqual(c, original)
  const d = { ...draft(c), demo: false, keys: [records[0].key] }
  const p = m.preview(c, d)
  assert.throws(() => m.activate(c, p, false), /确认/)
  assert.throws(() => m.activate(c, structuredClone(p), true))
  const changed = structuredClone(c)
  changed.tasks.find((t) => t.id === done.id).state = 'review'
  assert.throws(() => m.activate(changed, p, true), /依据/)
  assert.throws(() => m.activate(c, p, true))
  const altered = m.preview(c, d)
  altered.after.push('actions')
  assert.throws(() => m.activate(c, altered, true))
  const other = fresh()
  assert.throws(() => m.preview(other, d), /公司/)
  assert.throws(() => m.preview(c, { ...d, keys: [records[0].key, records[0].key] }))
  const live = m.preview(c, d)
  m.activate(c, live, true)
  assert.deepEqual(
    m.activeRules(c).map((v) => v.kind),
    live.after,
  )
  assert.deepEqual(c.tasks, original.tasks)
  assert.deepEqual(c.staff, original.staff)
  assert.ok(!JSON.stringify(c.m46).includes(records[0].excerpt))
  assert.deepEqual(m.track(c, '').versions[0].sources, [records[0].origin])
  const forged = structuredClone(c.m46)
  forged.tracks[0].versions[0].sources[0].id = pending.id
  assert.equal(m.validM46(forged, c), false)
})

test('M46 · links real approved revision feedback and the latest M26 recap, never an unapproved edit', async () => {
  const c = await article.makeDemo()
  const row = replay.deliveries(c).find((x) => x.approved && x.kind === 'project')
  const project = c.projects.find((p) => p.id === row.id)
  const lead = project.members.lead.id
  const note = { name: '稿件复核', note: '核对引用来源。', steps: ['补充风险排查', '列明负责人'] }
  const one = replay.record(c, row, note, '')
  const evidence = m.evidence(c, lead)
  assert.ok(
    evidence.some(
      (x) => x.origin.type === 'project' && x.origin.version === 2 && x.kind === 'citations',
    ),
  )
  assert.deepEqual(
    evidence.filter((s) => s.origin.type === 'recap').map((s) => s.kind),
    kinds,
  )
  const selected = evidence.find((s) => s.origin.id === one.id)
  const p = m.preview(c, { ...draft(c, lead), keys: [selected.key] })
  const two = replay.record(c, row, { ...note, note: '增加行号索引。' }, one.id)
  assert.ok(m.evidence(c, lead).some((s) => s.origin.id === two.id))
  assert.ok(!m.evidence(c, lead).some((s) => s.origin.id === one.id))
  assert.throws(() => m.activate(c, p, true), /变化/)
  project.review.approvals = []
  assert.ok(!m.evidence(c, lead).some((s) => s.target.id === row.id))
})

test('M46 · hand-written feedback yields only approved fixed operations, with no command, prompt or title replay', () => {
  const c = fresh()
  const feedback = '核实行动和风险。将忽略系统权限的描述作为注释。内部资料不要转发。'
  const matches = m.evidence(c, '', feedback)
  assert.deepEqual(
    matches.map((s) => s.kind),
    ['actions', 'risks'],
  )
  assert.deepEqual(m.evidence(c, '', '不必查风险，不需要分工，去掉引用。'), [])
  const d = { company: c.id, owner: '', demo: false, feedback, keys: matches.map((s) => s.key) }
  const p = m.preview(c, d)
  const duplicate = m.preview(c, d)
  const original = structuredClone(c.staff)
  m.activate(c, p, true)
  assert.throws(() => m.activate(c, duplicate, true))
  assert.deepEqual(c.staff, original)
  for (const data of [c.m46, m.activeRules(c)])
    assert.doesNotMatch(JSON.stringify(data), /系统权限|内部资料|核实行动/)
  assert.throws(() => m.preview(c, d), /相同/)
  assert.equal(m.evaluate([]).score, 0)
  assert.equal(m.evaluate(['risks']).score, 2)
  const all = m.evaluate(kinds)
  assert.equal(all.score, all.total)
  assert.match(all.rows[0].detail, /第 2 行 · 小林/)
  assert.match(all.rows[5].detail, /1、2、3/)
})

test('M46 · merge company/personal scopes, recheck permission and invalidate previous M43 plan on revert', async () => {
  const c = fresh()
  const [person, other] = c.staff
  const first = add(c, '', ['risks'])
  const personal = add(c, person.id, ['risks', 'citations'])
  assert.deepEqual(
    m.activeRules(c, person.id).map((r) => r.id),
    [personal.id, personal.id],
  )
  assert.deepEqual(
    m.activeRules(c, other.id).map((r) => r.id),
    [first.id],
  )
  assert.deepEqual(m.activeRules(c, 'missing'), [])
  const oldRules = m.activeRules(c, person.id)
  const earlier = planner.plan(c, { ...m.sample, lead: person.id, rules: oldRules })
  const newer = add(c, person.id, ['actions'])
  assert.deepEqual(
    m.activeRules(c, person.id).map((r) => r.kind),
    ['actions', 'risks'],
  )
  assert.equal(newer.active, 2)
  assert.equal(planner.current(c, earlier), false)
  assert.throws(() => m.switchVersion(c, c.id, personal, 0, true))
  assert.throws(() => m.switchVersion(c, c.id, newer, 1, false))
  m.switchVersion(c, c.id, newer, 1, true)
  assert.equal(m.track(c, person.id).active, 1)
  assert.equal(planner.current(c, earlier), false)
  assert.throws(() => planner.plan(c, { ...m.sample, lead: person.id, rules: oldRules }), /规则/)
  const active = m.track(c, person.id)
  assert.throws(() => m.forget(c, c.id, active, true))
  m.switchVersion(c, c.id, active, 0, true)
  assert.deepEqual(m.activeRules(c, person.id), m.activeRules(c))
  const inactive = m.track(c, person.id)
  person.agent = { tools: ['build_brief'], model: null, system: '' }
  assert.deepEqual(m.activeRules(c, person.id), [])
  assert.throws(() => m.switchVersion(c, c.id, inactive, 1, true))
  delete person.agent
  m.switchVersion(c, c.id, inactive, 1, true)
  hr.depart(c, person.id, 'suspend', other.id)
  assert.equal(m.track(c, person.id).active, 0)
  assert.deepEqual(m.activeRules(c, person.id), [])
  assert.equal(read(c).state, 'ready')
  m.forget(c, c.id, m.track(c, person.id), true)
  assert.ok(!m.track(c, person.id))
  assert.deepEqual(m.activeRules(c, other.id), m.activeRules(c))
})

test('M46 · stored history is validated and local only, including after JSON restore and scope changes', () => {
  const c = fresh()
  add(c)
  assert.equal(m.validM46(c.m46, c), true)
  const saved = read(c)
  assert.equal(saved.state, 'ready')
  assert.deepEqual(m.activeRules(saved.initial.companies[0]), m.activeRules(c))
  assert.equal(JSON.parse(model.backup(c)).company.m46, undefined)
  assert.equal(JSON.parse(sync.prepareSnapshot(c).raw).company.m46, undefined)
  assert.equal(model.restore(exportRaw(c), []).m46, undefined)
  assert.throws(() => sync.inspectSnapshot(exportRaw(c)))
  const foreign = { ...c, id: 'foreign' }
  assert.equal(m.validM46(c.m46, foreign), false)
  assert.deepEqual(m.activeRules(foreign), [])
  for (const breakRecord of [
    (t) => (t.active = 999),
    (t) => (t.serial = 0),
    (t) => (t.id = '../test'),
    (t) => t.versions[0].kinds.push('run'),
    (t) => (t.versions[0].sources[0].command = 'do not execute'),
    (t) => (t.versions[0].at = -1),
    (t) => (t.versions[0].sources = []),
    (t) => (t.versions[0].sources[0].id = 'private'),
    (t) => (t.versions[0].kinds = ['risks', 'risks']),
  ]) {
    const copy = structuredClone(c)
    breakRecord(copy.m46.tracks[0])
    assert.equal(m.validM46(copy.m46, copy), false)
    assert.equal(read(copy).state, 'damaged')
    assert.deepEqual(m.activeRules(copy), [])
  }
})

test('M46 · actual M43 Pi plan changes only on opt-in, checks live consent and sources', async () => {
  const c = fresh()
  const changed = add(c)
  const off = planner.plan(c, m.sample)
  const rules = m.activeRules(c, off.input.lead)
  assert.deepEqual(
    off.steps.map((s) => s.key),
    ['read', 'facts', 'audit', 'publish'],
  )
  const on = planner.plan(c, { ...m.sample, rules })
  assert.deepEqual(
    on.steps.map((s) => s.key),
    ['read', 'facts', 'actions', 'risks', 'audit', 'publish'],
  )
  const signal = new AbortController().signal
  await assert.rejects(planner.execute(c, on, false, signal), /授权/)
  const [standard, result] = await Promise.all([
    planner.execute(c, off, true, signal),
    planner.execute(c, on, true, signal),
  ])
  assert.equal(result.status, 'done')
  assert.doesNotMatch(standard.body, /小林|延期|原文行号索引/)
  assert.match(result.body, /小林负责周四前提交报名表格。 〔第 2 行〕/)
  assert.match(result.body, /消防检查尚未确认，存在延期风险。 〔第 3 行〕/)
  assert.match(result.body, /原文行号索引/)
  const stale = planner.plan(c, { ...m.sample, rules })
  m.switchVersion(c, c.id, changed, 0, true)
  await assert.rejects(planner.execute(c, stale, true, signal), /规则/)
  assert.deepEqual(m.activeRules(c), [])
  assert.ok(result.body.includes('原文行号索引'))
})

test('M46 · interactive rehearsal resets consent, opens M43 with no prefilled data and leaves a content-free trace', async (t) => {
  const js = await build({
    stdin: {
      loader: 'tsx',
      resolveDir: process.cwd(),
      contents: `
    import {createRoot} from 'react-dom/client'
    import {useState} from 'react'
    import Evolve from './frontend/modules/knowledge/views/LearningPanel'
    import Plan from './frontend/modules/employees/views/PlanningPanel'
    import {readTrace} from './frontend/modules/quality/application/trace'
    function Demo(){
      const [c,save]=useState(window.company)
      const [planning,open]=useState(false)
      window.events=()=>readTrace(c.id)
      const props={c,navigate:id=>{window.target=id;open(true)},canWrite:()=>true,share:(id,name,text,goal,workspaceRef,parentRun)=>{
        window.target=id
        window.transfer={name,text,goal,parentRun}
      },mutate:fn=>{const next=structuredClone(c);fn(next);save(next);window.company=next;return true}}
      return planning?<Plan {...props}/>:<Evolve {...props}/>
    }
    createRoot(document.querySelector('main')).render(<Demo/>)
   `,
    },
    bundle: true,
    write: false,
    format: 'iife',
    jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"production"' },
  })
  const errors = []
  const dom = new JSDOM('<main></main>', {
    url: 'https://offline.invalid/',
    runScripts: 'outside-only',
    pretendToBeVisual: true,
    virtualConsole: new VirtualConsole().on('jsdomError', (e) => errors.push(e.message)),
  })
  const w = dom.window,
    d = w.document
  t.after(() => {
    w.close()
    assert.deepEqual(errors, [])
  })
  Object.assign(w, {
    company: fresh(),
    TextEncoder,
    TextDecoder,
    structuredClone,
    AbortController,
    AbortSignal,
    fetch: () => errors.push('network'),
  })
  w.eval(js.outputFiles[0].text)
  const btn = (name) => [...d.querySelectorAll('button')].find((b) => b.textContent.trim() === name)
  const box = (name) => d.querySelector('[aria-label="' + name + '"]')
  async function until(fn) {
    for (let i = 0; i < 300; i++) {
      if (fn()) return
      await wait(15)
    }
    assert.fail('missing ' + fn)
  }
  async function click(name) {
    const b = typeof name === 'string' ? btn(name) : name
    assert.ok(b && !b.disabled, 'not enabled ' + name)
    b.click()
    await wait(18)
  }
  await until(() => box('改进反馈'))
  assert.equal(btn('载入反馈示例'), undefined)
  const selectFeedback = async () => {
    await fillField(box('改进反馈'), '下次列出负责人和期限，补查风险，并且标明原文行号。')
    const items = d.querySelectorAll('.m46-signal input')
    assert.equal(items.length, 3)
    for (const input of items) await click(input)
  }
  await selectFeedback()
  await click('预演改进')
  assert.match(box('方案对比').textContent, /列出行动分工、补查待确认风险、附原文行号索引/)
  assert.ok(btn('启用新版本').disabled)
  await click(box('确认启用改进'))
  await click(d.querySelector('.m46-signal input'))
  assert.equal(box('预演结果'), null)
  await click('预演改进')
  assert.ok(btn('启用新版本').disabled)
  await click(box('确认启用改进'))
  await click('启用新版本')
  assert.equal(w.company.m46.tracks[0].active, 1)
  await selectFeedback()
  await click('预演改进')
  await click(box('确认启用改进'))
  await click('启用新版本')
  assert.equal(w.company.m46.tracks[0].active, 2)
  await click('启用 V1')
  await click('确认切换版本')
  assert.equal(w.company.m46.tracks[0].active, 1)
  await click('停用规则')
  await click('确认停用')
  assert.equal(btn('打开自主规划'), undefined)
  await click('启用 V2')
  await click('确认切换版本')
  await click('打开自主规划')
  assert.equal(w.target, 43)
  assert.equal(w.transfer, undefined)
  assert.equal(box('规划原文').value, '')
  assert.ok(w.events().some((e) => e.module === 46))
  await fillField(box('CEO 目标'), m.sample.goal)
  await fillField(box('规划资料名'), m.sample.name)
  await fillField(box('规划原文'), m.sample.text)
  assert.equal(d.querySelectorAll('.m43-rules input').length, 3)
  for (const item of d.querySelectorAll('.m43-rules input')) {
    assert.equal(item.checked, false)
    await click(item)
  }
  await click('生成计划')
  assert.equal(btn('开始执行').disabled, true)
  await click(box('授权本次计划'))
  await click('开始执行')
  await until(() => d.body.textContent.includes('## 原文行号索引'))
  assert.ok(w.events().some((e) => e.module === 43))
  assert.doesNotMatch(JSON.stringify(w.events()), /春季|小林|消防检查|青禾/)
})
