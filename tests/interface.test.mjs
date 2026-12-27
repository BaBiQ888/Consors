import { fillProject, fillPrivate, fillMission } from './office-inputs.mjs'
import { load } from './load.mjs'
import { openDuty } from '../backend/dist/modules/workforce/application/duty.js'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { html, run, wait } from './browser-fixture.mjs'
import { config, gatewayPage, createHandler } from '../backend/dist/http/gateway.js'
test('create a blank company, set up staff, edit and switch without mixing data', async (t) => {
  const { d, click, val, company, all } = await run(t)
  assert.equal(all('.pin[data-office-owner]').length, 4)
  assert.equal(all('.manager-pin').length, 1)
  await click('创建公司')
  val('name', '早安科技')
  all('.templates button')[1].click()
  await wait()
  await click('创建并进入')
  assert.equal(company().staff.length, 0)
  await click('创建部门')
  val('name', '技术部')
  await click('确认创建')
  await click('招聘员工')
  val('name', '阿树')
  val('role', '技术主管')
  await click('确认入职')
  assert.equal(company().staff[0].seat, 'D1')
  await click('员工', 'nav button')
  await click('招聘员工')
  val('name', '小乔')
  val('role', '工程师')
  val('boss', company().staff[0].id)
  await click('确认入职')
  assert.equal(company().staff[1].boss, company().staff[0].id)
  await click('档案', '.staff-views button')
  await click('编辑档案')
  assert.equal(all('aside, dialog').length, 0)
  assert.equal(d.activeElement.name, 'name')
  assert.ok(d.querySelector('.employee-panel form [name="role"]'))
  val('role', '待确认')
  await click('取消编辑')
  assert.equal(company().staff[1].role, '工程师')
  await click('编辑档案')
  val('role', '前端工程师')
  await click('保存档案')
  assert.equal(company().staff[1].role, '前端工程师')
  assert.equal(all('aside').length, 0)
  assert.match(d.querySelector('.employee-panel dl').textContent, /前端工程师/)
  d.querySelector('.brand').click()
  await wait()
  all('.company')[0].click()
  await wait()
  assert.equal(company().name, '小满工作室')
  assert.equal(company().staff.length, 4)
})
test('员工历史在头顶翻页、查看项目和任务、返回及切换员工，不打开侧栏', async (t) => {
  const { firstSave, addTask } = await load('shared/domain/office/model.ts')
  const { startMeeting, cancelProject, roles } = await load('shared/domain/collaboration/project.ts')
  const state = firstSave()
  const c = state.companies[0]
  const [a, b] = c.staff
  const now = 1_800_000_000_000
  for (let i = 1; i <= 7; i++) addTask(c, a.id, '初稿第' + i + '版', now + i)
  addTask(c, b.id, '校对目录', now)
  const ids = Object.fromEntries(roles.map((role, i) => [role, c.staff[i].id]))
  const project = startMeeting(c, { ids, title: '周会', goal: '核对初稿', due: '明早', limit: 2 },
    'meeting', '周会.md', '- 周五交付。 〔第 1 行〕', now)
  cancelProject(c, project, now + 10)
  const ui = await run(t, state)
  const { d, all, click } = ui
  await click('查看' + a.name)
  await click('历史', '.staff-views button')
  const panel = d.querySelector('.employee-panel')
  assert.equal(all('.employee-panel .task-row').length, 6)
  assert.doesNotMatch(panel.textContent, /校对目录|初稿第1版/)
  await click('更多任务记录')
  assert.equal(all('.employee-panel .task-row').length, 7)
  panel.querySelector('.project-card').click()
  await wait()
  assert.match(panel.querySelector('.meeting-room').textContent, /周会/)
  assert.equal(all('aside, dialog').length, 0)
  await click('返回历史记录')
  const list = panel.querySelector('.employee-scroll')
  list.scrollTop = 360
  all('.employee-panel .task-row').at(-1).click()
  await wait()
  assert.equal(list.scrollTop, 0)
  assert.match(panel.querySelector('.employee-detail').textContent, /初稿第1版.*仅供查看/)
  assert.equal(all('aside, dialog').length, 0)
  await click('收起员工小窗')
  await click('展开' + a.name)
  assert.equal(d.activeElement.textContent, '返回历史记录')
  d.activeElement.dispatchEvent(new ui.w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
  await wait()
  assert.equal(list.scrollTop, 360)
  assert.equal(all('.employee-panel .task-row').length, 7)
  all('.employee-panel .task-row')[0].click()
  await wait()
  await click('查看' + b.name)
  await click('历史', '.staff-views button')
  assert.match(d.querySelector('.employee-panel').textContent, /校对目录/)
  assert.doesNotMatch(d.querySelector('.employee-panel').textContent, /初稿第|返回历史记录/)
  assert.equal(all('aside, dialog').length, 0)
  assert.deepEqual(ui.company().tasks, c.tasks)
})
test('historical tasks remain read-only after reload and never reserve an employee', async (t) => {
  const { firstSave, addTask } = await load('shared/domain/office/model.ts')
  const state = firstSave()
  const c = state.companies[0]
  const person = c.staff.find((p) => p.name === '阿言')
  addTask(c, person.id, '请写一篇公众号首发文章', 1_800_000_000_000)
  const expected = JSON.stringify(c.tasks)
  let ui = await run(t, state)
  await ui.click('查看阿言')
  assert.doesNotMatch(ui.d.querySelector('.employee-panel').textContent, /查看当前任务|暂停任务|演示任务/)
  assert.doesNotMatch(ui.btn('查看阿言').textContent, /工作中|待验收/)
  await ui.advance(60000)
  ui = await run(t, ui.state())
  await ui.click('项目', 'nav button')
  const row = ui.d.querySelector('.task-row')
  assert.match(row.textContent, /历史记录/)
  assert.equal(row.querySelector('.meter'), null)
  row.click()
  await wait()
  assert.match(ui.d.querySelector('aside').textContent, /仅供查看/)
  assert.doesNotMatch(
    ui.d.querySelector('aside').textContent,
    /模拟执行|演示回执|继续任务|暂停任务|取消任务|验收通过|退回修改/,
  )
  await ui.advance(60000)
  assert.equal(JSON.stringify(ui.company().tasks), expected)
})
test('desk collision, undo, add decoration and reload, camera controls and pet actions', async (t) => {
  const ui = await run(t)
  await ui.click('布置', 'nav button')
  await ui.click('向右')
  assert.equal(ui.company().items[0].x, -1.75)
  await ui.click('向右')
  await ui.click('向右')
  assert.equal(ui.company().items[0].x, -1.5)
  assert.match(ui.d.querySelector('.toast').textContent, /位置重叠/)
  await ui.click('撤销')
  assert.equal(ui.company().items[0].x, -1.75)
  await ui.click('添加绿植')
  assert.equal(ui.company().items.length, 5)
  await ui.click('完成布置')
  const restored = await run(t, ui.state())
  assert.equal(restored.company().items[0].x, -1.75)
  assert.equal(restored.company().items.length, 5)
  await restored.click('放大')
  assert.match(restored.d.querySelector('.camera').textContent, /116%/)
  restored.d.querySelector('.brand').click()
  await wait()
  await restored.click('摸摸橘子')
  assert.match(restored.d.querySelector('.toast').textContent, /呼噜声/)
  await restored.click('逗逗豆包')
  assert.match(restored.d.querySelector('.toast').textContent, /豆包/)
})
test('3D ray picks, dragging the desktop, panning, and pet reactions use the actual scene', async (t) => {
  const ui = await run(t)
  const canvas = ui.d.querySelector('canvas')
  const point = (x, y, z, editing = false) => {
    x -= 3
    const a = 0.38,
      cos = Math.cos(a),
      sin = Math.sin(a),
      elevation = 0.633
    // The stacked floor reserves space for previews. The layout editor
    // still uses the full viewport and hides the neighboring floors.
    const px = (editing ? 1 : 0.77) * Math.min(
      700 / (cos * 20.4 + sin * 11.4 + 0.9),
      540 / ((sin * 20.4 + cos * 11.4) * Math.sin(elevation) + 4.5 * Math.cos(elevation) + 1.1),
    )
    return [
      350 + (x * cos - z * sin) * px,
      270 + ((x * sin + z * cos) * Math.sin(elevation) - (y - 1.49) * Math.cos(elevation)) * px,
    ]
  }
  async function gesture(from, to = from) {
    for (const [name, pos] of [
      ['pointerdown', from],
      ['pointermove', to],
      ['pointerup', to],
    ]) {
      canvas.dispatchEvent(
        new ui.w.MouseEvent(name, { clientX: pos[0], clientY: pos[1], bubbles: true, button: 0 }),
      )
    }
    await wait()
  }
  await ui.click('姓名标签')
  assert.equal(ui.all('.manager-pin').length, 0)
  await gesture(point(10.33, 1.6, -4.05))
  assert.equal(ui.d.activeElement.id, 'manager-message')
  await ui.click('关闭', '.manager-panel button')
  await gesture(point(10.33, 1.05, -3))
  assert.equal(ui.d.activeElement.id, 'company-request')
  await ui.click('关闭', '.manager-panel button')
  await ui.click('姓名标签')
  await gesture(point(-2, 1.65, 1.94))
  assert.equal(ui.d.querySelector('.office-person h2')?.textContent, '阿言')
  await gesture(point(4.42, 0.59, 3.15))
  assert.match(ui.d.querySelector('.toast').textContent, /豆包/)
  await gesture(point(-4.23, 0.53, 4.02))
  assert.match(ui.d.querySelector('.toast').textContent, /橘子/)
  await ui.click('布置', 'nav button')
  assert.equal(ui.all('.manager-pin').length, 0)
  await gesture(point(-2, 0.99, -0.2, true), point(-1.5, 0.99, -0.2, true))
  assert.equal(ui.company().items[0].x, -1.5)
  await ui.click('完成布置')
  ui.render(500)
  const original = ui.btn('查看阿言').style.left
  await gesture([38, 75], [99, 91])
  ui.render(800)
  assert.notEqual(ui.btn('查看阿言').style.left, original)
  await ui.click('重置视角')
  ui.render(1050)
  assert.equal(ui.btn('查看阿言').style.left, original)
})
test('idle behaviour is interrupted by an authorized employee assignment', async (t) => {
  const bridge = mockGateway()
  const ui = await run(t, undefined, bridge)
  for (let i = 1; i <= 38; i++) ui.render(200 + i * 250)
  await wait()
  assert.match(ui.btn('查看小满').textContent, /走动中|冲咖啡/)
  await ui.click('查看小满')
  await ui.click('交代工作', '.staff-views button')
  await ui.click('私聊交付')
  await ui.click('模型写作')
  await fillPrivate(ui)
  assert.equal(bridge.pending.length, 0)
  ui.d.querySelector('.grant input').click()
  await wait()
  await ui.click('发送并执行')
  assert.equal(bridge.pending.length, 1)
  ui.render(10000)
  await wait()
  assert.match(ui.btn('查看小满').textContent, /工作中/)
  await ui.click('停止执行')
  assert.equal(ui.company().tasks[0].state, 'stopped')
  bridge.complete(0, '已经停止')
})

test('Pi private task: explicit grant, edit the Markdown, download exact bytes, accept and restore', async (t) => {
  const ui = await run(t)
  await ui.click('查看阿言')
  await ui.click('交代工作', '.staff-views button')
  await ui.click('私聊交付')
  await fillPrivate(ui)
  assert.equal(ui.d.querySelector('.grant input').checked, false)
  await ui.click('保存为待授权')
  assert.equal(ui.company().tasks[0].state, 'blocked')
  assert.ok(!JSON.stringify(ui.state()).includes('首篇文章采用真实用户故事开场'))
  await ui.advance(60000)
  assert.equal(ui.company().tasks[0].state, 'blocked')
  await ui.click('补充授权')
  assert.ok(ui.d.querySelector('[aria-label="参考资料"]').value.includes('阿禾'))
  ui.d.querySelector('.grant input').click()
  await wait()
  await ui.click('发送并执行')
  await wait()
  const job = ui.company().tasks[0]
  assert.equal(job.state, 'review', job.work?.message)
  assert.match(job.work.body, /阿禾负责/)
  assert.equal(job.work.trace.filter((v) => v === '读取资料').length, 1)
  assert.ok(!JSON.stringify(ui.state()).includes('# 小满工作室选题会记录'))
  ui.d.querySelector('.file-card').click()
  await wait()
  const edit = ui.d.querySelector('[aria-label="Markdown 正文"]')
  const updated = edit.value + '\n\n审核备注：暂不发布。'
  Object.getOwnPropertyDescriptor(ui.w.HTMLTextAreaElement.prototype, 'value').set.call(
    edit,
    updated,
  )
  edit.dispatchEvent(new ui.w.Event('input', { bubbles: true }))
  await wait()
  await ui.click('保存修改')
  await ui.click('下载 .md')
  assert.match(ui.downloads[0].name, /\.md$/)
  assert.equal(await ui.downloads[0].blob.text(), updated)
  await ui.click('验收通过')
  assert.equal(ui.company().tasks[0].state, 'done')
  const restored = await run(t, ui.state())
  await restored.click('项目', 'nav button')
  restored.d.querySelector('.task-row').click()
  await wait()
  assert.equal(restored.company().tasks[0].work.body, updated)
  assert.equal(restored.company().tasks[0].state, 'done')
})
test('offline release does not mislabel model availability or send pending tasks', async (t) => {
  const ui = await run(t)
  await ui.click('私聊交付')
  await ui.click('模型写作')
  assert.match(ui.d.querySelector('dialog').textContent, /模型服务尚未连接/)
  await ui.click('本地摘录')
  await fillPrivate(ui)
  await ui.click('保存为待授权')
  await ui.click('取消任务')
  assert.equal(ui.company().tasks[0].state, 'stopped')
  assert.equal(ui.company().tasks[0].work.body, undefined)
  await ui.click('重新提交')
  assert.equal(ui.d.querySelector('[aria-label="参考资料"]').value, '')
})
function mockGateway(env = {}) {
  const settings = config({ CONSORS_MODEL: 'local-test', ...env })
  const pending = []
  const handle = createHandler(
    settings,
    html,
    async (_url, init) =>
      new Promise((resolve) => {
        pending.push({ resolve, request: JSON.parse(init.body) })
      }),
  )
  const fetch = (url, opts) => {
    const listener = new AbortController()
    opts.signal.addEventListener('abort', () => listener.abort(), { once: true })
    return handle(
      new Request(settings.origin + url, {
        ...opts,
        signal: listener.signal,
        headers: { ...opts.headers, host: new URL(settings.origin).host, origin: settings.origin },
      }),
    )
  }
  return {
    html: gatewayPage(html, settings),
    fetch,
    pending,
    complete: (idx, text) =>
      pending[idx].resolve(
        Response.json({
          choices: [{ message: { content: text } }],
          usage: { prompt_tokens: 312, completion_tokens: 68 },
        }),
      ),
  }
}
async function submitModel(ui) {
  await ui.click('查看阿言')
  await ui.click('交代工作', '.staff-views button')
  await ui.click('私聊交付')
  await ui.click('模型写作')
  await fillPrivate(ui)
  ui.d.querySelector('.grant input').click()
  await wait()
  await ui.click('发送并执行')
  await wait()
}
test('served HTML + Pi + local gateway: a late response stays in the company that requested it', async (t) => {
  const bridge = mockGateway(),
    ui = await run(t, undefined, bridge)
  await submitModel(ui)
  assert.equal(bridge.pending.length, 1)
  assert.equal(ui.company().tasks[0].state, 'doing')
  await ui.advance(90000)
  assert.equal(ui.company().tasks[0].state, 'doing')
  await ui.click('创建公司')
  ui.val('name', '第二家公司')
  await ui.click('创建并进入')
  bridge.complete(0, '只属于小满的稿件。')
  await wait()
  await wait()
  assert.equal(ui.company().tasks.length, 0)
  assert.ok(!JSON.stringify(ui.company()).includes('小满的稿件'))
  const original = ui.state().companies[0].tasks[0]
  assert.equal(original.state, 'review')
  assert.match(original.work.body, /只属于小满/)
  assert.deepEqual(original.work.usage, { input: 312, output: 68 })
})
test('cancel and retry: a late model response cannot replace a fresh local report', async (t) => {
  const bridge = mockGateway(),
    ui = await run(t, undefined, bridge)
  await submitModel(ui)
  await ui.click('停止执行')
  assert.equal(ui.company().tasks[0].state, 'stopped')
  await ui.click('重新提交')
  await ui.click('本地摘录')
  await fillPrivate(ui)
  ui.d.querySelector('.grant input').click()
  await wait()
  await ui.click('发送并执行')
  const fresh = ui.company().tasks[0]
  assert.equal(fresh.state, 'review')
  bridge.complete(0, '过期稿件')
  await wait()
  await wait()
  assert.equal(ui.company().tasks[0].work.body, fresh.work.body)
  assert.equal(ui.company().tasks[0].round, 2)
})
test('a model error remains visible, retryable, and never changes into a demo result', async (t) => {
  const bridge = mockGateway(),
    ui = await run(t, undefined, bridge)
  await submitModel(ui)
  bridge.pending[0].resolve(new Response('private-error', { status: 401 }))
  await wait()
  await ui.advance(60000)
  assert.equal(ui.company().tasks[0].state, 'failed')
  assert.match(ui.d.querySelector('.chat-in').textContent, /密钥无效/)
  assert.doesNotMatch(JSON.stringify(ui.state()), /private-error/)
  assert.equal(ui.company().tasks[0].work.body, undefined)
  await ui.click('重新提交')
  assert.equal(ui.d.querySelector('.grant input').checked, false)
})
test('a file selection clears earlier consent and produces a traceable custom document', async (t) => {
  const ui = await run(t)
  await ui.click('私聊交付')
  await fillPrivate(ui)
  ui.d.querySelector('.grant input').click()
  await wait()
  const file = new File(
    ['# 例会\n周五上线。\n小米负责调整图标。\n价格待最终审核确认。'],
    '例会.txt',
    {
      type: 'text/plain',
    },
  )
  const input = ui.d.querySelector('input[aria-label="参考文件"]')
  Object.defineProperty(input, 'files', { value: [file] })
  input.dispatchEvent(new ui.w.Event('change', { bubbles: true }))
  await wait()
  assert.equal(ui.d.querySelector('.grant input').checked, false)
  ui.d.querySelector('.grant input').click()
  await wait()
  await ui.click('发送并执行')
  await wait()
  const work = ui.company().tasks[0].work
  assert.match(work.body, /小米负责调整图标。 〔第 3 行〕/)
  assert.match(work.body, /例会.txt/)
  assert.doesNotMatch(work.body, /阿禾负责/)
  assert.equal(work.sourceName, '例会.txt')
})

async function convene(ui) {
  await ui.click('会议', 'nav button')
  ui.d.querySelector('.project-entry').click()
  await wait()
  await fillProject(ui)
  assert.equal(ui.btn('立项并开会').disabled, true)
  ui.d.querySelector('.grant input').click()
  await wait()
  await ui.click('立项并开会')
  await wait()
  assert.equal(
    ui.company().projects?.[0]?.stage,
    'meeting',
    ui.d.querySelector('.error')?.textContent,
  )
}

function typeInto(ui, selector, text) {
  const el = ui.d.querySelector(selector)
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, text)
  el.dispatchEvent(new ui.w.Event('input', { bubbles: true }))
}

test('M3 CEO chairs a meeting from the office, chooses a sourced story and downloads the team files', async (t) => {
  const ui = await run(t)
  await convene(ui)
  assert.equal(ui.all('.post').length, 0)
  assert.doesNotMatch(ui.d.querySelector('.meeting-room').textContent, /继续讨论|秒后继续/)
  await ui.click('办公室', 'nav button')
  ui.render(1000)
  await wait()
  assert.match(ui.btn('进入会议室').textContent, /4 人/)
  await ui.click('进入会议室')
  const pick = ui.d.querySelector('[aria-label="点名"]')
  pick.value = 'designer'
  pick.dispatchEvent(new ui.w.Event('change', { bubbles: true }))
  await ui.click('请反驳')
  typeInto(ui, '[aria-label="群聊消息"]', '可以用很长的标题吗？')
  await wait()
  await ui.click('发送消息')
  assert.equal(ui.company().projects[0].stage, 'meeting')
  assert.match(ui.d.querySelector('[role=log]').textContent, /@阿禾 请反驳/)
  await ui.advance(90000)
  assert.deepEqual(ui.company().projects[0].posts.map((m) => m.by), ['CEO'])
  assert.equal(ui.company().projects[0].round, 0)
  assert.equal(ui.company().projects[0].tasks, undefined)
  await ui.click('CEO 拍板')
  ui.all('.choice')[1].click()
  await wait()
  assert.equal(ui.btn('确认并派工').disabled, true)
  ui.d.querySelector('.candidate button').click()
  await wait()
  await ui.click('确认并派工')
  await wait()
  const project = ui.company().projects[0]
  assert.equal(project.stage, 'review', project.error)
  assert.equal(project.decision.route, 'story')
  assert.match(project.tasks.editor.output, /虚构演示/)
  assert.match(project.tasks.designer.output, /用户的故事/)
  await ui.click('分工')
  assert.equal(ui.all('.handoff').length, 4)
  await ui.click('查看交付')
  assert.equal(ui.d.querySelector('dialog canvas').width, 1200)
  await ui.click('正文', 'dialog button')
  await ui.click('下载正文.md')
  assert.equal(await ui.downloads[0].blob.text(), project.tasks.editor.output)
  await ui.click('纪要', 'dialog button')
  await ui.click('下载纪要.md')
  assert.match(await ui.downloads[1].blob.text(), /可以用很长的标题吗/)
  await ui.click('验收并归档')
  const reload = await run(t, ui.state())
  await reload.click('项目', 'nav button')
  await reload.click('已完成', '.tabs button')
  await reload.click('打开项目' + project.title)
  await reload.click('查看交付')
  assert.equal(reload.company().projects[0].stage, 'archived')
  assert.deepEqual(reload.company().projects[0].tasks, project.tasks)
})

test('M3 reload holds the vote, then cancels a model assignment safely before the late result', async (t) => {
  const ui = await run(t)
  await convene(ui)
  await ui.advance(30100)
  assert.equal(ui.company().projects[0].stage, 'meeting')
  await ui.click('结束讨论')
  assert.equal(ui.company().projects[0].stage, 'decision')
  const bridge = mockGateway()
  const next = await run(t, ui.state(), bridge)
  await next.advance(600000)
  assert.equal(next.company().projects[0].tasks, undefined)
  await next.click('进入会议室')
  await next.click('CEO 拍板')
  assert.equal(next.d.querySelector('.grant input').checked, false)
  next.d.querySelector('.grant input').click()
  await wait()
  await next.click('确认并派工')
  assert.equal(bridge.pending.length, 1)
  assert.equal(next.company().projects[0].stage, 'writing')
  assert.doesNotMatch(JSON.stringify(bridge.pending[0].request), /Consors 产品手册 · 示例资料/)
  await next.click('取消项目')
  await next.click('确认取消项目')
  bridge.complete(0, '# 迟到的结果')
  await wait()
  assert.equal(next.company().projects[0].stage, 'cancelled')
  assert.ok(!JSON.stringify(next.state()).includes('迟到的结果'))
  await next.click('查看阿言')
  await next.click('交代工作', '.staff-views button')
  await next.click('私聊交付')
})

test('M3 charged generation needs opt-in, late output stays with the original company and design reads its title', async (t) => {
  const bridge = mockGateway(),
    ui = await run(t, undefined, bridge)
  await convene(ui)
  await ui.click('结束讨论')
  await ui.click('CEO 拍板')
  assert.equal(bridge.pending.length, 0)
  ui.d.querySelector('.grant input').click()
  await wait()
  await ui.click('确认并派工')
  assert.equal(bridge.pending.length, 1)
  await ui.click('创建公司')
  ui.val('name', '新工作室')
  await ui.click('创建并进入')
  bridge.complete(0, '# 这份稿件来自编辑\n\n交付正文。')
  await wait()
  await wait()
  assert.ok(!JSON.stringify(ui.company()).includes('交付正文'))
  const v = ui.state().companies[0].projects[0]
  assert.equal(v.stage, 'review', v.error)
  assert.equal(v.tasks.designer.output, '这份稿件来自编辑')
  assert.deepEqual(v.usage, { input: 312, output: 68 })
  assert.equal(bridge.pending.length, 1)
})

test('M3 a named model reply consumes one authorized turn and never triggers paid writing', async (t) => {
  const bridge = mockGateway(),
    ui = await run(t, undefined, bridge)
  await convene(ui)
  const pick = ui.d.querySelector('[aria-label="点名"]')
  pick.value = 'designer'
  pick.dispatchEvent(new ui.w.Event('change', { bubbles: true }))
  await wait()
  typeInto(ui, '[aria-label="群聊消息"]', '如果文章没有案例，封面怎么画？')
  await wait()
  assert.equal(bridge.pending.length, 0)
  ui.d.querySelector('.reply-consent input').click()
  await wait()
  await ui.click('发送消息')
  assert.equal(bridge.pending.length, 1)
  const input = JSON.parse(bridge.pending[0].request.messages[1].content)
  assert.equal(input.role, '设计师')
  assert.match(input.task, /如果文章没有案例/)
  assert.doesNotMatch(input.source, /Consors 产品手册 · 示例资料/)
  assert.equal(ui.btn('CEO 拍板').disabled, true)
  await ui.advance(40000)
  assert.equal(ui.company().projects[0].stage, 'meeting')
  assert.equal(ui.company().projects[0].round, 0)
  const restored = await run(t, ui.state(), bridge)
  const interrupted = restored.company().projects[0]
  assert.equal(interrupted.stage, 'meeting')
  assert.match(interrupted.error, /未自动重发/)
  assert.deepEqual(interrupted.posts.map((m) => m.by), ['CEO'])
  bridge.complete(0, '可以用三步流程图，避免暗示有客户背书。')
  await wait()
  await wait()
  const project = ui.company().projects[0]
  assert.equal(project.stage, 'meeting')
  assert.equal(project.round, 1)
  const reply = project.posts.at(-1)
  assert.equal(reply.by, 'designer')
  assert.deepEqual(reply.usage, { input: 312, output: 68 })
  assert.equal(reply.text, '可以用三步流程图，避免暗示有客户背书。')
  await ui.click('CEO 拍板')
  assert.equal(ui.d.querySelector('dialog .grant input').checked, false)
  await ui.click('确认并派工')
  await wait()
  assert.equal(ui.company().projects[0].stage, 'review')
  assert.equal(bridge.pending.length, 1)
})

test('M3 a failed writing attempt is visible and retries only the original jobs', async (t) => {
  const bridge = mockGateway(),
    ui = await run(t, undefined, bridge)
  await convene(ui)
  await ui.click('结束讨论')
  await ui.click('CEO 拍板')
  ui.d.querySelector('dialog .grant input').click()
  await wait()
  await ui.click('确认并派工')
  const initial = ui.company().projects[0]
  bridge.pending[0].resolve(new Response('secret upstream error', { status: 401 }))
  await wait()
  await wait()
  const failed = ui.company().projects[0]
  assert.equal(failed.stage, 'failed')
  assert.match(failed.error, /密钥无效/)
  assert.equal(failed.tasks.designer.attempts, 0)
  assert.doesNotMatch(JSON.stringify(failed), /secret upstream error/)
  await ui.click('重试交付')
  await ui.click('确认重试')
  await wait()
  const fresh = ui.company().projects[0]
  assert.equal(bridge.pending.length, 1)
  assert.equal(fresh.stage, 'review')
  assert.equal(fresh.tasks.editor.id, initial.tasks.editor.id)
  assert.equal(fresh.tasks.designer.id, initial.tasks.designer.id)
  assert.equal(fresh.tasks.editor.attempts, 2)
  assert.equal(fresh.tasks.designer.attempts, 1)
})

test('M3 all four actors sit at the meeting table, then leave when the meeting is cancelled', async (t) => {
  const ui = await run(t)
  await convene(ui)
  for (let i = 1; i <= 40; i++) ui.render(200 + i * 240)
  await wait()
  assert.equal(ui.all('.pin[hidden]').length, 4)
  assert.ok(parseFloat(ui.btn('进入会议室').style.left) > 0)
  await ui.click('取消项目')
  await ui.click('确认取消项目')
  ui.render(10500)
  await wait()
  assert.equal(ui.all('.pin[hidden]').length, 0)
  assert.equal(ui.all('[data-pin="meeting"]').length, 0)
  assert.equal(ui.company().projects[0].stage, 'cancelled')
})

async function briefAndDeliver(ui) {
  await convene(ui)
  await ui.click('CEO 拍板')
  await ui.click('确认并派工')
  await wait()
  assert.equal(ui.company().projects[0].stage, 'review')
  await ui.click('查看交付')
}
async function choose(ui, label, value) {
  const el = ui.d.querySelector('[aria-label="' + label + '"]')
  assert.ok(el, label)
  el.value = value
  el.dispatchEvent(new ui.w.Event('change', { bubbles: true }))
  await wait()
}
test('M4 comment directly on a paragraph, revise, compare, approve, download and recover an earlier version', async (t) => {
  const ui = await run(t)
  await briefAndDeliver(ui)
  await ui.click('正文', 'dialog button')
  await ui.click('批注第 3 行')
  assert.equal(ui.d.querySelector('[aria-label="批注位置"]').value, '3')
  typeInto(ui, '[aria-label="给编辑的批注"]', '先讲核对引语的困难。')
  await wait()
  await ui.click('提交返工')
  await wait()
  const v = ui.company().projects[0].review.versions
  assert.equal(v.length, 2)
  assert.equal(v[1].feedback.line, 3)
  assert.equal(v[1].cover, 1)
  await ui.click('对比', 'dialog button')
  assert.match(ui.d.querySelector('.changes .add').textContent, /核对一句引语/)
  await ui.click('编辑正文')
  typeInto(ui, '[aria-label="编辑项目正文"]', v[1].body.replace(/^# .+/, '# 新的首发标题'))
  await wait()
  await ui.click('保存为新版本')
  assert.equal(ui.company().projects[0].review.versions[2].cover, 3)
  await choose(ui, '选择正文版本', '2')
  await ui.click('验收并归档')
  await ui.click('下载正文.md')
  assert.equal(await ui.downloads[0].blob.text(), v[1].body)
  assert.match(ui.downloads[0].name, /V2-已批准/)
  const reloaded = await run(t, ui.state())
  await reloaded.click('文件中心')
  typeInto(reloaded, '[aria-label="搜索文件"]', '阿禾')
  await choose(reloaded, '文件状态', '已批准')
  assert.equal(reloaded.all('.shelf-row').length, 1)
  reloaded.d.querySelector('.shelf-row').click()
  await wait()
  assert.equal(reloaded.d.querySelector('[aria-label="选择正文版本"]').value, '2')
  await choose(reloaded, '选择正文版本', '1')
  await reloaded.click('恢复为新版本')
  await reloaded.click('确认恢复')
  const p = reloaded.company().projects[0]
  assert.equal(p.stage, 'review')
  assert.equal(p.review.versions.at(-1).body, v[0].body)
  assert.equal(p.review.versions.length, 4)
  assert.deepEqual(
    p.review.approvals.map((x) => x.version),
    [2],
  )
})
test('M4 the CEO opts in to a department writing style, the next project uses it, and revocation only affects future projects', async (t) => {
  const ui = await run(t)
  await briefAndDeliver(ui)
  await ui.click('验收并归档')
  assert.equal(ui.company().preferences, undefined)
  await choose(ui, '部门开头偏好', 'summary')
  await ui.click('确认记住')
  const rule = ui.company().preferences[0]
  assert.equal(rule.dept, '内容部')
  await ui.click('关闭', 'dialog button')
  await briefAndDeliver(ui)
  const second = ui.company().projects[0]
  assert.equal(second.preference, rule.id)
  assert.match(second.tasks.editor.output, /先看能解决的问题/)
  assert.match(ui.d.querySelector('.preference-note').textContent, /让灵感走到首稿/)
  await ui.click('关闭', 'dialog button')
  await ui.click('员工', 'nav button')
  await ui.click('撤销偏好')
  assert.ok(ui.company().preferences[0].revoked)
  await briefAndDeliver(ui)
  assert.equal(ui.company().projects[0].preference, undefined)
  assert.doesNotMatch(ui.company().projects[0].tasks.editor.output, /先看能解决的问题/)
  assert.equal(ui.company().projects[1].preference, rule.id)
})
test('M4 cancelled model revision never overwrites a newer draft and new feedback always resets authorization', async (t) => {
  const bridge = mockGateway(),
    ui = await run(t, undefined, bridge)
  await briefAndDeliver(ui)
  await ui.click('批注返工')
  await choose(ui, '返工方式', 'model')
  ui.d.querySelector('dialog .grant input').click()
  await wait()
  typeInto(ui, '[aria-label="给编辑的批注"]', '按批注精简两句')
  await wait()
  assert.equal(ui.btn('提交返工').disabled, true)
  ui.d.querySelector('dialog .grant input').click()
  await wait()
  await ui.click('提交返工')
  assert.equal(bridge.pending.length, 1)
  const req = JSON.parse(bridge.pending[0].request.messages[1].content)
  assert.equal(req.source, ui.company().projects[0].review.versions[0].body)
  assert.match(req.task, /按批注精简两句/)
  await ui.click('撤回返工')
  await ui.click('编辑正文')
  typeInto(ui, '[aria-label="编辑项目正文"]', '# 手工修订\n\n保留我的新稿。')
  await wait()
  await ui.click('保存为新版本')
  bridge.complete(0, '# 迟到的响应\n\n旧批注')
  await wait()
  await wait()
  const project = ui.company().projects[0]
  assert.equal(project.review.versions.length, 2)
  assert.match(project.review.versions[1].body, /手工修订/)
  assert.doesNotMatch(JSON.stringify(project), /迟到的响应/)
})
test('M4 model revision reports usage and does not attach duplicate sources or cross workspaces', async (t) => {
  const bridge = mockGateway(),
    ui = await run(t, undefined, bridge)
  await briefAndDeliver(ui)
  await ui.click('批注返工')
  await choose(ui, '返工方式', 'model')
  typeInto(ui, '[aria-label="给编辑的批注"]', '只改开头')
  await wait()
  ui.d.querySelector('dialog .grant input').click()
  await wait()
  await ui.click('提交返工')
  await ui.click('关闭', 'dialog button')
  await ui.click('创建公司')
  ui.val('name', '另一家工作室')
  await ui.click('创建并进入')
  bridge.complete(0, '# 新稿\n\n正文内容。\n\n## 参考资料\n原始记录')
  await wait()
  await wait()
  assert.equal(ui.company().projects, undefined)
  const v = ui.state().companies[0].projects[0].review.versions[1]
  assert.equal(v.body.match(/## 参考资料/g).length, 1)
  assert.equal(v.cover, 2)
  assert.deepEqual(v.usage, { input: 312, output: 68 })
})

test('M4 file centre offers no sample data and can still compare a saved project', async (t) => {
  const { makeDemo } = await load('frontend/demos/demo.ts')
  const { firstSave } = await load('shared/domain/office/model.ts')
  const saved = firstSave()
  const mine = saved.companies[0]
  const example = await makeDemo()
  saved.companies.push(example)
  saved.active = example.id
  const ui = await run(t, saved)
  await ui.click('项目', 'nav button')
  await ui.click('文件中心')
  assert.doesNotMatch(ui.d.querySelector('aside').textContent, /审阅示例/)
  ui.d.querySelector('.shelf-row').click()
  await wait()
  await ui.click('对比')
  assert.equal(ui.state().companies.length, 2)
  assert.deepEqual(ui.state().companies[0], mine)
  assert.match(ui.d.querySelector('.changes .add').textContent, /怎样变成新稿/)
  assert.equal(ui.company().projects.length, 2)
  await ui.click('关闭', 'dialog button')
  const rows = ui.all('.shelf-row')
  assert.equal(rows.length, 2)
  rows.find((el) => el.textContent.includes('已批准')).click()
  await wait()
  assert.equal(ui.d.querySelector('[aria-label="选择正文版本"]').value, '2')
  assert.equal(ui.all('.version-list button').length, 3)
  await ui.click('关闭', 'dialog button')
  ui.d.querySelector('.brand').click()
  await wait()
  ui.all('.company')[0].click()
  await wait()
  assert.equal(ui.company().id, mine.id)
  await ui.click('项目', 'nav button')
  await ui.click('文件中心')
  assert.doesNotMatch(ui.d.querySelector('aside').textContent, /返回审阅示例/)
  assert.equal(ui.state().companies.length, 2)
})

test('M4 file center can search and open private M2 documents without losing later edits', async (t) => {
  const ui = await run(t)
  await ui.click('私聊交付')
  await fillPrivate(ui)
  ui.d.querySelector('.grant input').click()
  await wait()
  await ui.click('发送并执行')
  await wait()
  await ui.click('项目', 'nav button')
  await ui.click('文件中心')
  await ui.click('办公室', 'nav button')
  ui.render(1240)
  await ui.click('打开档案柜')
  await choose(ui, '文件所属部门', '内容部')
  assert.equal(ui.all('.shelf-row').length, 1)
  ui.d.querySelector('.shelf-row').click()
  await wait()
  const body = [
    '# 修订后的私聊简报', '| 地点 | 说明 |', '| --- | --- |',
    '| 东厅 | <img src="https://example.invalid/a"> |',
    '普通 | 文本 | 三列', '', '```md', '## 示例', '```js', '| 甲 | 乙 |', '|---|---|', '````',
    '```行内代码```', '结尾正文',
  ].join('\n')
  typeInto(ui, '[aria-label="Markdown 正文"]', body)
  await wait()
  await ui.click('预览正文', '.reader button')
  const preview = ui.d.querySelector('.reader .article-preview')
  assert.equal(preview.querySelectorAll('table').length, 1)
  assert.equal(preview.querySelector('img'), null)
  assert.equal(preview.querySelector('td:last-child').textContent, '<img src="https://example.invalid/a">')
  assert.ok(preview.textContent.includes('普通 | 文本 | 三列'))
  assert.equal(preview.querySelector('code').textContent, '## 示例\n```js\n| 甲 | 乙 |\n|---|---|')
  assert.ok(preview.textContent.includes('行内代码'))
  assert.ok(preview.querySelector('.prose-line:last-child').textContent.includes('结尾正文'))
  await ui.click('编辑原文', '.reader button')
  assert.equal(ui.d.querySelector('[aria-label="Markdown 正文"]').value, body)
  await ui.click('保存修改')
  assert.equal(ui.company().tasks[0].work.body, body)
})

function dutyBridge(t, model = false) {
  const settings = config(model ? { CONSORS_MODEL: 'test-model' } : {}, true)
  const calls = []
  const duty = openDuty({
    path: ':memory:',
    settings,
    prices: [1, 3],
    transport: async (_url, init) =>
      new Promise((resolve) => calls.push({ resolve, body: JSON.parse(init.body) })),
  })
  t.after(() => duty.close())
  const handle = createHandler(settings, html, fetch, duty)
  const client = '1'.repeat(48)
  return {
    client,
    calls,
    duty,
    html: gatewayPage(html, settings, true),
    fetch: (url, opts) =>
      handle(
        new Request(settings.origin + url, {
          ...opts,
          signal: undefined,
          headers: {
            ...opts.headers,
            host: new URL(settings.origin).host,
            origin: settings.origin,
          },
        }),
      ),
    complete: (idx, text) =>
      calls[idx].resolve(
        Response.json({
          choices: [{ message: { content: text } }],
          usage: { prompt_tokens: 81, completion_tokens: 24 },
        }),
      ),
  }
}
test('M5 private model work waits for a budget, completes after page close and reconciles a single file and charge', async (t) => {
  const bridge = dutyBridge(t, true)
  const ui = await run(t, undefined, bridge)
  await submitModel(ui)
  assert.equal(bridge.calls.length, 0)
  assert.equal(ui.company().duty.ledger.jobs[0].status, 'budget')
  await ui.click('等待额度')
  await ui.click('调整预算')
  ui.val('calls', '1')
  await ui.click('保存预算')
  assert.equal(bridge.calls.length, 0)
  await ui.click('继续本次授权')
  for (let i = 0; i < 100 && !bridge.calls.length; i++) await wait()
  assert.equal(bridge.calls.length, 1)
  const saved = ui.state()
  assert.equal(ui.company().tasks[0].state, 'doing')
  assert.ok(!JSON.stringify(saved).includes('# 小满工作室选题会记录'))
  ui.w.close()
  bridge.complete(0, '# 夜间交稿\n\n关页后整理完毕。')
  await wait()
  const reload = await run(t, saved, bridge)
  assert.equal(reload.company().tasks[0].state, 'review')
  assert.match(reload.company().tasks[0].work.body, /关页后整理完毕/)
  await reload.click('秘书简报')
  assert.match(reload.d.querySelector('dialog').textContent, /1 条新进展/)
  await reload.click('标为已读')
  await reload.click('预算与用量')
  assert.match(reload.d.querySelector('.duty-totals').textContent, /0\.000153/)
  reload.val('bill', '0.02')
  await reload.click('确认金额')
  assert.equal(reload.company().duty.ledger.totals.amount, 20000)
  await reload.advance(2000)
  const again = await run(t, reload.state(), bridge)
  assert.equal(again.company().tasks.length, 1)
  assert.equal(again.company().tasks[0].work.trace.filter((x) => x === '已提交 Markdown').length, 1)
  assert.equal(again.company().duty.pending.length, 0)
  assert.equal(bridge.calls.length, 1)
})
test('M5 PRD first order: real project observation, local Pi handoff, briefing, revision and exact approval', async (t) => {
  const bridge = dutyBridge(t)
  const ui = await run(t, undefined, bridge)
  await ui.click('会议', 'nav button')
  ui.d.querySelector('.project-entry').click()
  await wait()
  await fillProject(ui)
  typeInto(
    ui,
    '[placeholder="介绍产品和读者，说明希望交付什么。"]',
    '明早九点之前，为我们的 Agent 平台准备一篇公众号首发文章。要有真实案例，配一张封面。先给我审核，不要发布。',
  )
  typeInto(
    ui,
    '[aria-label="项目资料"]',
    '实测案例（来源为 Consors 本地 Pi 测试的执行回执）：助理将授权的短文本整理成了带原文行号的 Markdown。\n在项目里打开正文，核对引文，给编辑留下批注。\n批准的稿件只在工作室归档。',
  )
  await wait()
  ui.d.querySelector('.grant input').click()
  await wait()
  await ui.click('立项并开会')
  await ui.click('CEO 拍板')
  assert.equal(ui.btn('确认并派工').disabled, true)
  ui.d.querySelector('.candidate button').click()
  await wait()
  await ui.click('确认并派工')
  const snapshot = ui.state()
  ui.w.close()
  await wait()
  const next = await run(t, snapshot, bridge)
  const p = next.company().projects[0]
  assert.equal(p.stage, 'review', p.error)
  assert.match(p.tasks.editor.output, /实测案例/)
  assert.match(p.tasks.designer.output, /用户的故事/)
  assert.equal(p.review.versions.length, 1)
  await next.click('秘书简报')
  assert.match(next.d.querySelector('.duty-row').textContent, /阿言.*阿禾.*已交付/)
  await next.click(p.title, '.duty-row .link')
  await next.click('正文', 'dialog button')
  await next.click('批注第 3 行')
  typeInto(next, '[aria-label="给编辑的批注"]', '先说找不到访谈原文的困难。')
  await wait()
  await next.click('提交返工')
  const revision = next.state()
  next.w.close()
  await wait()
  const fresh = await run(t, revision, bridge)
  await fresh.advance(2000)
  assert.equal(fresh.company().projects[0].review.versions.length, 2)
  await fresh.click('秘书简报')
  fresh.d.querySelector('.duty-row .link').click()
  await wait()
  await fresh.click('正文', 'dialog button')
  await fresh.click('验收并归档')
  await fresh.click('下载正文.md')
  const done = fresh.company().projects[0]
  assert.equal(done.review.approvals[0].version, 2)
  assert.equal(done.stage, 'archived')
  assert.equal(await fresh.downloads[0].blob.text(), done.review.versions[1].body)
  await fresh.click('封面', 'dialog button')
  assert.equal(fresh.d.querySelector('dialog canvas').width, 1200)
  assert.equal(fresh.d.querySelector('dialog canvas').height, 512)
  assert.equal(bridge.calls.length, 0)
})
test('M5 PRD missing evidence: rejects a fictional example, requests a source and requires explicit change of scope', async (t) => {
  const bridge = dutyBridge(t)
  const ui = await run(t, undefined, bridge)
  await ui.click('会议', 'nav button')
  ui.d.querySelector('.project-entry').click()
  await wait()
  await fillProject(ui)
  typeInto(
    ui,
    '[placeholder="介绍产品和读者，说明希望交付什么。"]',
    '要有真实案例，先审核，不发布。',
  )
  await wait()
  ui.d.querySelector('.grant input').click()
  await wait()
  await ui.click('立项并开会')
  assert.match(ui.d.querySelector('[role=log]').textContent, /请补充使用场景、结果和出处/)
  await ui.click('CEO 拍板')
  assert.equal(ui.all('.candidate button').length, 0)
  assert.equal(ui.btn('确认并派工').disabled, true)
  typeInto(ui, '[aria-label="案例与出处"]', '这是虚构案例。')
  await wait()
  assert.equal(ui.btn('确认并派工').disabled, true)
  assert.equal(ui.company().projects[0].tasks, undefined)
  ui.all('.choice')[0].click()
  await wait()
  assert.equal(ui.btn('确认并派工').disabled, true)
  ui.d.querySelector('.grant input').click()
  await wait()
  await ui.click('确认并派工')
  await ui.advance(1500)
  assert.equal(ui.company().projects[0].decision.waivedCase, true)
  assert.doesNotMatch(ui.company().projects[0].tasks.editor.output, /虚构演示/)
})
test('M5 a meeting reply survives reload once, delivery shares the project cap, stopping it keeps the discussion and enables free retry', async (t) => {
  const bridge = dutyBridge(t, true)
  const ui = await run(t, undefined, bridge)
  await convene(ui)
  await ui.click('秘书简报')
  await ui.click('预算与用量')
  ui.val('calls', '4')
  await ui.click('保存预算')
  await choose(ui, '按项目查看', ui.company().projects[0].id)
  ui.val('calls', '1')
  await ui.click('保存预算')
  await ui.click('关闭')
  typeInto(ui, '[aria-label="群聊消息"]', '有哪些信息需要我确认？')
  await wait()
  ui.d.querySelector('.reply-consent input').click()
  await wait()
  await ui.click('发送消息')
  assert.equal(bridge.calls.length, 1)
  const saved = ui.state()
  ui.w.close()
  bridge.complete(0, '需要确认案例。')
  await wait()
  const next = await run(t, saved, bridge)
  await next.advance(3000)
  const project = next.company().projects[0]
  assert.equal(project.posts.filter((m) => m.text === '需要确认案例。').length, 1)
  assert.equal(project.stage, 'meeting')
  assert.equal(project.round, 1)
  await next.click('进入会议室')
  await next.click('CEO 拍板')
  next.d.querySelector('dialog .grant input').click()
  await wait()
  await next.click('确认并派工')
  assert.equal(bridge.calls.length, 1)
  assert.equal(next.company().duty.ledger.jobs[0].status, 'budget')
  await next.click('等待额度')
  await next.click('停止本次执行')
  await next.click('关闭')
  await next.click('重试交付')
  await next.click('确认重试')
  await next.advance(1000)
  assert.equal(next.company().projects[0].stage, 'review')
  assert.equal(
    next.company().projects[0].posts.filter((m) => m.text === '需要确认案例。').length,
    1,
  )
  assert.equal(bridge.calls.length, 1)
})

async function openAudit(ui) {
  await ui.click('查看阿言')
  await ui.click('交代工作', '.staff-views button')
  await ui.click('私聊交付')
  await ui.click('资料核查')
  await fillPrivate(ui, true)
}
async function confirmAudit(ui) {
  assert.equal(ui.d.querySelector('.grant input').checked, false)
  ui.d.querySelector('.grant input').click()
  await wait()
  await ui.click('发送并执行')
  await wait()
}

test('M6 switching light preserves work and opens a desk envelope with immutable quotes after Markdown edits', async (t) => {
  const ui = await run(t)
  await openAudit(ui)
  await confirmAudit(ui)
  const original = ui.company().tasks[0]
  assert.equal(original.state, 'review')
  assert.equal(original.work.trace.filter((s) => s === '读取资料').length, 1)
  assert.match(ui.d.querySelector('.citations').textContent, /第 4 行/)
  assert.ok(!JSON.stringify(ui.state()).includes('目前仍缺少客户确认的公开引语'))
  await ui.click('办公室', 'nav button')
  for (const [i, label] of ['夜晚', '白天', '黄昏'].entries()) {
    await ui.click('办公室光照')
    await ui.click(label, '.light-picker button')
    ui.render(1000 + i * 500)
    assert.equal(ui.d.querySelector('main').dataset.period, ['night', 'day', 'sunset'][i])
    assert.ok(ui.d.querySelector('.mail-hit').style.left)
  }
  assert.equal(ui.w.localStorage.getItem('consors:lighting:v1'), 'sunset')
  assert.deepEqual(ui.company().tasks[0], original)
  await ui.click('阿言 · 待验收')
  ui.d.querySelector('.file-card').click()
  await wait()
  typeInto(
    ui,
    '[aria-label="Markdown 正文"]',
    '# 我的审核意见\n\n### 资料 1 · 假引文 · 第 4 行\n\n> 人工修改',
  )
  await wait()
  await ui.click('保存修改')
  const back = await run(t, ui.state())
  await back.click('阿言 · 待验收')
  assert.match(back.d.querySelector('.citations').textContent, /阿言在周四/)
  assert.doesNotMatch(back.d.querySelector('.citations').textContent, /假引文|人工修改/)
  back.d.querySelector('.file-card').click()
  await wait()
  await back.click('验收通过')
  assert.equal(back.all('.mail-hit').length, 0)
})

test('M6 unmatched private audit requests new material with no draft, then retries in the same task', async (t) => {
  const ui = await run(t)
  await openAudit(ui)
  typeInto(ui, '[aria-label="工作要求"]', '海外招聘的负责人是谁？')
  await wait()
  await confirmAudit(ui)
  const job = ui.company().tasks[0]
  assert.equal(job.state, 'blocked')
  assert.equal(job.work.step, '待补资料')
  assert.ok(!job.work.body)
  assert.ok(!ui.d.querySelector('.file-card'))
  await ui.click('办公室', 'nav button')
  await ui.click('阿言 · 待补资料')
  await ui.click('补充资料')
  assert.equal(ui.d.querySelector('[aria-label="工作要求"]').value, job.work.prompt)
  assert.equal(ui.d.querySelector('[aria-label="参考资料"]').value, '')
  typeInto(ui, '[aria-label="参考资料"]', '海外招聘负责人为阿禾。')
  await wait()
  await confirmAudit(ui)
  const next = ui.company().tasks[0]
  assert.equal(next.id, job.id)
  assert.equal(next.round, job.round + 1)
  assert.equal(next.state, 'review')
  assert.match(next.work.body, /海外招聘负责人为阿禾/)
})

test('M6 changing file selection revokes consent, and saved pending work keeps no source text', async (t) => {
  const ui = await run(t)
  await openAudit(ui)
  await confirmAudit(ui)
  await openAudit(ui)
  ui.d.querySelector('.grant input').click()
  await wait()
  await choose(ui, '从文件中心添加', '0')
  assert.equal(ui.d.querySelector('.grant input').checked, false)
  assert.equal(ui.all('.audit-row').length, 1)
  await ui.click('移除资料 1')
  await ui.click('再加一份')
  typeInto(ui, '[aria-label="参考资料"]', '周四的封面由林夏签字。')
  await wait()
  await ui.click('保存为待授权')
  assert.ok(!JSON.stringify(ui.state()).includes('由林夏签字'))
  await ui.click('补充授权')
  assert.equal(ui.all('.audit-row').length, 2)
  await confirmAudit(ui)
  const last = ui.company().tasks.find((x) => x.work.sourceName === '2 份核查资料')
  assert.equal(last.state, 'review')
  assert.match(last.work.body, /资料 2 · 粘贴的资料.txt · 第 1 行/)
})

test('M6 hosted audit gates model tool use on consent and budget, recovers a request for material after page close', async (t) => {
  const bridge = dutyBridge(t, true)
  const ui = await run(t, undefined, bridge)
  await openAudit(ui)
  await choose(ui, '核查方式', 'model')
  await confirmAudit(ui)
  assert.equal(bridge.calls.length, 0)
  await ui.click('阿言 · 等待额度')
  await ui.click('调整预算')
  ui.val('calls', '1')
  await ui.click('保存预算')
  await ui.click('继续本次授权')
  await wait()
  assert.equal(bridge.calls.length, 1)
  assert.equal(bridge.calls[0].body.tool_choice, 'required')
  const saved = ui.state()
  ui.w.close()
  bridge.calls[0].resolve(
    Response.json({
      choices: [
        {
          finish_reason: 'tool_calls',
          message: {
            tool_calls: [
              {
                type: 'function',
                function: { name: 'request_material', arguments: '{"reason":"conflict"}' },
              },
            ],
          },
        },
      ],
      usage: { prompt_tokens: 81, completion_tokens: 24 },
    }),
  )
  await wait()
  const back = await run(t, saved, bridge)
  await back.advance(2000)
  const c = back.company()
  assert.equal(c.tasks[0].state, 'blocked')
  assert.match(c.tasks[0].work.message, /不一致/)
  assert.equal(c.tasks[0].work.body, undefined)
  assert.equal(c.duty.ledger.jobs[0].status, 'needsInput')
  assert.equal(c.duty.ledger.totals.used, 1)
  assert.equal(c.duty.pending.length, 0)
  assert.equal(bridge.calls.length, 1)
  await back.click('秘书简报')
  assert.match(back.d.querySelector('dialog').textContent, /待补资料/)
})

async function launchMission(ui) {
  const grant = ui.d.querySelector('.plan-confirm input')
  assert.equal(grant.checked, false)
  grant.click()
  await wait()
  await ui.click('确认团队派工')
  await wait()
}
test('M7 automatic plan previews can be edited, consent expires on changes and the approved report trains only the selected staff member', async (t) => {
  const ui = await run(t)
  await ui.click('目标派工')
  await fillMission(ui)
  assert.equal(ui.all('.plan-row').length, 5)
  assert.equal(ui.d.querySelector('[aria-label="项目负责人"]').value, ui.company().staff[1].id)
  ui.d.querySelector('.plan-confirm input').click()
  await wait()
  await ui.click('风险排查', '.plan-options button')
  assert.equal(ui.all('.plan-row').length, 4)
  assert.ok(ui.btn('确认团队派工').disabled)
  await ui.click('重新推荐')
  ui.d.querySelector('.plan-confirm input').click()
  await wait()
  await choose(ui, '风险排查人选', ui.company().staff[2].id)
  assert.ok(ui.btn('确认团队派工').disabled)
  await launchMission(ui)
  const task = ui.company().tasks[0]
  assert.equal(task.state, 'review', task.work.message)
  assert.equal(ui.all('.work-parts summary').length, 4)
  assert.equal(task.work.plan.parts[2].member.name, '阿言')
  assert.ok(!ui.all('.teaching').length)
  await ui.click('验收通过')
  await choose(ui, '复盘员工', ui.company().staff[2].id)
  await ui.click('记住这条经验')
  assert.equal(ui.company().staff[2].memory.method, 'concise')
  assert.equal(ui.company().staff.filter((s) => s.memory).length, 1)
  const back = await run(t, ui.state())
  await back.click('查看阿言')
  await back.click('档案', '.staff-views button')
  assert.match(back.d.querySelector('.career').textContent, /熟手/)
  assert.match(back.d.querySelector('.career').textContent, /每组最多两条/)
  await back.click('编辑档案')
  back.val('persona', 'careful')
  back.val('grade', '资深')
  await back.click('保存档案')
  assert.equal(back.company().staff[2].grade, '资深')
  assert.equal(back.company().staff[2].memory.task, task.id)
  await back.click('交代工作', '.staff-views button')
  await back.click('私聊交付')
  await fillPrivate(back)
  await confirmAudit(back)
  const next = back.company().tasks[0]
  assert.equal(next.work.style.method, 'concise')
  assert.ok(next.work.body.split('## ')[1].startsWith('风险'))
  await back.click('查看阿言')
  await back.click('档案', '.staff-views button')
  await back.click('撤销经验')
  assert.equal(back.company().staff[2].memory, undefined)
  assert.equal(back.company().tasks[0].work.style.method, 'concise')
})
test('M7 a missing section requests more material and can be completed in the same mission', async (t) => {
  const ui = await run(t)
  await ui.click('目标派工')
  await fillMission(ui)
  typeInto(ui, '[aria-label="派工资料"]', '团队已在周一上线新品。')
  await wait()
  await launchMission(ui)
  const t1 = ui.company().tasks[0]
  assert.equal(t1.state, 'blocked')
  assert.equal(t1.work.body, undefined)
  assert.match(ui.d.querySelector('.work-parts').textContent, /缺资料/)
  await ui.click('补充资料')
  assert.equal(ui.d.querySelector('[aria-label="派工资料"]').value, '')
  assert.equal(ui.all('.plan-row').length, 5)
  typeInto(ui, '[aria-label="派工资料"]', '产品周五上线。小满负责签字。当前缺少授权。')
  await wait()
  await launchMission(ui)
  assert.equal(ui.company().tasks[0].state, 'review')
  assert.equal(ui.company().tasks[0].id, t1.id)
  assert.equal(ui.company().tasks[0].round, 2)
  await ui.click('项目', 'nav button')
  await ui.click('文件中心')
  typeInto(ui, '[aria-label="搜索文件"]', '阿禾')
  await wait()
  assert.match(ui.d.querySelector('.shelf-row').textContent, /团队简报/)
})
test('M7 hosted local handoff survives closing the page with one receipt and no model call, even with an available provider', async (t) => {
  const bridge = dutyBridge(t, true)
  const ui = await run(t, undefined, bridge)
  await ui.click('目标派工')
  await fillMission(ui)
  await launchMission(ui)
  const saved = ui.state()
  ui.w.close()
  await wait()
  const back = await run(t, saved, bridge)
  await back.advance(2000)
  const c = back.company()
  assert.equal(c.tasks[0].state, 'review', c.tasks[0].work.message)
  assert.equal(c.duty.pending.length, 0)
  assert.equal(c.duty.ledger.jobs[0].team.length, 4)
  assert.equal(c.duty.ledger.totals.used, 0)
  assert.equal(bridge.calls.length, 0)
  await back.click('林夏 · 待验收')
  assert.match(back.d.querySelector('.work-parts').textContent, /行动清单/)
  await back.click('秘书简报')
  assert.match(back.d.querySelector('dialog').textContent, /目标派工/)
})
test('M7 model style is opt-in per attempt, transmits only preset instructions and clears consent on change', async (t) => {
  const bridge = mockGateway()
  const ui = await run(t, undefined, bridge)
  await ui.click('查看阿言')
  await ui.click('交代工作', '.staff-views button')
  await ui.click('私聊交付')
  await fillPrivate(ui)
  await confirmAudit(ui)
  await ui.click('验收通过')
  await ui.click('记住这条经验')
  await ui.click('查看阿言')
  await ui.click('交代工作', '.staff-views button')
  await ui.click('私聊交付')
  await ui.click('模型写作')
  const style = ui.d.querySelector('.style-share input')
  assert.equal(style.checked, false)
  typeInto(ui, '[aria-label="工作要求"]', '整理天气')
  typeInto(ui, '[aria-label="参考资料"]', '海边是晴天。')
  await wait()
  ui.d.querySelector('.grant input').click()
  await wait()
  style.click()
  await wait()
  await confirmAudit(ui)
  const input = JSON.parse(bridge.pending[0].request.messages[1].content)
  assert.match(input.task, /每组最多两条/)
  assert.doesNotMatch(JSON.stringify(input), /采访|选题会|小满|阿言/)
  bridge.complete(0, '晴天。')
  await wait()
  await submitModel(ui)
  assert.equal(bridge.pending.length, 2)
  assert.doesNotMatch(bridge.pending[1].request.messages[1].content, /每组最多两条|工作风格为/)
  bridge.complete(1, '已整理')
  await wait()
})

test('M8 profile permissions and prompt persist after a staff edit and only control this employee', async (t) => {
  const ui = await run(t)
  await ui.click('查看阿言')
  await ui.click('档案', '.staff-views button')
  await ui.click('AI 设置')
  await choose(ui, '员工模型', 'local')
  await ui.click('使用岗位模板')
  ui.d.querySelector('[aria-label="原文核查"]').click()
  await wait()
  await ui.click('保存 AI 设置')
  await ui.click('编辑档案')
  await ui.click('保存档案')
  const s = ui.company().staff[2]
  assert.equal(s.agent.model, null)
  assert.match(s.agent.system, /内容编辑/)
  assert.ok(!s.agent.tools.includes('cite_lines'))
  const next = await run(t, ui.state(), mockGateway())
  await next.click('查看阿言')
  await next.click('交代工作', '.staff-views button')
  await next.click('私聊交付')
  await next.click('模型写作')
  assert.match(next.d.querySelector('dialog').textContent, /仅允许本地/)
  await next.click('资料核查')
  assert.match(next.d.querySelector('dialog').textContent, /未开启/)
  await next.click('自主处理')
  assert.equal(next.d.querySelector('[aria-label="决策方式"]'), null)
  assert.match(next.d.querySelector('dialog').textContent, /仅允许本地/)
  assert.equal(next.d.querySelector('.grant input'), null)
  await choose(next, '私聊员工', next.company().staff[1].id)
  assert.match(next.d.querySelector('.chat-hint').textContent, /原文核查/)
  assert.equal(next.d.querySelector('[aria-label="决策方式"]'), null)
  assert.match(next.d.querySelector('.grant').textContent, /可能产生费用/)
})
test('M8 autonomous processing requires a model and a proposed team still needs fresh authorization', async (t) => {
  const offline = await run(t)
  await offline.click('私聊交付')
  await offline.click('自主处理')
  assert.match(offline.d.querySelector('dialog').textContent, /模型服务尚未连接/)
  assert.equal(offline.d.querySelector('.grant input'), null)
  assert.equal(offline.company().tasks.length, 0)

  const bridge = mockGateway()
  const ui = await run(t, undefined, bridge)
  await ui.click('私聊交付')
  await ui.click('自主处理')
  await fillPrivate(ui, true)
  ui.d.querySelector('.grant input').click()
  await wait()
  await ui.fill('[aria-label="工作要求"]', '请拆分任务，建议团队分工，整理要点、行动、风险和标题。')
  await confirmAudit(ui)
  assert.equal(bridge.pending.length, 1)
  bridge.pending[0].resolve(Response.json({
    choices: [{
      finish_reason: 'tool_calls',
      message: { tool_calls: [{ type: 'function', function: {
        name: 'plan_team', arguments: JSON.stringify({ parts: ['facts', 'actions', 'risks', 'titles'] }),
      } }] },
    }],
    usage: { prompt_tokens: 24, completion_tokens: 9 },
  }))
  await wait()
  await wait()
  assert.equal(ui.company().tasks.length, 1)
  assert.equal(ui.company().tasks[0].work.auto.decision.tool, 'plan_team')
  await ui.click('按建议派工')
  assert.equal(ui.all('.plan-row').length, 5)
  assert.equal(ui.d.querySelector('[aria-label="派工资料"]').value, '')
  assert.equal(ui.d.querySelector('.plan-confirm input').checked, false)
  assert.ok(ui.btn('确认团队派工').disabled)
  typeInto(ui, '[aria-label="派工资料"]', '团队决定发布首页。小王提交文案。授权仍待确认。')
  await wait()
  await launchMission(ui)
  assert.equal(ui.company().tasks[0].work.parts.length, 4)
  assert.equal(ui.company().tasks[0].state, 'review')
})
test('M8 model chooses an authorized tool once, changing mode resets consent and prompts never follow a different employee', async (t) => {
  const b = mockGateway({ CONSORS_MODELS: 'writer,reader' })
  const ui = await run(t, undefined, b)
  await ui.click('查看阿言')
  await ui.click('档案', '.staff-views button')
  await ui.click('AI 设置')
  await choose(ui, '员工模型', 'model:reader')
  typeInto(ui, '[aria-label="系统提示词"]', '请对照原文复核发布日期。')
  ui.d.querySelector('[aria-label="模型写稿与返工"]').click()
  await wait()
  await ui.click('保存 AI 设置')
  await ui.click('交代工作', '.staff-views button')
  await ui.click('私聊交付')
  await ui.click('自主处理')
  await fillPrivate(ui, true)
  ui.d.querySelector('.grant input').click()
  await wait()
  await ui.click('自主处理')
  assert.equal(ui.d.querySelector('[aria-label="决策方式"]'), null)
  assert.match(ui.d.querySelector('.system-note').textContent, /发布日期/)
  assert.equal(b.pending.length, 0)
  await confirmAudit(ui)
  const sent = b.pending[0].request
  assert.equal(sent.model, 'reader')
  assert.match(sent.messages[0].content, /复核发布日期/)
  assert.equal(
    sent.tools.some((t) => t.function.name === 'draft_markdown'),
    false,
  )
  b.pending[0].resolve(
    Response.json({
      choices: [
        {
          finish_reason: 'tool_calls',
          message: {
            tool_calls: [
              {
                type: 'function',
                function: { name: 'cite_lines', arguments: '{"lines":["1:5"]}' },
              },
            ],
          },
        },
      ],
      usage: { prompt_tokens: 24, completion_tokens: 9 },
    }),
  )
  await wait()
  await wait()
  const w = ui.company().tasks[0].work
  assert.equal(w.auto.decision.tool, 'cite_lines')
  assert.equal(w.citations[0].line, 5)
  assert.equal(w.usage.output, 9)
  await ui.click('查看阿禾')
  await ui.click('交代工作', '.staff-views button')
  await ui.click('私聊交付')
  await ui.click('模型写作')
  await fillPrivate(ui)
  await confirmAudit(ui)
  assert.equal(b.pending[1].request.model, 'local-test')
  assert.doesNotMatch(JSON.stringify(b.pending[1].request), /复核发布日期/)
  b.complete(1, '草稿')
  await wait()
})

test('M8 a named speaker, author and revision request each use their own model and instructions', async (t) => {
  const b = mockGateway({ CONSORS_MODELS: 'art,editor' })
  const ui = await run(t, undefined, b)
  for (const [name, model, system] of [
    ['阿禾', 'art', '只讨论排版'],
    ['阿言', 'editor', '先写结论'],
  ]) {
    await ui.click('查看' + name)
    await ui.click('档案', '.staff-views button')
    await ui.click('AI 设置')
    await choose(ui, '员工模型', 'model:' + model)
    typeInto(ui, '[aria-label="系统提示词"]', system)
    await wait()
    await ui.click('保存 AI 设置')
  }
  await convene(ui)
  await choose(ui, '点名', 'designer')
  typeInto(ui, '[aria-label="群聊消息"]', '封面怎么做？')
  await wait()
  ui.d.querySelector('.reply-consent input').click()
  await wait()
  await ui.click('发送消息')
  assert.equal(b.pending[0].request.model, 'art')
  assert.match(b.pending[0].request.messages[0].content, /只讨论排版/)
  b.complete(0, '封面可以用三步流程。')
  await wait()
  await wait()
  await ui.click('CEO 拍板')
  assert.match(ui.d.querySelector('dialog .system-note').textContent, /先写结论/)
  ui.d.querySelector('dialog .grant input').click()
  await wait()
  await ui.click('确认并派工')
  b.complete(1, '# 小步交付\n\n正文示例。')
  await wait()
  await wait()
  await ui.click('查看交付')
  await ui.click('批注返工')
  await choose(ui, '返工方式', 'model')
  typeInto(ui, '[aria-label="给编辑的批注"]', '修改开头')
  await wait()
  ui.d.querySelector('dialog .grant input').click()
  await wait()
  await ui.click('提交返工')
  b.complete(2, '# 小步交付\n\n新开头。')
  await wait()
  await wait()
  for (const { request } of b.pending.slice(1)) {
    assert.equal(request.model, 'editor')
    assert.match(request.messages[0].content, /先写结论/)
    assert.doesNotMatch(JSON.stringify(request), /只讨论排版/)
  }
  assert.equal(ui.company().projects[0].review.versions[1].engine, 'editor')
})
test('M8 hosted autonomous choice comes back after a closed page and a fresh grant is needed to resume', async (t) => {
  const b = dutyBridge(t, true)
  const ui = await run(t, undefined, b)
  await ui.click('私聊交付')
  await ui.click('自主处理')
  await fillPrivate(ui, true)
  assert.equal(ui.d.querySelector('[aria-label="决策方式"]'), null)
  await confirmAudit(ui)
  assert.equal(b.calls.length, 0)
  await ui.click('阿言 · 等待额度')
  await ui.click('调整预算')
  ui.val('calls', '1')
  await ui.click('保存预算')
  await ui.click('继续本次授权')
  for (let i = 0; i < 150 && !b.calls.length; i++) await wait()
  assert.equal(b.calls.length, 1, '后台收到且只收到一份本次授权')
  const save = ui.state()
  ui.w.close()
  b.calls[0].resolve(
    Response.json({
      choices: [
        {
          finish_reason: 'tool_calls',
          message: {
            tool_calls: [
              {
                type: 'function',
                function: { name: 'request_material', arguments: '{"reason":"missing"}' },
              },
            ],
          },
        },
      ],
      usage: { prompt_tokens: 80, completion_tokens: 20 },
    }),
  )
  await wait()
  const back = await run(t, save, b)
  await back.advance(2000)
  const first = back.company().tasks[0]
  assert.equal(first.work.auto.decision.tool, 'request_material')
  assert.equal(first.work.step, '待补资料')
  assert.equal(first.state, 'blocked')
  await back.click('阿言 · 待补资料')
  await back.click('补充资料')
  assert.equal(back.d.querySelector('[aria-label="参考资料"]').value, '')
  assert.ok(!back.d.querySelector('.grant input').checked)
  assert.equal(back.d.querySelector('[aria-label="决策方式"]'), null)
  await back.click('资料核查')
  await fillPrivate(back, true)
  await confirmAudit(back)
  await back.advance(2000)
  const next = back.company().tasks[0]
  assert.equal(next.id, first.id)
  assert.equal(next.state, 'review', next.work.message)
  assert.equal(next.work.auto, undefined)
  assert.ok(next.work.citations.length)
  assert.equal(b.calls.length, 1)
})

test('M9 floor guide changes the 3D projection, resets on building and links to project meetings', async (t) => {
  const ui = await run(t)
  const left = () => ui.btn('查看小满').style.left
  const original = left()
  await ui.click('楼层导览')
  assert.equal(ui.all('.room-grid [aria-pressed]').length, 8)
  await ui.click('CEO 办公室', '.room-grid button')
  ui.render(500)
  assert.notEqual(left(), original)
  await ui.click('返回全层')
  ui.render(750)
  assert.equal(left(), original)
  await ui.click('楼层导览')
  await ui.click('去洗手')
  assert.match(ui.d.querySelector('.toast').textContent, /小满.*卫生间/)
  assert.match(ui.btn('楼层导览').textContent, /卫生间/)
  ui.render(1000)
  await wait()
  assert.match(ui.btn('查看小满').textContent, /走动中/)
  await ui.click('布置', 'nav button')
  assert.equal(ui.all('.floor-guide').length, 0)
  await ui.click('完成布置')
  ui.render(1250)
  await wait()
  assert.equal(left(), original)
  assert.equal(ui.btn('查看小满').textContent, '小满')
  await ui.click('楼层导览')
  await ui.click('发起选题会', '.floor-menu button')
  assert.equal(ui.btn('会议', 'nav button').getAttribute('aria-current'), 'page')
  assert.match(ui.btn('楼层导览').textContent, /会议室/)
})
test('M9 tea break shows no scripted conversation and a CEO assignment interrupts both participants', async (t) => {
  const bridge = dutyBridge(t, true)
  const ui = await run(t, undefined, bridge)
  await ui.click('秘书简报')
  await ui.click('预算与用量')
  ui.val('calls', '1')
  await ui.click('保存预算')
  await ui.click('关闭')
  const before = ui.state()
  await ui.click('楼层导览')
  await ui.click('两人茶歇')
  assert.match(ui.d.querySelector('.toast').textContent, /小满、林夏.*茶水间/)
  for (let i = 1; i <= 29; i++) ui.render(200 + i * 250)
  await wait()
  assert.match(ui.btn('查看小满').textContent, /聊近况/)
  assert.match(ui.btn('查看林夏').textContent, /聊近况/)
  assert.equal(ui.d.querySelector('[data-pin="smalltalk"]'), null)
  assert.deepEqual(ui.state(), before)
  await ui.click('查看林夏')
  await ui.click('交代工作', '.staff-views button')
  await ui.click('私聊交付')
  await ui.click('模型写作')
  await fillPrivate(ui)
  assert.equal(bridge.calls.length, 0)
  ui.d.querySelector('.grant input').click()
  await wait()
  await ui.click('发送并执行')
  for (let i = 0; i < 100 && !bridge.calls.length; i++) await wait()
  assert.equal(bridge.calls.length, 1)
  ui.render(7700)
  await wait()
  assert.equal(ui.d.querySelector('[data-pin="smalltalk"]'), null)
  assert.match(ui.btn('查看林夏').textContent, /工作中/)
  assert.match(ui.btn('查看小满').textContent, /走动中/)
  assert.equal(ui.company().tasks.length, 1)
  bridge.complete(0, '完成')
})
test('M9 company switching clears visits and gives blank companies actionable feedback', async (t) => {
  const ui = await run(t)
  await ui.click('楼层导览')
  await ui.click('请员工汇报')
  await ui.click('创建公司')
  ui.val('name', '东岸工作室')
  ui.all('.templates button')[1].click()
  await wait()
  await ui.click('创建并进入')
  assert.equal(ui.company().name, '东岸工作室')
  assert.equal(ui.company().staff.length, 0)
  assert.equal(ui.btn('楼层导览').textContent, '楼层导览')
  await ui.click('楼层导览')
  await ui.click('请员工汇报')
  assert.match(ui.d.querySelector('.toast').textContent, /没有空闲员工/)
  assert.equal(ui.all('.pin[data-office-owner]').length, 0)
  assert.equal(ui.all('.manager-pin').length, 1)
  await ui.click('和总经理聊天', '.pins button')
  assert.match(ui.d.querySelector('.manager-panel').getAttribute('aria-label'), /东岸工作室/)
  assert.equal(ui.d.activeElement.id, 'manager-message')
  await ui.click('交代工作', '.manager-chat button')
  assert.equal(ui.d.querySelector('.ca-manager select'), null)
  await ui.click('招聘第一位员工')
  assert.ok(ui.d.querySelector('dialog input[name=name]'))
})

async function openPlanner(t, init) {
  const ui = await run(t, init)
  await ui.click('布置', 'nav button')
  await ui.click('平面建造')
  const svg = ui.d.querySelector('.floorplan')
  assert.ok(svg)
  svg.setPointerCapture = () => {}
  svg.getBoundingClientRect = () => ({ width: 720, height: 600, top: 0, left: 0 })
  async function drag(from, to = from, target = svg) {
    const [, top, , depth] = svg.getAttribute('viewBox').split(' ').map(Number)
    const s = Math.min(720 / 15, 600 / depth)
    for (const [kind, [x, z]] of [
      ['pointerdown', from],
      ['pointermove', to],
      ['pointerup', to],
    ]) {
      target.dispatchEvent(
        new ui.w.MouseEvent(kind, {
          bubbles: true,
          button: 0,
          clientX: 360 + x * s,
          clientY: 300 + (z - top - depth / 2) * s,
        }),
      )
    }
    await wait()
  }
  async function select(label, value) {
    const field = ui.d.querySelector('select[aria-label="' + label + '"]')
    assert.ok(field)
    field.value = value
    field.dispatchEvent(new ui.w.Event('change', { bubbles: true }))
    await wait()
  }
  return { ...ui, svg, drag, select }
}
test('M10 free drawing, department assignment, enclosing walls, resizing, conflict, undo and room navigation', async (t) => {
  const ui = await openPlanner(t)
  const start = ui.company()
  await ui.click('扩建空地')
  await ui.click('南区')
  await ui.click('房间', '.plan-tools button')
  await ui.drag([-6.5, 6], [-0.5, 11])
  const room = () => ui.company().layout.areas[0]
  assert.equal(room().w, 6)
  assert.equal(room().d, 5)
  const name = ui.d.querySelector('[aria-label="房间名称"]')
  name.focus()
  name.value = '  编辑一室  '
  name.blur()
  await wait()
  assert.equal(room().name, '编辑一室')
  await ui.select('所属部门', '内容部')
  await ui.select('围墙与入口', 'n')
  await ui.click('绿植矮墙')
  await ui.click('海蓝')
  assert.deepEqual(
    [room().dept, room().door, room().style, room().tone],
    ['内容部', 'n', 'sage', 'ocean'],
  )
  await ui.drag([-0.5, 11], [-1, 10.5], ui.svg.querySelector('[data-resize]'))
  assert.deepEqual([room().w, room().d], [5.5, 4.5])
  await ui.click('房间', '.plan-tools button')
  await ui.drag([-4, 7], [2, 10])
  assert.equal(ui.company().layout.areas.length, 1)
  assert.match(ui.d.querySelector('.toast').textContent, /重叠/)
  await ui.click('撤销')
  assert.equal(room().w, 6)
  await ui.click('重做')
  assert.equal(room().w, 5.5)
  await ui.click('完成布置')
  ui.render(500)
  await wait()
  assert.deepEqual(ui.company().staff, start.staff)
  assert.deepEqual(ui.company().items, start.items)
  assert.equal(ui.btn(room().name).title, '内容部')
  const left = ui.btn('查看阿言').style.left
  await ui.click(room().name)
  ui.render(750)
  await wait()
  assert.notEqual(ui.btn('查看阿言').style.left, left)
  await ui.click('返回全层')
  ui.render(1000)
  assert.equal(ui.btn('查看阿言').style.left, left)
  const restored = await run(t, ui.state())
  await restored.click('楼层导览')
  assert.ok(restored.btn(room().name, '.room-grid button'))
})
test('M10 two-click partitions, door gaps, precise furniture placement, rotation and mixed undo/redo', async (t) => {
  const ui = await openPlanner(t)
  await ui.click('扩建空地')
  await ui.click('隔断', '.plan-tools button')
  await ui.drag([-6, 7])
  await ui.drag([-1, 7])
  const wall = () => ui.company().layout.walls[0]
  assert.equal(wall().length, 5)
  await ui.click('开门洞')
  await ui.click('书架墙')
  assert.equal(wall().style, 'books')
  assert.equal(wall().door, true)
  await ui.click('家具', '.plan-tools button')
  await ui.click('沙发', '.place-list button')
  await ui.drag([3, 9])
  assert.equal(ui.company().items.at(-1).kind, 'sofa')
  await ui.click('旋转 90°')
  assert.equal(ui.company().items.at(-1).rotation, 1)
  await ui.click('3D 预览')
  ui.render(600)
  await ui.click('撤销')
  assert.equal(ui.company().items.at(-1).rotation, undefined)
  await ui.click('撤销')
  assert.equal(ui.company().items.length, 4)
  await ui.click('重做')
  assert.equal(ui.company().items.length, 5)
  await ui.click('平面建造')
  await ui.select('选择布置对象', wall().id)
  await ui.click('移除隔断')
  assert.equal(ui.company().layout.walls.length, 0)
  assert.equal(ui.btn('重做').disabled, true)
  await ui.click('撤销')
  assert.equal(wall().door, true)
})
test('M10 furnished expansion is atomic and hiring at an assigned desk follows its department', async (t) => {
  const { firstSave } = await load('shared/domain/office/model.ts')
  const { sampleLayout } = await load('shared/domain/office/layout.ts')
  const saved = firstSave()
  Object.assign(saved.companies[0], sampleLayout(saved.companies[0]))
  const ui = await openPlanner(t, saved)
  assert.doesNotMatch(ui.d.querySelector('aside').textContent, /套用示范分区/)
  assert.equal(ui.company().layout.areas.length, 2)
  assert.equal(ui.company().items.length, 12)
  await ui.click('3D 预览')
  await ui.select('选择家具', 'D5')
  await ui.click('招聘到此工位')
  assert.equal(ui.d.querySelector('[name="dept"]').value, '内容部')
  ui.val('name', '千禾')
  ui.val('role', '运营')
  await ui.click('确认入职')
  assert.equal(ui.company().staff.at(-1).seat, 'D5')
  assert.equal(ui.company().staff.at(-1).dept, '内容部')
  await ui.click('布置', 'nav button')
  assert.ok(ui.btn('撤销').disabled)
})

async function startDelegation(ui) {
  const grant = ui.d.querySelector('.plan-confirm input')
  assert.ok(!grant.checked && !grant.disabled)
  grant.click()
  await wait()
  await ui.click('交给主管')
  await wait()
}
test('M11 supervisor assigns selected departments, briefs the CEO in person and keeps manual planning available', async (t) => {
  const ui = await run(t)
  await ui.click('主管托管')
  await fillMission(ui)
  const selected = (name) => ui.btn('允许调度' + name).getAttribute('aria-pressed')
  assert.equal(selected('阿言'), 'true')
  assert.equal(selected('小满'), 'false')
  assert.equal(selected('阿禾'), 'false')
  assert.equal(ui.d.querySelector('[aria-label="托管主管"]').value, ui.company().staff[1].id)
  ui.d.querySelector('.plan-confirm input').click()
  await wait()
  await ui.click('允许调度阿禾')
  assert.ok(ui.btn('交给主管').disabled)
  await ui.click('允许调度小满')
  ui.d.querySelector('.plan-confirm input').click()
  await wait()
  const goal = ui.d.querySelector('[aria-label="团队目标"]').value
  typeInto(ui, '[aria-label="团队目标"]', goal + '请标明行号。')
  await wait()
  assert.ok(ui.btn('交给主管').disabled)
  await startDelegation(ui)
  const task = ui.company().tasks[0]
  assert.equal(
    task?.state,
    'review',
    task?.work.message ?? ui.d.querySelector('dialog')?.textContent,
  )
  assert.equal(task.work.plan.parts[0].member.name, '阿言')
  assert.equal(task.work.plan.parts[1].member.name, '小满')
  assert.equal(task.work.plan.parts[2].member.name, '阿言')
  assert.equal(task.work.plan.parts[3].member.name, '阿禾')
  assert.match(
    ui.d.querySelector('.supervisor-message').textContent,
    /林夏.*4\/4.*3 个部门.*2 条风险/,
  )
  assert.equal(ui.all('.mail-hit').length, 1)
  ui.render(450)
  await wait()
  assert.match(ui.btn('查看林夏').textContent, /前往汇报/)
  await ui.click('听主管汇报')
  for (let i = 2; i <= 34; i++) ui.render(200 + i * 250)
  await wait()
  assert.match(ui.d.querySelector('.scene-line').textContent, /4 项工作已交齐.*2 条风险/)
  const back = await run(t, ui.state())
  await back.click('查看林夏的汇报')
  await back.click('验收通过')
  await back.click('办公室', 'nav button')
  assert.equal(back.all('.supervisor-inbox').length, 0)
  await back.click('文件中心')
  assert.match(back.d.querySelector('.shelf-row').textContent, /主管托管/)
  await back.click('项目', 'nav button')
  await back.click('目标派工')
  assert.equal(back.all('.plan-options button').length, 4)
})
test('M11 an incomplete handoff returns to the CEO with no live grant, same task and no expanded scope', async (t) => {
  const ui = await run(t)
  await ui.click('主管托管')
  await fillMission(ui)
  typeInto(ui, '[aria-label="派工资料"]', '团队已发布主要产品。')
  await wait()
  await startDelegation(ui)
  const first = ui.company().tasks[0]
  assert.equal(first.state, 'blocked')
  assert.ok(first.work.plan.parts.every((p) => p.member.name === '阿言'))
  assert.equal(first.work.body, undefined)
  await ui.click('办公室', 'nav button')
  assert.match(ui.d.querySelector('.supervisor-inbox').textContent, /待补资料/)
  await ui.click('查看林夏的汇报')
  await ui.click('补充资料')
  assert.equal(ui.d.querySelector('[aria-label="派工资料"]').value, '')
  assert.equal(ui.btn('允许调度阿禾').getAttribute('aria-pressed'), 'false')
  assert.equal(ui.btn('交给主管').disabled, true)
  await fillMission(ui)
  await startDelegation(ui)
  const next = ui.company().tasks[0]
  assert.equal(next.id, first.id)
  assert.equal(next.round, 2)
  assert.equal(next.state, 'review')
  assert.equal(next.work.delegation.pool.length, 1)
})
test('M11 model planning reserves a single call, excludes attachment and identities and works after tab close', async (t) => {
  const b = dutyBridge(t, true)
  const ui = await run(t, undefined, b)
  await ui.click('主管托管')
  await fillMission(ui)
  typeInto(ui, '[aria-label="团队目标"]', '列出重要决定和两个标题。')
  await wait()
  await ui.click('允许调度阿禾')
  await ui.click('主管模型 · 1 次')
  await startDelegation(ui)
  assert.equal(b.calls.length, 0)
  assert.equal(ui.company().duty.ledger.jobs[0].status, 'budget')
  await ui.click('等待额度')
  await ui.click('调整预算')
  ui.val('calls', '1')
  await ui.click('保存预算')
  await ui.click('继续本次授权')
  await wait()
  assert.equal(b.calls.length, 1)
  const request = b.calls[0].body
  assert.deepEqual(
    request.tools.map((t) => t.function.name),
    ['assign_team'],
  )
  assert.match(JSON.stringify(request), /重要决定/)
  assert.doesNotMatch(JSON.stringify(request), /公开引语|采访记录|阿言|阿禾|林夏|小满工作室/)
  assert.equal(JSON.parse(JSON.parse(request.messages[1].content).source).length, 2)
  const saved = ui.state()
  ui.w.close()
  b.calls[0].resolve(
    Response.json({
      choices: [
        {
          finish_reason: 'tool_calls',
          message: {
            tool_calls: [
              {
                type: 'function',
                function: {
                  name: 'assign_team',
                  arguments: JSON.stringify({
                    assignments: [
                      { kind: 'facts', candidate: 1 },
                      { kind: 'titles', candidate: 2 },
                    ],
                  }),
                },
              },
            ],
          },
        },
      ],
      usage: { prompt_tokens: 60, completion_tokens: 20 },
    }),
  )
  await wait()
  const back = await run(t, saved, b)
  await back.advance(2000)
  const task = back.company().tasks[0]
  assert.equal(task.state, 'review', task.work.message)
  assert.equal(task.work.plan.parts[1].member.name, '阿禾')
  assert.equal(task.work.usage.input, 60)
  assert.equal(back.company().duty.ledger.totals.used, 1)
  assert.equal(back.all('.supervisor-inbox').length, 1)
  assert.equal(b.calls.length, 1)
})

test('A08 approved cover uses the selected title, version and PNG export callback', async (t) => {
  const ui = await run(t)
  await briefAndDeliver(ui)
  const first = ui.company().projects[0].tasks.designer.output
  await ui.click('正文', 'dialog button')
  await ui.click('编辑正文')
  typeInto(ui, '[aria-label="编辑项目正文"]', '# 未获批准的标题\n\n只供讨论。')
  await wait()
  await ui.click('保存为新版本')
  await choose(ui, '选择正文版本', '1')
  await ui.click('验收并归档')
  // Record drawing operations and the encoder handoff. jsdom has no PNG encoder.
  const drawn = []
  const context = {
    save() {},
    restore() {},
    fillRect() {},
    beginPath() {},
    fill() {},
    arc() {},
    translate() {},
    rotate() {},
    roundRect() {},
    lineTo() {},
    closePath() {},
    measureText: (text) => ({ width: Array.from(text).length * 30 }),
    fillText(text, x) {
      if (x === 67) drawn.push(text)
    },
  }
  const prototype = ui.w.HTMLCanvasElement.prototype
  const original = prototype.getContext
  prototype.getContext = function (kind) {
    return kind === '2d' && this.closest('dialog') ? context : original.call(this, kind)
  }
  await ui.click('封面', 'dialog button')
  const canvas = ui.d.querySelector('dialog canvas')
  assert.deepEqual([canvas.width, canvas.height], [1200, 512])
  assert.equal(drawn.join(''), first.replace(' · ', ''))
  const encoded = new Blob([], { type: 'image/png' })
  canvas.toBlob = (callback, type) => {
    assert.equal(type, encoded.type)
    callback(encoded)
  }
  await ui.click('下载封面.png')
  assert.equal(ui.downloads.length, 1)
  assert.equal(ui.downloads[0].blob, encoded)
  assert.match(ui.downloads[0].name, /^封面-V1-已批准-.*\.png$/)
})
