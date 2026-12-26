import assert from 'node:assert/strict'
import { resolveObjectURL } from 'node:buffer'
import { test } from 'node:test'
import { load } from './load.mjs'
import { projectDialog } from './goals-projects-fixture.mjs'

const { backup, restore } = await load('shared/domain/office/model.ts')
const { exampleSchedulePlan } = await load('frontend/modules/projects/application/scheduling.ts')
const { practiceCompany } = await load('frontend/demos/operationsDemo.ts')
const { reviewSample } = await load('frontend/modules/quality/application/review.ts')

test('M18 办公文件导入、计数、批注、另存、恢复和分权转交', async t => {
  const { c, ask, ports, orders, downloads } = projectDialog(t)
  const body = '目标金额为 36 元。'
  ports.attachment = new File([body], '报价.txt')
  const imported = await ask(18, 'import', '把我附上的报价文本导入公司专业办公，保留可编辑版本。')
  const id = imported.observation.id
  const first = { id, version: '1' }
  const file = () => c.m18.files.find(f => f.id === id)
  assert.equal(file().versions[0].content.text, body)
  const noted = await ask(18, 'comment', '在办公文档《报价》第一稿给小满批注“核对金额”。', {
    ...first, owner: '小满', note: '核对金额',
  })
  const comment = noted.observation.comment
  assert.equal(file().notes[0].id, comment)
  const view = await ask(18, 'read', '请只在对话里给我看办公文档《报价》第一稿和这版批注。', first)
  assert.match(view.receipt, /目标金额为 36 元。/)
  assert.match(view.receipt, /核对金额/)
  assert.doesNotMatch(JSON.stringify(view.observation), /目标金额|核对金额/)
  await ask(18, 'replace', '把办公文件《报价》第一稿里的 36 全部替换成 28。', { ...first, find: '36', replacement: '28' })
  assert.equal(file().versions[1].content.text, '目标金额为 28 元。')
  await ask(18, 'resolve', '《报价》里给小满的金额批注已处理，请标记解决。', { id, comment, state: 'done' })
  assert.equal(file().notes[0].resolved, true)
  await ask(18, 'restore', '请将《报价》的第一稿恢复为当前办公文件的新版本，保留第二稿。', { ...first, base: '2' })
  assert.equal(file().versions[2].parent, 1)
  const history = await ask(18, 'history', '查一下办公文档《报价》有哪些历史版本，批注解决了吗？', { id })
  assert.deepEqual(history.observation.versions.map(v => v.version), [1, 2, 3])
  assert.equal(history.observation.notes[0].resolved, true)
  const copy = await ask(18, 'duplicate', '把办公文件《报价》第一稿另存为独立副本《初始报价》，不要复制批注。', {
    ...first, title: '初始报价',
  })
  assert.notEqual(copy.observation.id, id)
  assert.equal(c.m18.files.find(f => f.id === copy.observation.id).notes.length, 0)
  const selected = { ...first, owner: '小满' }
  const dispatch = await ask(18, 'assign', '把办公文档《报价》第一稿交给小满，让她核对原报价。', {
    ...selected, goal: '核对原报价',
  })
  assert.equal(dispatch.result.root, 'isolated-order-1')
  assert.equal(orders[0].owner, c.staff[0].id)
  assert.equal(orders[0].material, body)
  const book = await ask(18, 'knowledge', '把办公文件《报价》第一稿收录进本机知识库，只授权小满。', selected)
  const doc = c.m15.docs.find(d => d.id === book.observation.id)
  assert.equal(doc.text, body)
  assert.deepEqual(doc.audience, { kind: 'employee', id: c.staff[0].id })
  await ask(18, 'meeting', '把《报价》最新办公稿带入新会议“定价会”，请小满和林夏讨论“最终金额”。', {
    id, version: '3', title: '定价会', names: '小满,林夏', topics: '最终金额',
  })
  assert.equal(c.m16.meetings[0].title, '定价会')
  assert.match(JSON.stringify(c.m16.meetings[0]), /目标金额为 36 元/)
  const sheet = await ask(18, 'save', '新建办公表格《账目》，金额这一列依次填 12、8，最后一格用公式求和。', {
    title: '账目', kind: 'xlsx', body: JSON.stringify([{ name: '金额', rows: [['12'], ['8'], ['=SUM(A1:A2)']] }]),
  })
  assert.equal(sheet.review, false)
  await ask(18, 'export', '导出《账目》第一版为带计算结果的 Markdown 文件。', {
    id: sheet.observation.id, version: '1', format: 'markdown',
  })
  assert.equal(downloads[0].name, '账目.md')
  assert.match(await downloads[0].blob.text(), /20/)
  assert.equal(restore(backup(c), []).m18.files.length, 3)
})

test('M18 按材料清单转存工作单，打印仅包含授权版本正文', async t => {
  const { c, ask, window } = projectDialog(t, await practiceCompany())
  const list = await ask(18, 'list', '列出专业办公里已有的文件和能复制进来的工作单材料。')
  const task = c.tasks.find(t => t.work?.body)
  const item = list.observation.materials.find(m => m.id === 'task:' + task.id)
  assert.ok(item)
  const copy = await ask(18, 'copy', '把这份已完成的本地工作单材料复制成新办公文件《任务留档》。', {
    source: item.id, title: '任务留档',
  })
  const id = copy.observation.id
  assert.equal(c.m18.files.find(f => f.id === id).versions[0].content.text, task.work.body)
  const pages = []
  const body = window.document.body
  const append = body.append.bind(body)
  t.mock.method(body, 'append', frame => {
    append(frame)
    frame.contentWindow.print = () => pages.push(frame.contentDocument.body.textContent)
  })
  const print = await ask(18, 'print', '请将办公文件《任务留档》第一稿送到系统打印对话框。', { id, version: '1' })
  assert.match(print.receipt, /已请求打印/)
  assert.deepEqual(pages, [task.work.body])
  assert.equal(body.querySelector('iframe'), null)
})

test('M18 预览与旋转只交给隔离浏览器，检查原图、绘制参数与下载内容', async t => {
  const { ask, ports, window, downloads } = projectDialog(t)
  const input = new File(['%PDF-1.4\n%%EOF'], '手册.pdf')
  ports.attachment = input
  const opened = []
  t.mock.method(window, 'open', (url, target, flags) => {
    assert.equal(target, '_blank')
    assert.equal(flags, 'noopener,noreferrer')
    opened.push(resolveObjectURL(url))
  })
  const schedule = globalThis.setTimeout
  t.mock.method(globalThis, 'setTimeout', (fn, delay, ...args) => delay === 60000
    ? schedule(fn, delay, ...args).unref() : schedule(fn, delay, ...args))
  const preview = await ask(18, 'preview', '直接在浏览器里预览我上传的 PDF 手册，不用导入。')
  assert.match(preview.receipt, /手册.pdf/)
  assert.equal(await opened[0].text(), await input.text())
  // JSDOM does not supply an image decoder or renderer. Only inspect calls at
  // this boundary, including the actual output bytes provided to download().
  const bitmap = { width: 3, height: 2, close: t.mock.fn() }
  const prior = Object.getOwnPropertyDescriptor(globalThis, 'createImageBitmap')
  const pixels = new Uint8Array([1, 3, 5, 7])
  ports.attachment = new File([pixels], '素材.png')
  Object.defineProperty(globalThis, 'createImageBitmap', { configurable: true, value: async blob => {
    assert.deepEqual(new Uint8Array(await blob.arrayBuffer()), pixels)
    return bitmap
  } })
  t.after(() => {
    if (prior) Object.defineProperty(globalThis, 'createImageBitmap', prior)
    else delete globalThis.createImageBitmap
  })
  const context = { translate: t.mock.fn(), rotate: t.mock.fn(), drawImage: t.mock.fn() }
  const canvas = window.HTMLCanvasElement.prototype
  t.mock.method(canvas, 'getContext', () => context)
  t.mock.method(canvas, 'toBlob', function (finish, type) {
    assert.deepEqual([this.width, this.height, type], [2, 3, 'image/png'])
    finish(new Blob(['rotated'], { type }))
  })
  await ask(18, 'rotate', '将上传的办公图片顺时针旋转九十度，下载一份新图片。', { angle: '90' })
  assert.deepEqual(context.rotate.mock.calls[0].arguments, [Math.PI / 2])
  assert.deepEqual(context.drawImage.mock.calls[0].arguments, [bitmap, -1.5, -1])
  assert.equal(bitmap.close.mock.callCount(), 1)
  assert.equal(downloads[0].name, '素材-旋转.png')
  assert.equal(await downloads[0].blob.text(), 'rotated')
})

test('M26、M27 复盘有依据，转部门后只保留清单，停用保留旧单记录', async t => {
  const { c, ask, downloads } = projectDialog(t, await practiceCompany())
  const list = await ask(26, 'list', '查一下哪些本地工作单和文章项目已有交付可做复盘。')
  const row = list.observation.items.find(r => r.approved && r.kind === 'task')
  const target = { kind: row.kind, id: row.id }
  const task = c.tasks.find(t => t.id === row.id)
  const department = c.staff.find(s => s.id === task.owner).dept
  const history = await ask(26, 'replay', '复盘刚才那份已验收工作单，回看分工和每一次版本变化。', target)
  assert.ok(history.observation.members.length > 0)
  assert.ok(!JSON.stringify(history.observation).includes(task.work.body))
  const first = await ask(26, 'detail', '把工作单复盘里第一件事的原始依据和正文单独展示给我。', {
    ...target, position: '1',
  })
  assert.ok(first.receipt.includes(history.observation.events[0].label))
  const name = '质检流程'
  const steps = '核对来源\n核对合计'
  const note = '应在交稿前查清客户引语授权。'
  const recap = await ask(26, 'record', '保存这份已验收工作单的复盘，命名为质检流程。下次先核对来源再核对合计，交稿前查清客户引语授权。', {
    ...target, version: String(row.version), name, steps, note,
  })
  assert.equal(c.m26.entries.find(e => e.id === recap.observation.id).note, note)
  const archived = { id: recap.observation.id }
  await ask(26, 'export', '把质检流程这份工作复盘下载给我，带上改进意见和验收清单。', archived)
  assert.ok((await downloads[0].blob.text()).includes(note))
  const transferred = await ask(26, 'transfer', '把质检流程复盘里的验收步骤转成所属部门的流程，不要带改进意见。', {
    ...archived, department,
  })
  const ref = { id: transferred.observation.id, version: '1' }
  assert.ok(!JSON.stringify(c.m27).includes(note))
  const routines = await ask(27, 'list', '帮我查查内容部有哪些流程，包含已经停用的。', { department })
  assert.ok(routines.observation.some(r => r.id === ref.id && r.name === name))
  await ask(27, 'attach', '把质检流程的第一版绑定到刚才那份团队交付工作单上。', { ...ref, task: target.id })
  assert.equal(c.m27.links[0].task, target.id)
  await ask(27, 'check', '将这份工作单自查清单的第二项勾为完成。', { task: target.id, step: '2', state: 'done' })
  const inspected = await ask(27, 'inspect', '查质检流程第一版的步骤，以及关联工作单的自查进度。', ref)
  assert.deepEqual(inspected.observation.steps, steps.split('\n'))
  assert.deepEqual(inspected.observation.tasks[0].checked, [2])
  const edited = await ask(27, 'save', '修订部门的质检流程，在原来两项后增加核对日期并保存新版。', {
    ...ref, department, name, steps: steps + '\n核对日期',
  })
  assert.equal(edited.observation.version, 2)
  await ask(27, 'disable', '停用第二版质检流程，原先的自查记录要保留。', { id: ref.id, version: '2' })
  const approved = restore(backup(c), []).m27
  assert.ok(approved.routines.find(r => r.id === ref.id).disabled)
  assert.equal(approved.links[0].version, 1)
  assert.deepEqual(approved.links[0].checked, [1])
})

test('M52、M56、M57 基于原句修复、评分和比较，保存并执行真实工作流', async t => {
  const { ask } = projectDialog(t)
  const review = await ask(52, 'review', '对照原文做开放日简报质量核查，修复错误的余位合计后再验一遍。', {
    goal: reviewSample.goal, reference: reviewSample.reference, body: reviewSample.text, repair: 'yes',
  })
  assert.ok(review.observation.repaired && review.observation.pass)
  assert.match(review.observation.text, /32 席/)
  const sample = { name: '送货试验', goal: '送货', reference: '周五送货。\n最多 2 次。', expected: ['周五送货'] }
  const grade = await ask(57, 'grade', '给送货简报按原句逐句评分，要求必须保留周五送货。', {
    goal: sample.goal, reference: sample.reference, body: '周五送货。', expected: sample.expected[0],
  })
  assert.equal(grade.observation.score, 100)
  assert.equal(grade.observation.pass, true)
  const compared = await ask(57, 'compare', '用同一份送货试题比较目标检索和首两句摘录两种策略的表现。', {
    left: 'match', right: 'lead', tasks: JSON.stringify([sample]),
  })
  assert.equal(compared.observation.status, 'done')
  assert.equal(compared.observation.total, 2)
  assert.doesNotMatch(JSON.stringify(compared.observation), /周五|送货/)
  const graph = JSON.stringify({
    nodes: [{ id: 'start', kind: 'input' }, { id: 'rule', kind: 'include', rule: '合计' }, { id: 'end', kind: 'output' }],
    edges: [{ from: 'start', to: 'rule' }, { from: 'rule', to: 'end' }],
  })
  const plan = await ask(56, 'plan', '检查从输入到筛选含合计的行再到输出的工作流，告诉我节点分几层。', { graph })
  assert.deepEqual(plan.observation.map(layer => layer.map(n => n.id)), [['start'], ['rule'], ['end']])
  const name = '提取合计'
  const template = await ask(56, 'template', '把这个只保留合计行的工作流保存为本机模板“提取合计”。', { name, graph })
  assert.match(template.receipt, /保存工作流模板/)
  const templates = await ask(56, 'list', '看看本机有哪些工作流模板，各自多少个节点。')
  assert.deepEqual(templates.observation, [{ name, nodes: 3 }])
  const run = await ask(56, 'run', '用提取合计模板实际处理这份账目，返回筛选出的文字。', {
    template: name, name: '账目', body: '仅供内部参考。\n合计 20 元。',
  })
  assert.match(run.receipt, /合计 20/)
  assert.doesNotMatch(run.receipt, /内部参考/)
})

test('M63–M67 排期、执行、逐稿审批、交付包核验和事件回放', async t => {
  const { c, ports, ask, downloads } = projectDialog(t)
  const example = exampleSchedulePlan(c)
  const steps = JSON.stringify(example.steps.map(s => ({ ...s, owner: c.staff.find(p => p.id === s.owner).name })))
  const estimated = await ask(63, 'estimate', '按最多三人并行试算读书会的四项排期任务总工期，先不要保存。', { steps, parallel: '3' })
  assert.equal(estimated.observation.minutes, 30)
  assert.equal(c.portfolio, undefined)
  const original = await ask(63, 'create', '用这份材料和四项分工新建山野书店读书会交付排期，截止到 2032 年 2 月 3 日 13 点 15 分。', {
    title: example.title, goal: example.goal, source: example.source, due: '2032-02-03T13:15', steps,
  })
  const id = original.observation.id
  const project = () => c.portfolio.projects.find(p => p.id === id)
  assert.equal(project().steps.length, 4)
  const duplicate = await ask(63, 'update', '把山野书店读书会的排期复制一份作为独立的备用排期。', {
    id, rev: '1', copy: 'yes', title: '备用排期',
  })
  assert.notEqual(duplicate.observation.id, id)
  const list = await ask(63, 'list', '列出所有交付排期，告诉我当前选中的是哪个，员工负荷如何。')
  assert.equal(list.observation.active, duplicate.observation.id)
  assert.equal(list.observation.projects.length, 2)
  assert.equal(list.observation.people.length, c.staff.length)
  await ask(63, 'select', '把当前交付排期切回原来的山野书店读书会。', { id })
  assert.equal(c.portfolio.active, id)
  const engine = 'local'
  const queue = await ask(64, 'inspect', '查读书会当前并行执行批次还能跑哪些任务，本机摘录有没有限制。', { id, engine })
  assert.deepEqual(queue.observation.queue, example.steps.map(s => s.id))
  const run = await ask(64, 'run', '用本机摘录并行执行读书会当前批次所有未完成任务。', {
    id, rev: String(queue.observation.rev), engine,
  })
  // The local extract engine calls no model and runs directly (M118).
  assert.equal(run.review, false)
  assert.match(run.receipt, /成功 4 项/)
  const inspected = await ask(65, 'inspect', '核查读书会第一项任务第一稿的引用、版本差异和审批阻碍。', {
    id, step: example.steps[0].id, version: '1',
  })
  assert.ok(inspected.observation.additions > 0)
  for (const step of example.steps) {
    const approved = await ask(65, 'decide', '批准读书会当前待审任务的第一稿，请按前置依赖顺序一稿一稿地核准。', {
      id, step: step.id, version: '1', decision: 'approve',
    })
    assert.equal(approved.review, true)
    assert.equal(project().states[step.id].phase, 'approved')
  }
  const packed = await ask(66, 'pack', '把读书会已批准的四份稿件打成交付压缩包并下载，不附完整原文。', { id })
  assert.match(downloads[0].name, /\.zip$/)
  assert.equal(project().events.at(-1).type, 'export')
  ports.attachment = new File([downloads[0].blob], downloads[0].name)
  const checked = await ask(66, 'verify', '请核验刚上传的交付压缩包，对照读书会当前批准版本确认一致。', { id })
  assert.ok(checked.observation.matchedProject && checked.observation.verified)
  assert.equal(checked.observation.tasks, 4)
  assert.ok(packed.receipt.includes(checked.observation.sha256))
  const playback = await ask(67, 'replay', '按事件顺序回放读书会项目进展，告诉我最后发生了什么。', { id })
  assert.equal(playback.observation.events.at(-1).type, 'export')
  await ask(67, 'export', '把读书会项目的脱敏回放统计下载给我。', { id })
  const summary = await downloads[1].blob.text()
  assert.equal(JSON.parse(summary).events.length, project().events.length)
  assert.doesNotMatch(summary, /山野书店|小满|林夏/)
})
