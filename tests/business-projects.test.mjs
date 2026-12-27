import assert from 'node:assert/strict'
import { test } from 'node:test'
import { load } from './load.mjs'

const base = 'frontend/modules/employees/application/business/'
const { projects } = await load(base + 'projects.ts')
const { inputFor } = await load(base + 'contracts.ts')
const { makeCompany, backup, restore } = await load('shared/domain/office/model.ts')
const { exampleSchedulePlan } = await load('frontend/modules/projects/application/scheduling.ts')
const { practiceCompany } = await load('frontend/demos/operationsDemo.ts')
const { reviewSample } = await load('frontend/modules/quality/application/review.ts')
const { packProject } = await load('frontend/modules/projects/application/packaging.ts')
const signal = new AbortController().signal

function fixture(c = makeCompany('项目检验', true)) {
  const items = new Map()
  const ports = {
    current: () => true, read: () => c, write: fn => { fn(c); return true }, decide: assert.fail,
    storage: { getItem: k => items.get(k) ?? null, setItem: (k, v) => items.set(k, v) },
  }
  async function prepare(id, name, args = {}) {
    const spec = projects.find(p => p.id === id).actions[name]
    const draft = { company: structuredClone(c), changes: [], shelf: null }
    const step = await spec.run({ c: draft.company, draft, ports, signal }, inputFor(spec, JSON.stringify(args)))
    return { ...step, draft }
  }
  async function apply(id, name, args) {
    const { draft, observation } = await prepare(id, name, args)
    if (draft.changes.length) {
      // Every staged change declares its effect in code (M118). Saving a version
      // and selecting a schedule keep earlier versions, so they run directly.
      assert.ok(draft.changes.every(change => typeof change.effect === 'string'))
      if ((id === 18 && name === 'save') || (id === 63 && name === 'select'))
        assert.ok(draft.changes.every(change => change.effect === 'local'))
      Object.assign(c, draft.company)
    }
    return observation
  }
  return { ports, prepare, apply, c }
}

test('业务 M18 导入和修改保留原文，批注绑定版本，工作表可计算，拒绝伪造字段和旧版本', async () => {
  const { c, ports, apply, prepare } = fixture()
  ports.attachment = new File(['目标金额为 36 元。'], '记录.txt')
  const { id } = await apply(18, 'import')
  const listed=await apply(18,'list',{title:'记'})
  assert.deepEqual(listed.files.map(f=>f.id),[id])
  assert.doesNotMatch(JSON.stringify(listed),/目标金额/)
  assert.deepEqual((await apply(18,'list',{title:'不存在'})).files,[])
  assert.deepEqual((await apply(18,'list')).files,listed.files)
  const v1 = { id, version: '1' }
  const owner = c.staff[0].name
  const { comment } = await apply(18, 'comment', { ...v1, owner, note: '核对金额' })
  const read = await prepare(18, 'read', v1)
  assert.doesNotMatch(JSON.stringify(read.observation), /目标金额|核对金额/)
  assert.match(await read.execute(signal), /核对金额/)
  await apply(18, 'replace', { ...v1, find: '36', replacement: '28' })
  await assert.rejects(apply(18, 'replace', { ...v1, find: '36' }), /新版本/)
  assert.equal(c.m18.files[0].versions[1].content.text, '目标金额为 28 元。')
  await apply(18, 'resolve', { id, comment, state: 'done' })
  await apply(18, 'restore', { ...v1, base: '2' })
  assert.equal(c.m18.files[0].versions[2].parent, 1)
  assert.equal(c.m18.files[0].notes[0].resolved, true)
  assert.doesNotMatch(JSON.stringify(await apply(18, 'history', { id })), /目标金额|核对金额/)
  const body = JSON.stringify([{ name: '金额', rows: [['12'], ['8'], ['=SUM(A1:A2)']] }])
  const sheet = await apply(18, 'save', { kind: 'xlsx', title: '账目', body })
  const output = await prepare(18, 'export', { id: sheet.id, version: '1', format: 'markdown' })
  assert.match(output.preview.join(' '), /20/)
  const slide = { title: '结果', body: '合计 20 元。' }
  await apply(18, 'save', { kind: 'pptx', title: '结果', body: JSON.stringify([slide]) })
  await assert.rejects(apply(18, 'save', { kind: 'pptx', title: '结果', body: JSON.stringify([{ ...slide, secret: 'x' }]) }), /其他字段/)
  assert.equal(restore(backup(c), []).m18.files.length, 3)
})

test('业务 M18 工作单材料与目录来源指向同一稿，过期稿次不能复制', async () => {
  const { c, apply } = fixture(await practiceCompany())
  const task=c.tasks.find(t=>t.state==='done' && t.work?.body)
  const items=(await apply(18,'list')).materials
  const source='task/'+task.id+'/'+task.round
  assert.ok(items.some(m=>m.id==='task:'+task.id))
  await assert.rejects(apply(18,'copy',{source:source+'0'}), /未找到/)
  const result=await apply(18,'copy',{source,title:'留档'})
  assert.equal(c.m18.files.find(f=>f.id===result.id).versions[0].content.text,task.work.body)
})

test('业务 M26 M27 复盘不传任务正文，流程仅含步骤，停用保留旧单自查', async () => {
  const { c, apply } = fixture(await practiceCompany())
  const row = (await apply(26, 'list')).items.find(r => r.approved && r.kind === 'task')
  const task = c.tasks.find(t => t.id === row.id)
  const target = { kind: row.kind, id: row.id }
  const department = c.staff.find(s => s.id === task.owner).dept
  assert.equal(row.department,department)
  const history = await apply(26, 'replay', target)
  assert.ok(history.members.length)
  assert.ok(!JSON.stringify(history).includes(task.work.body))
  const details = { ...target, name: '质检流程', note: '改进意见不进入部门清单', steps: '核对来源\n核对合计' }
  await assert.rejects(apply(26, 'record', { ...details, version: '100' }), /验收版本/)
  const recap = await apply(26, 'record', { ...details, version: String(row.version) })
  const { id } = await apply(26, 'transfer', { id: recap.id, department })
  const ref = { id, version: '1' }
  assert.doesNotMatch(JSON.stringify(c.m27), /改进意见/)
  await apply(27, 'attach', { ...ref, task: row.id })
  await apply(27, 'disable', ref)
  await assert.rejects(apply(27, 'save', { ...ref, department, name: '另一版', steps: '核对期限' }))
  await apply(27, 'check', { task: row.id, step: '2', state: 'done' })
  assert.deepEqual((await apply(27, 'inspect', ref)).tasks[0].checked, [2])
  assert.equal(restore(backup(c), []).m27.links[0].version, 1)
})

test('业务 M52 M57 评审可据原文修复，双策略报告只包含度量值', async () => {
  const { apply } = fixture()
  const args = { goal: reviewSample.goal, reference: reviewSample.reference, body: reviewSample.text }
  assert.equal((await apply(52, 'review', args)).pass, false)
  const revised = await apply(52, 'review', { ...args, repair: 'yes' })
  assert.equal(revised.pass, true)
  assert.match(revised.text, /32 席/)
  const office = (title, body) => apply(18, 'save', { title, kind: 'docx', body })
  const pair = { goal: reviewSample.goal, referenceFile: (await office('原文', args.reference)).id,
    file: (await office('初稿', args.body)).id }
  const fileReview = await apply(52, 'review', { ...pair, repair: 'yes' })
  assert.equal(fileReview.pass, true)
  assert.equal(fileReview.text, undefined)
  assert.doesNotMatch(JSON.stringify(await apply(57, 'grade', pair)), /上午主展厅/)
  const item = { name: '试验', reference: '周五送货。\n最多 2 次。', goal: '送货', expected: ['周五送货'] }
  const report = await apply(57, 'compare', { left: 'match', right: 'lead', tasks: JSON.stringify([item]) })
  assert.equal(report.total, 2)
  assert.equal(report.status, 'done')
  assert.doesNotMatch(JSON.stringify(report), /周五|送货/)
  await assert.rejects(apply(57, 'compare', { left: 'match', right: 'lead',
    tasks: JSON.stringify([{ ...item, expected: ['源外事实'] }]) }), /预期/)
})

test('业务 M56 真实条件与模板写入延后，变更模板使旧授权失效，错误图不执行', async () => {
  const { prepare, apply } = fixture()
  const edge = (from, to) => ({ from, to })
  const graph = JSON.stringify({ nodes: [{ id: 'start', kind: 'input' }, { id: 'rule', kind: 'include', rule: '合计' },
    { id: 'end', kind: 'output' }], edges: [edge('start', 'rule'), edge('rule', 'end')] })
  const name = '提取合计'
  const save = await prepare(56, 'template', { graph, name })
  assert.deepEqual(await apply(56, 'list'), [])
  await save.execute(signal)
  const data = { template: name, name: '账目', body: '仅供内部参考。\n合计 20 元。' }
  const run = await prepare(56, 'run', data)
  const result = await run.execute(signal)
  assert.match(result, /合计 20/)
  assert.doesNotMatch(result, /内部参考/)
  const doc = await apply(18, 'save', { title: '账目', body: data.body, kind: 'docx' })
  const evalPlan = await prepare(56, 'run', { template: name, name: '账目', file: doc.id, grade: 'yes', goal: '合计' })
  assert.match(await evalPlan.execute(signal), /评测/)
  const old = await prepare(56, 'run', data)
  await (await prepare(56, 'template', { name, remove: 'yes' })).execute(signal)
  await assert.rejects(old.execute(signal), /变化/)
  await assert.rejects(prepare(56, 'plan', { graph: graph.replace('include', 'unknown') }), /节点/)
})

test('业务 M63–M67 排期可试算，须核准后执行，版本审批和导出校验绑定前置，退回后回放保留失效原因', async () => {
  const { c, apply, prepare, ports } = fixture()
  const plan = exampleSchedulePlan(c)
  const steps = JSON.stringify(plan.steps.map(s => ({ ...s, owner: c.staff.find(w => w.id === s.owner).name })))
  const estimate = await apply(63, 'estimate', { steps, parallel: '3' })
  assert.equal(estimate.minutes, 30)
  const timing = JSON.stringify(JSON.parse(steps).map(({id,owner,minutes,deps})=>({id,owner,minutes,deps})))
  assert.deepEqual(await apply(63, 'estimate', { steps: timing, parallel: '3' }), estimate)
  await assert.rejects(prepare(63, 'create', { title:plan.title, goal:plan.goal, source:plan.source,
    due:'2032-02-03T13:15', steps:timing }), /title、kind 和 prompt/)
  assert.equal(c.portfolio, undefined)
  const { id } = await apply(63, 'create', { title: plan.title, goal: plan.goal, source: plan.source, due: '2032-02-03T13:15', steps })
  const batch = await apply(64, 'inspect', { id, engine:'local' })
  assert.equal(batch.canRun, true)
  assert.equal(batch.engine, 'local')
  assert.deepEqual(batch.tasks, plan.steps.map(s => ({
    id:s.id, title:s.title, owner:c.staff.find(w=>w.id===s.owner).name, deps:s.deps,
  })))
  const job = await prepare(64, 'run', { id, rev: '1', engine: 'local' })
  assert.equal(c.portfolio.projects[0].events.length, 1)
  ports.current = () => false
  await assert.rejects(job.execute(signal), /变化/)
  ports.current = () => true
  const approved = await prepare(64, 'run', { id, rev: '1', engine: 'local' })
  assert.match(await approved.execute(signal), /成功 4 项/)
  const empty = await apply(64, 'inspect', { id, engine:'local' })
  assert.equal(empty.canRun, false)
  assert.deepEqual(empty.tasks, [])
  const decision = (s, decision = 'approve', args = {}) => apply(65, 'decide', { id, step: s.id, version: '1', decision, ...args })
  await assert.rejects(decision(plan.steps.at(-1)), /依赖/)
  for (const s of plan.steps) await decision(s)
  const pkg = await prepare(66, 'pack', { id })
  assert.equal(pkg.observation.source, false)
  const { bytes, sha256 } = await packProject(c.portfolio.projects[0])
  ports.attachment = new File([bytes], '交付.zip')
  assert.equal((await apply(66, 'verify', { id })).sha256, sha256)
  await decision(plan.steps[0], 'return', { note: '核对原文' })
  await assert.rejects(pkg.execute(signal), /变化/)
  await assert.rejects(prepare(66, 'pack', { id }), /审批/)
  const history = await apply(67, 'replay', { id })
  assert.equal(history.summary.returns, 1)
  assert.equal(history.summary.invalidations, 1)
  assert.ok(history.events.at(-1).cause)
  assert.equal((await apply(67, 'replay', { id, position: '1' })).summary.returns, 0)
})

test('业务 M18 只转交指定版本并可另存，打印及预览须等核准，拒绝错误类型与伪造 PDF', async () => {
  const { c, apply, prepare, ports } = fixture()
  const { id } = await apply(18, 'save', { kind: 'docx', title: '报价', body: '报价 30 元' })
  const v1 = { id, version: '1' }
  await apply(18, 'replace', { ...v1, find: '30', replacement: '35' })
  const { draft } = await prepare(18, 'assign', { ...v1, owner: c.staff[0].name, goal: '核对原报价' })
  assert.equal(draft.assignment.material, '报价 30 元')
  const duplicate = await apply(18, 'duplicate', { ...v1, title: '旧报价' })
  assert.notEqual(duplicate.id, id)
  const print = await prepare(18, 'print', { id: duplicate.id, version: '1' })
  assert.match(print.preview.join(' '), /报价 30 元/)
  assert.doesNotMatch(JSON.stringify(print.observation), /报价/)
  ports.attachment = new File(['not pdf'], '报价.pdf')
  await assert.rejects(prepare(18, 'preview'), /文件头/)
  ports.attachment = new File(['%PDF-1.4'], '报价.pdf')
  await assert.rejects(prepare(18, 'rotate', { angle: '90' }), /图片类型/)
  const preview = await prepare(18, 'preview')
  ports.current = () => false
  await assert.rejects(preview.execute(signal), /授权/)
  await assert.rejects(print.execute(signal), /授权/)
})
