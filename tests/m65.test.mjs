import test from 'node:test'
import assert from 'node:assert/strict'
import { setTimeout as wait } from 'node:timers/promises'
import { build } from 'esbuild'
import { JSDOM, VirtualConsole } from 'jsdom'
import { load } from './load.mjs'

const [model, project, review] = await Promise.all(
  ['shared/domain/office/model.ts', 'shared/domain/projects/deliveryProject.ts', 'frontend/modules/projects/application/approval.ts'].map((k) => load(k)),
)
const {
  savePlan,
  activeProject,
  editProject,
  submitVersion,
  approved,
  validPortfolio,
  latest,
  limits,
} = project
const { approveStep, returnStep, reviseStep, approvalBlockers, approvalEvidence, approvalImpact, nextApproval } = review
const body = {
  facts: '当日开放 16 个名额。〔第 1 行〕',
  actions: '小满负责签到。〔第 3 行〕',
  brief: '名额为 16 个。〔第 1 行〕',
  final: '本次开放 16 个名额。〔第 1 行〕\n小满负责签到。〔第 3 行〕',
}
function fixture() {
  const c = model.makeCompany('市集测试', true)
  const plan = {
    title: '周末活动',
    goal: '核对活动事项',
    due: Date.now() + 86400000,
    source: '当日开放 16 个名额。\n\n小满负责签到。\n备用名额待确认。',
    steps: [
      ['facts', '名额', 'facts', []],
      ['actions', '签到', 'actions', []],
      ['brief', '摘要', 'summary', ['facts']],
      ['final', '交付简报', 'summary', ['brief', 'actions']],
    ].map(([id, title, kind, deps], i) => ({
      id,
      title,
      kind,
      owner: c.staff[i].id,
      prompt: '请核对' + title,
      minutes: 10,
      deps,
    })),
  }
  savePlan(c, plan)
  const p = editProject(c, activeProject(c), (draft) => {
    for (const step of draft.steps) submitVersion(draft, step.id, body[step.id], 'local')
  })
  return { c, p }
}

test('M65 · 原文按真实行号核对，空行、越界和重复标记可区分', () => {
  const r = approvalEvidence(
    '东厅\r\n\r\n西厅',
    '〔第3行〕〔第 1 行〕〔第3行〕〔第2行〕〔第0行〕〔第12行〕',
  )
  assert.deepEqual(r, { lines: ['东厅', '', '西厅'], cited: [1, 3], missing: ['2', '0', '12'] })
  const { p } = fixture()
  reviseStep(p, 'facts', 1, '未知数据〔第 10 行〕', true)
  assert.throws(() => approveStep(p, 'facts', 2, true), /引用/)
  assert.equal(p.states.facts.phase, 'review')
})

test('M65 · 必须按实际输入的指定版本逐项批准，拒绝过期或隐式授权', () => {
  const { p } = fixture()
  const fresh = structuredClone(p)
  assert.equal(nextApproval(p).id, 'facts')
  assert.deepEqual(approvalBlockers(p, p.steps[3], latest(p, 'final')), ['brief', 'actions'])
  assert.throws(() => approveStep(p, 'final', 1, true), /依赖/)
  assert.throws(() => approveStep(p, 'facts', 1, false), /核对/)
  assert.throws(() => approveStep(p, 'facts', 1, 1), /核对/)
  assert.throws(() => approveStep(p, 'facts', 2, true), /版本/)
  assert.throws(() => approveStep(p, 'toString', 1, true), /版本/)
  assert.throws(() => returnStep(p, 'actions', 1, '需改', false), /核对/)
  assert.throws(() => returnStep(p, 'actions', 1, '  ', true), /退回意见/)
  assert.throws(() => returnStep(p, 'actions', 1, '长'.repeat(limits.note + 1), true), /退回意见/)
  assert.throws(() => reviseStep(p, 'actions', 1, '不应生效', false), /核对/)
  assert.throws(() => reviseStep(p, 'actions', 1, body.actions, true), /尚未修改/)
  assert.deepEqual(p, fresh)
  for (const s of p.steps) approveStep(p, s.id, 1, true)
  assert.equal(approved(p), true)
  assert.equal(nextApproval(p), undefined)
  assert.throws(() => approveStep(p, 'facts', 1, true), /版本/)
  assert.equal(p.events.filter((e) => e.type === 'approve').length, 4)
})

test('M65 · 已批上游退回产生失效链，独立分支保留，人工修订不继承批准', () => {
  const { c, p } = fixture()
  for (const step of p.steps) approveStep(p, step.id, 1, true)
  const before = structuredClone(p.states.actions)
  assert.deepEqual(
    approvalImpact(p, 'facts').map((step) => step.id),
    ['brief', 'final'],
  )
  returnStep(p, 'facts', 1, '  补充备用名额  ', true)
  assert.equal(approved(p), false)
  assert.equal(p.states.facts.note, '补充备用名额')
  assert.equal(p.states.facts.phase, 'returned')
  assert.equal(p.states.brief.phase, 'stale')
  assert.equal(p.states.final.phase, 'stale')
  assert.equal(latest(p, 'final').body, body.final)
  assert.deepEqual(p.states.actions, before)
  assert.throws(() => approveStep(p, 'final', 1, true), /版本/)
  assert.throws(() => reviseStep(p, 'brief', 1, '不应跳过重跑', true), /版本/)
  const updated = reviseStep(p, 'facts', 1, body.facts + '\n备用名额待确认。〔第 4 行〕', true)
  assert.equal(updated.number, 2)
  assert.equal(updated.engine, 'manual')
  assert.equal(p.states.facts.phase, 'review')
  assert.equal(p.states.facts.versions[0].body, body.facts)
  assert.throws(() => approveStep(p, 'facts', 1, true), /版本/)
  approveStep(p, 'facts', 2, true)
  assert.deepEqual(approvalBlockers(p, p.steps[2], latest(p, 'brief')), ['facts'])
  for (const id of ['brief', 'final']) {
    submitVersion(p, id, '备用名额待确认。〔第 4 行〕', 'local')
    approveStep(p, id, 2, true)
  }
  assert.equal(approved(p), true)
  assert.deepEqual(p.states.actions, before)
  assert.ok(validPortfolio(c.portfolio))
  const restored = model.restore(model.backup(c), [])
  const again = activeProject(restored)
  assert.equal(approved(again), true)
  assert.ok(
    again.events.some((e) => e.type === 'return' && e.version === 1 && e.note === '补充备用名额'),
  )
})

test('M65 · 直接编辑批准稿也会阻断交付，过期项目快照无法提交', () => {
  const { c, p } = fixture()
  const old = structuredClone(p)
  const updated = editProject(c, p, (draft) => {
    for (const step of draft.steps) approveStep(draft, step.id, 1, true)
    reviseStep(draft, 'brief', 1, '请核实备用名额。', true)
  })
  assert.equal(updated.states.brief.phase, 'review')
  assert.equal(updated.states.final.phase, 'stale')
  assert.equal(updated.states.facts.phase, 'approved')
  assert.equal(updated.states.actions.phase, 'approved')
  assert.equal(approved(updated), false)
  assert.ok(validPortfolio(c.portfolio))
  const snapshot = structuredClone(c)
  assert.throws(() => editProject(c, old, (draft) => approveStep(draft, 'brief', 2, true)))
  assert.deepEqual(c, snapshot)
})

const script = (
  await build({
    stdin: {
      loader: 'tsx',
      resolveDir: process.cwd(),
      contents: `
 import Panel from './frontend/modules/projects/views/ApprovalPanel'
 import {createRoot} from 'react-dom/client'
 const root=createRoot(document.querySelector('main'))
 window.paint=()=>root.render(<Panel c={window.current} mutate={window.commit} navigate={id=>window.dest=id} canWrite={()=>!window.stale}/>)
 `,
    },
    bundle: true,
    write: false,
    format: 'iife',
    jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"production"' },
  })
).outputFiles[0].text
async function panel(t, c) {
  const errors = []
  const dom = new JSDOM('<main></main>', {
    url: 'https://offline.invalid/',
    runScripts: 'outside-only',
    virtualConsole: new VirtualConsole().on('jsdomError', (e) => errors.push(e.message)),
  })
  const w = dom.window,
    d = w.document
  w.fetch = () => assert.fail('审批不应联网')
  w.structuredClone = structuredClone
  w.current = c
  w.commit = (fn) => {
    const next = structuredClone(w.current)
    fn(next)
    w.current = next
    w.paint()
    return true
  }
  t.after(() => {
    w.close()
    assert.deepEqual(errors, [])
  })
  w.eval(script)
  w.paint()
  const get = (label) =>
    d.querySelector('[aria-label="' + label + '"]') ??
    [...d.querySelectorAll('button')].find((x) => x.textContent.trim() === label)
  const until = async (fn, name) => {
    for (let i = 0; i < 240; i++) {
      const x = fn()
      if (x) return x
      await wait(10)
    }
    assert.fail(name + ' · ' + d.body.textContent.slice(-640))
  }
  const usable = (label) => until(() => get(label) && !get(label).disabled && get(label), label)
  const click = async (...labels) => {
    for (const label of labels) {
      const field = await usable(label)
      field.click()
      await wait(12)
    }
  }
  const fill = async (label, value) => {
    const field = await usable(label)
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value').set.call(field, value)
    field.dispatchEvent(
      new w.Event(field.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }),
    )
    await wait(12)
  }
  await until(() => d.querySelector('button'), '挂载面板')
  return { w, d, get, click, fill, until, usable, read: () => activeProject(w.current) }
}

test('M65 · 从原文审批到打包，每项单独确认，撤回时展示跨层影响', async (t) => {
  const { w, d, get, click, fill, until, read, usable } = await panel(t, fixture().c)
  assert.ok(get('前往交付打包').disabled)
  await click('审阅 交付简报')
  assert.ok(get('确认本次审批').disabled)
  await click('原文依据')
  assert.match(get('原文逐行核对').textContent, /签到/)
  assert.doesNotMatch(get('原文逐行核对').textContent, /待确认/)
  assert.match(d.body.textContent, /引用稿/)
  await click('展开全部原文')
  assert.match(get('原文逐行核对').textContent, /待确认/)
  await click('审阅 名额')
  for (const id of ['facts', 'actions', 'brief', 'final']) {
    const box = await usable('确认本次审批')
    assert.equal(box.checked, false)
    assert.ok(get('批准此版本').disabled)
    await click('确认本次审批', '批准此版本')
    await until(() => read().states[id].phase === 'approved', id)
  }
  await click('前往交付打包')
  assert.equal(w.dest, 66)
  await click('审阅 名额', '退回修改')
  assert.match(d.querySelector('.m65-warn').textContent, /交付简报/)
  assert.match(d.querySelector('.m65-warn').textContent, /摘要/)
  assert.doesNotMatch(d.querySelector('.m65-warn').textContent, /签到/)
  assert.ok(get('确认退回').disabled)
  await fill('退回意见', '请补充')
  assert.ok(get('审阅 签到').disabled)
  assert.ok(get('查看稿件版本').disabled)
  assert.ok(get('前往交付打包').disabled)
  await click('确认本次退回')
  await fill('退回意见', '请补充原文')
  assert.ok(!get('确认本次退回').checked)
  await click('确认本次退回', '确认退回')
  await until(() => get('前往交付打包').disabled, '审批撤销')
  assert.equal(read().states.facts.note, '请补充原文')
  await click('返回并行执行')
  assert.equal(w.dest, 64)
})

test('M65 · 查看差异、审阅旧稿与存档失效时均不跨版本套用确认', async (t) => {
  const { w, d, get, click, fill, until, read } = await panel(t, fixture().c)
  await click('编辑新版本')
  await fill('修订正文', body.facts + '\n备用名额待确认。〔第 4 行〕')
  await click('确认保存新版本', '保存新版本')
  await until(() => get('逐行对比'), '新增版本')
  await click('逐行对比')
  assert.match(get('逐行版本对比').textContent, /备用名额/)
  await click('确认本次审批')
  await fill('查看稿件版本', '1')
  assert.ok(!get('批准此版本'))
  assert.ok(!get('编辑新版本'))
  await click('回到最新版')
  assert.ok(!get('确认本次审批').checked)
  w.stale = true
  await click('确认本次审批', '批准此版本')
  await until(() => d.querySelector('[role=alert]'), '拒绝过期写入')
  assert.equal(read().states.facts.phase, 'review')
  assert.ok(!get('确认本次审批').checked)
})

test('M65 · 任务正在重跑时阻止审批，已退回的下游也列入修订影响范围', () => {
  const { c, p } = fixture()
  returnStep(p, 'brief', 1, '仍需核对', true)
  assert.deepEqual(
    approvalImpact(p, 'facts').map((s) => s.id),
    ['brief'],
  )
  const running = editProject(c, p, (draft) =>
    project.record(draft, { type: 'start', step: 'brief', engine: 'local', at: Date.now() }),
  )
  const before = structuredClone(c)
  assert.throws(
    () => editProject(c, running, (draft) => approveStep(draft, 'actions', 1, true)),
    /执行/,
  )
  assert.throws(
    () => editProject(c, running, (draft) => reviseStep(draft, 'brief', 1, '更新', true)),
    /执行/,
  )
  assert.throws(
    () => editProject(c, running, (draft) => returnStep(draft, 'facts', 1, '需更新', true)),
    /执行/,
  )
  assert.deepEqual(c, before)
})

test('M65 · 审批与失效在同一事务写入，空间不足保留整份原项目', () => {
  const { c, p } = fixture()
  for (const step of p.steps) approveStep(p, step.id, 1, true)
  while (p.events.length < limits.events - 1) project.record(p, { type: 'export', at: Date.now() })
  assert.ok(validPortfolio(c.portfolio))
  const snapshot = structuredClone(c)
  assert.throws(
    () => editProject(c, p, (draft) => returnStep(draft, 'facts', 1, '核对来源', true)),
    /已满/,
  )
  assert.throws(
    () => editProject(c, p, (draft) => reviseStep(draft, 'facts', 1, '增加内容', true)),
    /已满/,
  )
  assert.deepEqual(c, snapshot)
})

test('M65 · 审批中切换到同一份备份恢复的另一公司时拒绝写入', async (t) => {
  const { w, d, click, until, read } = await panel(t, fixture().c)
  await click('确认本次审批')
  w.current = { ...structuredClone(w.current), id: 'second' }
  await click('批准此版本')
  const alert = await until(() => d.querySelector('[role=alert]'), '拒绝跨公司写入')
  assert.match(alert.textContent, /公司/)
  assert.equal(read().states.facts.phase, 'review')
})
