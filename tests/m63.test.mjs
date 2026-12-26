import { busyTask } from './office-work.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { setTimeout as wait } from 'node:timers/promises'
import { build } from 'esbuild'
import { JSDOM, VirtualConsole } from 'jsdom'
import { load } from './load.mjs'

const [planner, project, model] = await Promise.all(
  ['frontend/modules/projects/application/scheduling.ts', 'shared/domain/projects/deliveryProject.ts', 'shared/domain/office/model.ts'].map((x) => load(x)),
)
const {
  exampleSchedulePlan,
  blankSchedulePlan,
  seededSchedulePlan,
  scheduleSteps,
  scheduleLocalTime,
  parseScheduleTime,
  withoutScheduleStep,
  staffScheduleStatus,
  draftSchedulePlan,
  scheduleLocked,
} = planner
const { activeProject, savePlan, editProject, submitVersion } = project
const t0 = Date.UTC(2026, 11, 18, 4, 10)
const company = () => model.makeCompany('山野演练', true)
const demo = () => exampleSchedulePlan(company(), t0)
function slot(result, id) {
  const row = result.slots.find((b) => b.id === id)
  assert.ok(row, id)
  return row
}

test('M63 · 读书会三路并行汇合，关键路径、投入与各支线可延后时间可核对', () => {
  const plan = demo(),
    { steps } = plan
  const frozen = structuredClone(plan)
  const result = scheduleSteps(steps)
  assert.deepEqual([result.minutes, result.effort, result.peak], [30, 55, 3])
  assert.deepEqual(
    result.slots.map((row) => [row.id, row.start, row.end, row.slack, row.critical]),
    [
      ['facts', 0, 20, 0, true],
      ['actions', 0, 15, 5, false],
      ['risks', 0, 10, 10, false],
      ['summary', 20, 30, 0, true],
    ],
  )
  const dual = scheduleSteps(steps, 2)
  assert.equal(dual.minutes, 35)
  assert.equal(slot(dual, 'risks').waitReason, 'capacity')
  assert.equal(slot(dual, 'risks').waitingFor, 'actions')
  assert.equal(scheduleSteps(steps, 1).minutes, 55)
  assert.deepEqual(plan, frozen)
  steps[1].minutes = 20
  assert.ok(slot(scheduleSteps(steps), 'actions').critical)
  assert.ok(slot(scheduleSteps(steps), 'facts').critical)
})

test('M63 · 同人串行且按就绪次序补位，资源等待不会引入额外传阅', () => {
  const { steps } = demo()
  steps[1].owner = steps[0].owner
  const a = scheduleSteps(steps)
  assert.equal(a.peak, 2)
  assert.equal(a.minutes, 45)
  assert.equal(slot(a, 'actions').start, 20)
  assert.equal(slot(a, 'actions').waitReason, 'owner')
  assert.deepEqual(steps[1].deps, [])
  steps[2].deps = ['facts']
  const b = scheduleSteps([...steps].reverse())
  assert.equal(slot(b, 'facts').start, 15)
  assert.equal(slot(b, 'risks').start, 35)
  assert.equal(slot(b, 'summary').start, 45)
  assert.equal(b.minutes, 55)
})

test('M63 · 非法排期被拒绝，循环报告具体路径，移除步骤清理所有引用', () => {
  const { steps } = demo()
  for (const n of [0, -1, 4, 1.2, NaN]) assert.throws(() => scheduleSteps(steps, n), /并行/)
  for (const minutes of [0, -1, 1.5, 1441, NaN, Infinity])
    assert.throws(() => scheduleSteps([{ ...steps[0], minutes }]), /整数分钟/)
  assert.throws(() => scheduleSteps([]), /任务/)
  assert.throws(() => scheduleSteps([steps[0], steps[0]]), /重复/)
  assert.throws(() => scheduleSteps(steps.slice(1)), /找不到前置/)
  assert.throws(() => scheduleSteps([{ ...steps[0], owner: '' }]), /执行人/)
  assert.throws(() => scheduleSteps([{ ...steps[0], deps: ['facts', 'facts'] }]), /重复/)
  steps[0].deps = ['summary']
  assert.throws(() => scheduleSteps(steps), /核对活动信息 → 汇编店长简报 → 核对活动信息/)
  steps[0].deps = []
  steps[1].deps = ['facts']
  const rest = withoutScheduleStep(steps, 'facts')
  assert.deepEqual(
    rest.map((s) => s.deps),
    [[], [], ['actions', 'risks']],
  )
  assert.equal(scheduleSteps(rest).minutes, 25)
  assert.equal(steps[1].deps.length, 1)
  assert.throws(() => withoutScheduleStep([steps[0]], 'facts'), /一项/)
})

test('M63 · 截止时间以本机分钟精度往返，拒绝空值、无效日期和隐式换日', () => {
  const plan = demo()
  assert.equal(new Date(plan.due).getHours(), 18)
  assert.equal(parseScheduleTime(scheduleLocalTime(t0)), t0)
  assert.equal(parseScheduleTime(scheduleLocalTime(plan.due)), plan.due)
  assert.equal(scheduleLocalTime(NaN), '')
  for (const bad of ['', 'bad', '2026-02-30T12:00', '2026-11-28T24:00', '2026-10-01'])
    assert.ok(Number.isNaN(parseScheduleTime(bad)))
})

test('M63 · 空白、转交、示例草稿互不影响，跳过忙碌员工及缺少本地权限者', () => {
  const c = company()
  c.tasks.push(busyTask(c.staff[0].id))
  c.staff[1].agent = { tools: [], model: null, system: '' }
  c.duty = { ledger: { jobs: [{ status: 'running', owner: c.staff[2].id }] } }
  assert.equal(staffScheduleStatus(c, c.staff[0]).busy, true)
  assert.equal(staffScheduleStatus(c, c.staff[1]).canExtract, false)
  assert.equal(staffScheduleStatus(c, c.staff[2]).busy, true)
  const seeded = seededSchedulePlan(c, { name: '新稿', goal: '新目标', text: '原文' }, t0)
  assert.deepEqual([seeded.title, seeded.goal, seeded.source], ['新稿', '新目标', '原文'])
  assert.equal(seeded.steps.length, 4)
  assert.ok(seeded.steps.every((s) => s.owner === c.staff[3].id))
  assert.equal(scheduleSteps(seeded.steps).minutes, 55)
  assert.equal(c.portfolio, undefined)
  const empty = model.makeCompany('尚未招聘', false)
  const blank = blankSchedulePlan(empty, t0)
  assert.equal(blank.source, '')
  assert.equal(blank.steps[0].owner, '')
  assert.throws(() => savePlan(empty, exampleSchedulePlan(empty, t0)), /执行人/)
})

test('M63 · 修改保持项目编号，旧版和已启动项目不能覆盖，复制不带执行记录，可恢复公司存档', () => {
  const c = company()
  const initial = savePlan(c, exampleSchedulePlan(c, t0), undefined, t0)
  const planned = draftSchedulePlan(initial)
  planned.steps[3].deps.pop()
  assert.equal(initial.steps[3].deps.length, 3)
  const updated = savePlan(c, planned, initial, t0 + 1000)
  assert.equal(updated.id, initial.id)
  assert.equal(updated.rev, 2)
  assert.throws(() => savePlan(c, planned, initial), /版本/)
  const started = editProject(c, updated, (p) =>
    submitVersion(p, 'facts', '有署名的交稿', 'manual', t0 + 2000),
  )
  assert.equal(scheduleLocked(started), true)
  assert.throws(() => savePlan(c, planned, started), /已启动/)
  const copy = savePlan(c, draftSchedulePlan(started), undefined, t0 + 3000)
  assert.notEqual(copy.id, updated.id)
  assert.equal(copy.events.length, 1)
  assert.equal(copy.states.facts.versions.length, 0)
  assert.equal(c.portfolio.projects.length, 2)
  assert.deepEqual(model.restore(model.backup(c), []).portfolio, c.portfolio)
  assert.equal(activeProject(c).id, copy.id)
})

const bundle = (
  await build({
    stdin: {
      loader: 'tsx',
      resolveDir: process.cwd(),
      contents: `
 import {createRoot} from 'react-dom/client'
 import {makeCompany} from './shared/domain/office/model'
 import {savePlan,submitVersion,editProject} from './shared/domain/projects/deliveryProject'
 import {exampleSchedulePlan} from './frontend/modules/projects/application/scheduling'
 import Planner from './frontend/modules/projects/views/SchedulingPanel'
 const root=createRoot(document.querySelector('main'))
 let c=makeCompany('门店',true)
 function mutate(fn){
   const next=structuredClone(c)
   fn(next)
   c=next
   render()
   return true
 }
 function render(){
   window.data=c
   root.render(<Planner c={c} seed={window.incoming} mutate={mutate} canWrite={()=>!window.block} navigate={id=>window.screen=id} />)
 }
 window.handoff=seed=>{ window.incoming=seed; render() }
 window.init=(started=false)=>{
   if(started){
     const prev=savePlan(c,exampleSchedulePlan(c))
     editProject(c,prev,p=>submitVersion(p,'facts','初稿','manual'))
   }
   render()
 }
`,
    },
    write: false,
    bundle: true,
    format: 'iife',
    jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"production"' },
  })
).outputFiles[0].text

async function panel(t, started = false, seed) {
  const errors = []
  const dom = new JSDOM('<main></main>', {
    url: 'https://local.invalid/',
    runScripts: 'outside-only',
    pretendToBeVisual: true,
    virtualConsole: new VirtualConsole().on('jsdomError', (e) => errors.push(e.message)),
  })
  const w = dom.window
  Object.assign(w, { structuredClone, TextEncoder, TextDecoder })
  w.fetch = () => {
    throw Error('不能发起网络请求')
  }
  w.eval(bundle)
  w.incoming = seed
  w.init(started)
  const d = w.document
  t.after(() => {
    w.close()
    assert.deepEqual(errors, [])
  })
  const find = (label) =>
    d.querySelector('[aria-label="' + label + '"]') ??
    Array.from(d.querySelectorAll('button')).find((b) => b.textContent.trim() === label)
  async function until(test, label = '') {
    for (let i = 0; i < 250; i++) {
      const result = test()
      if (result) return result
      await wait(12)
    }
    assert.fail(label + ': ' + d.body.textContent.slice(-280))
  }
  async function press(label) {
    const btn = await until(() => {
      const b = find(label)
      return b && !b.disabled && b
    }, label)
    btn.click()
    await wait(14)
  }
  async function fill(label, value) {
    const input = find(label)
    assert.ok(input && !input.disabled, label)
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value').set.call(input, value)
    input.dispatchEvent(
      new w.Event(input.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }),
    )
    await wait(14)
  }
  await until(() => find('项目名称'))
  return { w, d, find, until, press, fill }
}

test('M63 · 面板展示并发试算与循环警告，授权前仅保存草稿，旧页无法覆盖', async (t) => {
  const { w, d, find, until, press, fill } = await panel(t)
  assert.equal(find('项目名称').value, '')
  assert.ok(find('保存排期').disabled)
  const { title, goal, source } = exampleSchedulePlan(w.data)
  w.handoff({ name: title, goal, text: source })
  await until(() => find('项目名称').value === '山野书店读书会')
  assert.equal(find('任务标题').value, '核对关键事实')
  assert.match(find('排期概览').textContent, /30 分钟/)
  await fill('试算并行人数', '1')
  await until(() => find('排期概览').textContent.includes('55 分钟'))
  await press('依赖任务 4')
  await until(() => d.body.textContent.includes('循环依赖'))
  assert.ok(find('保存排期').disabled)
  assert.equal(find('排期概览'), undefined)
  await press('依赖任务 4')
  await fill('截止时间', scheduleLocalTime(Date.now() - 86400000))
  await until(() => d.body.textContent.includes('请选择将来的截止时间'))
  await fill('截止时间', scheduleLocalTime(Date.now() + 300000))
  await until(() => d.body.textContent.includes('预计超期'))
  assert.equal(w.data.portfolio, undefined)
  w.block = true
  await press('保存排期')
  await until(() => d.body.textContent.includes('存档已过期'))
  assert.equal(w.data.portfolio, undefined)
  w.block = false
  await press('保存排期')
  await until(() => find('前往并行执行'))
  const p = activeProject(w.data)
  assert.equal(p.events.length, 1)
  assert.equal(p.states.facts.phase, 'pending')
  await fill('任务标题', '活动概况')
  await until(() => !find('前往并行执行'))
  await press('撤销修改')
  await press('取消')
  assert.equal(find('任务标题').value, '活动概况')
  await press('保存排期')
  await until(() => activeProject(w.data).rev === 2)
  assert.equal(activeProject(w.data).id, p.id)
  assert.equal(activeProject(w.data).steps[0].title, '活动概况')
  await press('前往并行执行')
  assert.equal(w.screen, 64)
})

test('M63 · 已执行计划只读，复制后增删改与换序不影响原始项目', async (t) => {
  const { w, find, press, fill, until } = await panel(t, true)
  const original = structuredClone(activeProject(w.data))
  assert.ok(find('项目资料').disabled)
  assert.ok(!find('保存排期'))
  await press('复制为新项目')
  await until(() => !find('任务标题').disabled)
  assert.match(find('项目名称').value, /副本/)
  await press('添加任务')
  await until(() => find('任务标题').value === '')
  await fill('任务标题', '校对')
  await fill('任务要求', '校对三份稿件')
  await fill('任务类型', 'summary')
  await fill('预计分钟', '7')
  await press('依赖任务 1')
  await press('上移任务')
  await until(() => find('选择任务 4 校对'))
  await press('选择任务 1 核对活动信息')
  await press('删除任务')
  await press('确认')
  await until(() => find('选择任务 3 校对'))
  await press('保存排期')
  await until(() => w.data.portfolio.projects.length === 2)
  const s = activeProject(w.data).steps
  assert.deepEqual([s[2].kind, s[2].minutes, s[2].deps.length], ['summary', 7, 0])
  assert.deepEqual(s[3].deps, ['actions', 'risks'])
  assert.deepEqual(structuredClone(w.data.portfolio.projects[1]), original)
})

test('M63 · 转交种子建立独立新草稿，不再展示样例替换入口', async (t) => {
  const seed = { name: '店务交接', text: '只读这段资料。', goal: '制作店务交接简报。' }
  const { w, find, press, until } = await panel(t, true, seed)
  const original = structuredClone(activeProject(w.data))
  assert.equal(find('项目资料').value, seed.text)
  assert.equal(find('项目名称').value, seed.name)
  assert.equal(find('载入读书会示例'), undefined)
  await press('保存排期')
  await until(() => w.data.portfolio.projects.length === 2)
  assert.equal(activeProject(w.data).source, seed.text)
  assert.deepEqual(structuredClone(w.data.portfolio.projects[1]), original)
})

test('M63 · 含交错依赖的 10 项任务始终满足并发上限、人员互斥和先后约束', () => {
  const steps = Array.from({ length: 10 }, (_, i) => ({
    id: String(i),
    owner: String(i % 4),
    title: '任务' + i,
    minutes: [5, 5, 12, 8, 3][i % 5],
    deps: [[], [], [], [], ['0', '1'], ['1'], ['4', '2'], ['3'], ['5', '6'], ['8', '7']][i],
  }))
  for (const limit of [1, 2, 3]) {
    for (const order of [steps, [...steps].reverse()]) {
      const result = scheduleSteps(order, limit)
      assert.equal(result.slots.length, 10)
      assert.ok(result.peak <= limit)
      assert.ok(result.slots.some((s) => s.critical))
      for (const step of steps) {
        const s = slot(result, step.id)
        assert.ok(s.slack >= 0 && s.end - s.start === step.minutes)
        assert.ok(step.deps.every((d) => slot(result, d).end <= s.start))
        const active = result.slots.filter((t) => t.start <= s.start && s.start < t.end)
        assert.ok(active.length <= limit)
        assert.equal(new Set(active.map((t) => steps[Number(t.id)].owner)).size, active.length)
      }
    }
  }
})

test('M63 · 空白页手工建单、改派、撤销修改和取消删除', async (t) => {
  const { w, find, press, fill, until } = await panel(t)
  await fill('项目名称', '兑换台值班')
  await fill('项目目标', '给值班员打印一份安排。')
  await fill('项目资料', '本周日由小孙负责值班。')
  await fill('任务标题', '整理值班安排')
  await fill('任务类型', 'actions')
  await fill('执行人', w.data.staff[1].id)
  await fill('任务要求', '提取值班人。')
  await press('保存排期')
  await until(() => find('前往并行执行'))
  const first = activeProject(w.data)
  assert.equal(first.steps[0].owner, w.data.staff[1].id)
  assert.ok(find('删除任务').disabled)
  await press('添加任务')
  await press('删除任务')
  await press('取消')
  await until(() => find('选择任务 2 未命名任务'))
  await press('撤销修改')
  await press('确认')
  await until(() => find('前往并行执行'))
  assert.equal(find('项目名称').value, '兑换台值班')
  assert.equal(find('任务标题').value, '整理值班安排')
  assert.equal(find('执行人').value, w.data.staff[1].id)
  assert.equal(activeProject(w.data).rev, 1)
})
