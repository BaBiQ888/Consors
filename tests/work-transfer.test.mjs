import { fillProject, fillPrivate, fillMeeting } from './office-inputs.mjs'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { config, gatewayPage } from '../backend/dist/http/gateway.js'
import { openDuty } from '../backend/dist/modules/workforce/application/duty.js'
import { html, run, wait } from './browser-fixture.mjs'

async function until(check) {
  for (let i = 0; i < 80; ++i) {
    if (check()) return
    await wait()
  }
  assert.fail('未出现预期的派工界面')
}

async function hosted(t, initial, holdSpeech) {
  let funded = false
  const settings = config({ CONSORS_MODEL: 'transfer-fixture' }, true)
  const duty = openDuty({ path: ':memory:', settings, transport: assert.fail })
  t.after(() => duty.close())
  const requests = []
  const ui = await run(t, initial, {
    html: gatewayPage(html, settings, true),
    client: 'e'.repeat(48),
    async fetch(url, opts) {
      const body = JSON.parse(opts.body)
      if (url === '/api/duty') {
        if (holdSpeech && !funded) {
          await duty.request({
            client: body.client, company: body.company, action: 'limit', target: '', calls: 1, usd: null,
          })
          funded = true
        }
        if (holdSpeech && body.action === 'submit') {
          holdSpeech.push({ ticket: body.ticket, signal: opts.signal })
          return new Promise((_, reject) =>
            opts.signal.addEventListener('abort', () => reject(opts.signal.reason), { once: true }),
          )
        }
        return Response.json(await duty.request(body))
      }
      assert.equal(url, '/api/harness')
      requests.push(body)
      if (body.op === 'record') return Response.json({ session: { owner: body.owner } })
      return Response.json({ employees: [], tasks: [], sessions: [] })
    },
  })
  return { ...ui, requests }
}

async function change(ui, label, value) {
  const el = ui.d.querySelector('[aria-label="' + label + '"]')
  assert.ok(el, label)
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set.call(el, value)
  el.dispatchEvent(new ui.w.Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }))
  await wait()
}

async function expand(ui) {
  await ui.click('转自主派工', '.hr-transfer summary')
  await until(() => ui.d.querySelector('.hr-transfer .rewrite-preview'))
  assert.equal(ui.d.querySelector('.hr-panel'), null)
}

async function openDraft(ui, { owner, goal, id, name, text = '' }) {
  await ui.click('打开派工草稿')
  await until(() => ui.d.querySelector('.hr-panel [aria-label="工作目标"]'))
  const panel = ui.d.querySelector('.hr-panel')
  const field = (label) => panel.querySelector('[aria-label="' + label + '"]')
  assert.equal(field('工作目标').value, goal)
  assert.equal(field('授权资料').value, text)
  assert.equal(field('工作单负责人').value, owner)
  assert.equal(field('授权本工作单').checked, false)
  assert.equal(
    panel.querySelectorAll('input[aria-label^="允许"][aria-label$="参与"]:checked').length,
    1,
  )
  assert.equal(panel.querySelector('.hr-capability code').textContent, id)
  assert.ok(panel.textContent.includes(name + '转自主派工'))
  for (const row of ui.requests) {
    assert.ok(['read', 'sessions'].includes(row.op), row.op)
    const fields = row.op === 'read' ? ['ifRevision', 'sessionChanges'] : ['owners']
    assert.ok(Object.keys(row).every((k) => ['company', 'client', 'op', ...fields].includes(k)))
    if (row.op === 'sessions')
      assert.ok(row.owners.every((id) => ui.company().staff.some((s) => s.id === id)))
  }
}

async function project(ui) {
  await ui.click('会议', 'nav button')
  ui.d.querySelector('.project-entry').click()
  await wait()
  await fillProject(ui, true)
  ui.d.querySelector('.grant input').click()
  await wait()
  await ui.click('立项并开会')
  await until(() => ui.d.querySelector('[aria-label="点名"]'))
  return ui.company().projects[0]
}

async function receipt(t, mode) {
  const offline = await run(t)
  await offline.click('私聊交付')
  await offline.click(mode)
  await fillPrivate(offline, true)
  offline.d.querySelector('.grant input').click()
  await wait()
  await offline.click('发送并执行')
  await until(() => offline.company().tasks[0]?.work?.body)
  assert.equal(offline.d.querySelector('.hr-transfer'), null)
  return offline.state()
}

async function inspect(t, state) {
  const ui = await hosted(t, state)
  await ui.click('项目', 'nav button')
  ui.d.querySelector('.task-row').click()
  await wait()
  await expand(ui)
  return ui
}

test('旧智能处理回执仅带目标，保留来源与负责人，不复用授权或自动派工', async (t) => {
  // Historical auto receipts are readable, but no new rule-based decisions are offered.
  const state = await receipt(t, '本地摘录')
  const work = state.companies.find((c) => c.id === state.active).tasks[0].work
  work.name = '本地自主处理'
  work.auto = { tools: ['build_brief', 'request_material'], decision: { tool: 'build_brief' } }
  const ui = await inspect(t, state)
  const task = ui.company().tasks[0]
  assert.equal(ui.d.querySelector('.hr-transfer input').checked, false)
  assert.equal(ui.requests.length, 0)
  await openDraft(ui, { owner: task.owner, goal: task.work.prompt, id: task.id, name: '智能处理' })
  assert.deepEqual(ui.company().tasks, [task])
  await ui.click('关闭工作台')
  assert.ok(ui.btn('继续编辑'))
  await ui.click('放弃修改并离开')
  assert.ok(ui.d.querySelector('.agent-choice'))
})

test('旧私聊超长交付稿不截断或转入新单', async (t) => {
  const state = await receipt(t, '本地摘录')
  const task = state.companies.find((c) => c.id === state.active).tasks[0]
  delete task.work.style
  task.work.body = '文'.repeat(12001)
  const ui = await inspect(t, state)
  const preview = ui.d.querySelector('.hr-transfer')
  assert.match(preview.textContent, /资料过长/)
  assert.equal(preview.querySelector('input'), null)
  await openDraft(ui, { owner: task.owner, goal: task.work.prompt, id: task.id, name: '私聊' })
})

test('资料核查只在勾选后带入核查稿，不附带原始文件', async (t) => {
  const ui = await inspect(t, await receipt(t, '资料核查'))
  const task = ui.company().tasks[0]
  await ui.click('另带入当前交付稿', '.hr-transfer input')
  await openDraft(ui, {
    owner: task.owner,
    goal: task.work.prompt,
    id: task.id,
    name: '资料核查',
    text: task.work.body,
  })
})

test('项目群聊点名变化清除资料选择，只带入最后一条消息', async (t) => {
  const ui = await hosted(t)
  const room = await project(ui)
  assert.deepEqual(room.posts, [])
  await change(ui, '群聊消息', '请仅引用本条会议留言。')
  await ui.click('发送消息')
  const p = ui.company().projects[0]
  assert.deepEqual(p.posts.map((m) => m.by), ['CEO'])
  assert.ok(!ui.requests.some((r) => r.op === 'record'))
  const selected = () => ui.d.querySelector('.hr-transfer input')
  await expand(ui)
  selected().click()
  await wait()
  assert.equal(selected().checked, true)
  await change(ui, '点名', 'editor')
  assert.equal(selected().checked, false)
  selected().click()
  await wait()
  await openDraft(ui, {
    owner: p.members.editor.id,
    goal: p.goal,
    id: p.id,
    name: '项目群聊',
    text: p.posts.at(-1).text,
  })
  assert.deepEqual(ui.company().projects[0].posts, p.posts)
})

test('项目返工以当前批注和指定行建立草稿，原稿与未提交批注不变', async (t) => {
  const offline = await run(t)
  await project(offline)
  await offline.click('CEO 拍板')
  await offline.click('确认并派工')
  await until(() => offline.company().projects[0].stage === 'review')
  const ui = await hosted(t, offline.state())
  const p = ui.company().projects[0]
  await ui.click('项目', 'nav button')
  await ui.click('打开项目' + p.title)
  await ui.click('查看交付')
  await ui.click('批注返工')
  await expand(ui)
  assert.equal(ui.d.querySelector('.hr-transfer button'), null)
  await change(ui, '给编辑的批注', '只复核开头')
  assert.equal(ui.d.querySelector('.hr-transfer input'), null)
  await change(ui, '批注位置', '1')
  await ui.click('另带入第 1 行', '.hr-transfer input')
  await change(ui, '给编辑的批注', '请精简开头')
  assert.equal(ui.d.querySelector('.hr-transfer input').checked, false)
  await ui.click('另带入第 1 行', '.hr-transfer input')
  await openDraft(ui, {
    owner: p.members.editor.id,
    goal: '复核 V1 的返工要求 · 请精简开头',
    id: p.id,
    name: '项目返工',
    text: p.review.versions[0].body.split('\n')[0],
  })
  assert.equal(ui.d.querySelector('[aria-label="给编辑的批注"]').value, '请精简开头')
  assert.deepEqual(ui.company().projects[0].review, p.review)
})

test('智能会议阻止讨论中或有未提交意见时跳转，不自动拍板', async (t) => {
  const sent = []
  const ui = await hosted(t, undefined, sent)
  await ui.click('经营工作台', 'nav button')
  await ui.click('智能会议', '.ws-menu button')
  await fillMeeting(ui)
  ui.d.querySelector('.m16-consent input').click()
  await wait()
  await ui.click('召开会议')
  await expand(ui)
  assert.equal(ui.btn('自动讨论本题').disabled, true)
  await until(() => !ui.d.querySelector('.m16-consent input').disabled)
  ui.d.querySelector('.m16-consent input').click()
  await wait()
  await ui.click('自动讨论本题')
  await until(() => sent.length === 1)
  assert.equal(sent[0].ticket.kind, 'reply')
  assert.equal(ui.d.querySelector('.hr-transfer button'), null)
  await ui.click('暂停讨论')
  const current = ui.company().m16.meetings[0]
  assert.equal(sent[0].signal.aborted, true)
  assert.equal(sent[0].ticket.target, current.id)
  assert.equal(current.calls, 1)
  assert.deepEqual(current.issues[0].posts, [])
  assert.ok(!ui.requests.some((request) => request.op === 'record'))
  await change(ui, 'CEO 意见', '确认数据')
  assert.equal(ui.d.querySelector('.hr-transfer button'), null)
  await ui.click('插话')
  const meeting = ui.company().m16.meetings[0]
  const who = ui.all('[aria-label="点名发言"] option').find((o) => o.value && !o.disabled).value
  await change(ui, '点名发言', who)
  await ui.click('另带入本议题最后一条发言', '.hr-transfer input')
  await openDraft(ui, {
    owner: who,
    goal: meeting.issues[0].title,
    id: meeting.id,
    name: '智能会议',
    text: '确认数据',
  })
  assert.equal(ui.company().tasks.length, 0)
  assert.deepEqual(ui.company().m16.meetings[0], meeting)
})
