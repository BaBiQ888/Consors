import assert from 'node:assert/strict'
import { test } from 'node:test'
import { config, createHandler } from '../backend/dist/http/gateway.js'
import { openEmployeeRepository } from '../backend/dist/modules/employees/application/recovery.js'
import { createSessions } from '../backend/dist/modules/employees/application/sessions.js'
import { openHarness } from '../backend/dist/modules/employees/runtime.js'
import { createKernel } from '../backend/dist/modules/runtime/kernel.js'
import { openDuty } from '../backend/dist/modules/workforce/application/duty.js'
import { api } from '../shared/dist/contracts/api.js'
import { html, run, wait } from './browser-fixture.mjs'
import { call } from './work-order-fixture.mjs'
import { load } from './load.mjs'

const { firstSave } = await load('shared/domain/office/model.ts')
const { defaults } = await load('shared/domain/employees/agent.ts')
const instruction = '先回应对方，再给出建议。'
const preference = '请用简短自然的表达。'

async function until(ui, check) {
  for (let n = 0; n < 200; n++) {
    if (check()) return
    await wait()
  }
  assert.fail(ui.d.querySelector('.staff-chat')?.textContent.slice(-360) || '未进入聊天')
}

// Use the shipped page and the real employee queue and ledger. Only the
// provider transport is controlled, with no network access or copied secrets.
async function office(t, calls, reply, profile = {}, options = {}) {
  const initial = options.initial ?? firstSave()
  const team = initial.companies[0]
  const lin = team.staff.find((s) => s.name === '林夏')
  lin.agent = { ...defaults(), system: instruction, ...profile }
  const scope = { client: 'e'.repeat(48), company: team.id }
  const settings = config({ CONSORS_MODEL: 'office-chat-controlled' })
  const store = openEmployeeRepository(':memory:')
  const sessions = createSessions(store.sessionStore)
  const kernel = createKernel(sessions)
  const seen = []
  const commands = []
  const duty = openDuty({
    path: ':memory:',
    settings,
    sessions,
    kernel,
    async transport(url, options) {
      assert.equal(url, settings.endpoint)
      const request = JSON.parse(options.body)
      const input = JSON.parse(request.messages.at(-1).content)
      const data = JSON.parse(input.source)
      seen.push({ request, input, data })
      const content = await reply(data.message, seen.length)
      return Response.json({
        choices: [{ finish_reason: 'stop', message: { role: 'assistant', content } }],
        usage: { prompt_tokens: 12, completion_tokens: 9 },
      })
    },
  })
  const harness = openHarness({
    store,
    sessions,
    kernel,
    settings,
    duty,
    env: {},
    transport: options.serveOrder ?? assert.fail,
  })
  t.after(() => {
    harness.close()
    duty.close()
    sessions.close()
    store.close()
  })
  const board = (cmd) => harness.request({ ...scope, ...cmd })
  const ledger = () => duty.request({ ...scope, action: 'sync' })
  // Begin in Lin's existing session, as if a meeting had taken place.
  const { session } = await board({ op: 'record', kind: 'reply', owner: lin.id, id: 'm16/intro' })
  await board({
    op: 'preference',
    owner: lin.id,
    session: session.id,
    approved: true,
    previous: '',
    text: preference,
  })
  if (calls) duty.request({ ...scope, action: 'limit', target: '', calls, usd: null })
  const handle = createHandler(settings, html, assert.fail, duty, undefined, harness)
  const { origin } = settings
  const host = new URL(origin).host
  const page = await handle(new Request(origin, { headers: { host } }))
  const ui = await run(t, initial, {
    client: scope.client,
    html: await page.text(),
    async fetch(path, opts) {
      const payload = JSON.parse(opts.body)
      commands.push(path === api.agentRuntime ? payload.command : payload)
      return handle(
        new Request(origin + path, { ...opts, headers: { ...opts.headers, host, origin } }),
      )
    },
  })
  await until(ui, () => ui.company().duty?.ledger?.limits[''].calls === calls)
  const log = () => ui.d.querySelector('.staff-chat-log')?.textContent || ''
  const input = () => ui.d.querySelector('#employee-message')
  const open = async (name) => {
    await ui.click('查看' + name)
    await until(ui, input)
    assert.ok(ui.d.querySelector('.staff-chat'))
    assert.equal(ui.d.querySelector('#employee-goal'), null)
    assert.equal(ui.d.querySelector('[aria-label="授权本次自主工作"]'), null)
  }
  const send = async (text) => {
    await ui.fill('#employee-message', text)
    const button = ui.btn('发送', '.staff-chat button')
    assert.equal(button.disabled, false)
    button.click()
    await wait()
  }
  for (const [key, value] of options.cache ?? []) ui.w.sessionStorage.setItem(key, value)
  for (const [key, value] of options.saved ?? []) ui.w.localStorage.setItem(key, value)
  await open('林夏')
  return { ...ui, lin, session, seen, commands, ledger, board, open, send, log, input }
}

test('总经理直接聊天沿用公司助手身份，连续回复不带管理工具、员工偏好或派工', async (t) => {
  const ui = await office(t, 4, async (message) => '讨论一下' + message)
  await ui.fill('#employee-message', '林夏的私人草稿')
  const log = () => ui.d.querySelector('.manager-chat .staff-chat-log')?.textContent ?? ''
  const ask = async (message) => {
    await ui.fill('#manager-message', message)
    const send = ui.btn('发送', '.manager-chat button')
    send.click()
    send.click()
    await until(ui, () => log().includes('讨论一下' + message))
  }
  await ui.click('和总经理聊天', '.pins button')
  assert.equal(ui.seen.length, 0)
  assert.equal(ui.d.querySelector('#company-request'), null)
  await ask('帮我安排活动')
  await ui.click('关闭', '.manager-panel button')
  assert.equal(ui.input().value, '林夏的私人草稿')
  await ui.click('和总经理聊天', '.pins button')
  await ask('先准备什么')
  assert.equal(ui.seen.length, 2)
  for (const { request, input, data } of ui.seen) {
    assert.equal(request.tools, undefined)
    assert.equal(input.role, '总经理')
    assert.equal(data.name, '总经理')
    assert.ok(!JSON.stringify(request).includes(preference))
    assert.ok(!JSON.stringify(request).includes('林夏的私人草稿'))
  }
  assert.deepEqual(ui.seen[1].data.history, [{ message: '帮我安排活动', reply: '讨论一下帮我安排活动' }])
  const { jobs, totals } = ui.ledger()
  assert.equal(totals.used, 2)
  assert.ok(jobs.every(j => j.owner === '_company_assistant' && j.sessionId === jobs[0].sessionId))
  assert.ok(jobs[0].sessionId && jobs[0].sessionId !== ui.session.id)
  assert.equal(ui.company().tasks.length, 0)
  assert.deepEqual((await ui.board({ op: 'read' })).tasks, [])
  assert.equal(ui.d.querySelector('.manager-panel .staff-chat-drafts'), null)
})

test('员工聊天 · 零额度时问候与其他消息都保留草稿，不生成回复、不派工或调整预算', async (t) => {
  const ui = await office(t, 0, assert.fail)
  await ui.fill('#employee-message', '你好')
  const enter = (extra) =>
    ui
      .input()
      .dispatchEvent(
        new ui.w.KeyboardEvent('keydown', {
          key: 'Enter',
          bubbles: true,
          cancelable: true,
          ...extra,
        }),
      )
  assert.ok(enter({ isComposing: true }))
  assert.ok(enter({ shiftKey: true }))
  await wait()
  assert.equal(ui.input().value, '你好')
  assert.equal(enter(), false)
  await wait()
  assert.equal(ui.input().value, '你好')
  assert.equal(ui.btn('发送', '.staff-chat button').disabled, true)
  assert.match(ui.d.querySelector('.staff-chat-note').textContent, /草稿未发送/)
  assert.equal(ui.d.querySelector('.staff-exchange'), null)
  assert.doesNotMatch(ui.log(), /你好|本机问候/)
  await ui.fill('#employee-message', '请分析这个月的销售趋势')
  assert.equal(ui.btn('发送', '.staff-chat button').disabled, true)
  assert.equal(ui.d.querySelector('.staff-exchange'), null)
  assert.match(ui.d.querySelector('.staff-chat').textContent, /预算|额度/)
  assert.equal(ui.input().value, '请分析这个月的销售趋势')
  await ui.click('设置预算', '.staff-chat button')
  assert.equal(ui.d.querySelector('dialog .duty-budget [name="calls"]').value, '0')
  await ui.click('关闭', 'dialog button')
  assert.equal(ui.input().value, '请分析这个月的销售趋势')
  assert.equal(ui.ledger().limits[''].calls, 0)
  assert.deepEqual(ui.ledger().jobs, [])
  assert.deepEqual(ui.company().tasks, [])
  assert.deepEqual(ui.seen, [])
  assert.ok(!ui.commands.some((c) => c.op === 'submit' || ['submit', 'limit'].includes(c.action)))
})

test('员工聊天 · 未连接服务时只保留输入，不生成本机回复', async (t) => {
  const ui = await run(t, firstSave())
  await ui.click('查看林夏')
  await ui.fill('#employee-message', '你好')
  assert.equal(ui.btn('发送', '.staff-chat button').disabled, true)
  assert.match(ui.d.querySelector('.staff-chat-note').textContent, /本机服务.*草稿未发送/)
  assert.equal(ui.d.querySelector('.staff-exchange'), null)
  assert.equal(ui.d.querySelector('#employee-message').value, '你好')
})

test('员工聊天 · 员工禁止模型时有余额也不代答或切换到其他模型', async (t) => {
  const ui = await office(t, 2, assert.fail, { model: null })
  await ui.fill('#employee-message', 'hello')
  assert.equal(ui.btn('发送', '.staff-chat button').disabled, true)
  assert.match(ui.d.querySelector('.staff-chat-note').textContent, /员工设置/)
  assert.equal(ui.d.querySelector('.staff-exchange'), null)
  assert.equal(ui.input().value, 'hello')
  assert.deepEqual(ui.seen, [])
  assert.equal(ui.ledger().jobs.length, 0)
})

test('员工聊天 · 复用会议会话和已确认偏好，等待期间防重，其他员工可独立回复', async (t) => {
  const hold = Promise.withResolvers()
  t.after(() => hold.resolve())
  const ui = await office(t, 4, async (text, n) => {
    if (n === 1) await hold.promise
    return '收到消息【' + text + '】'
  })
  assert.equal(ui.seen.length, 0)
  const first = '林夏的保密话题'
  const second = '阿禾的独立话题'
  await ui.fill('#employee-message', first)
  const send = ui.btn('发送', '.staff-chat button')
  send.click()
  send.click()
  await until(ui, () => ui.seen.length === 1)
  assert.equal(ui.seen[0].input.role, ui.lin.role)
  assert.deepEqual(ui.seen[0].data, { name: ui.lin.name, history: [], message: first })
  const system = ui.seen[0].request.messages[0].content
  assert.ok(system.includes(instruction) && system.includes(preference))
  assert.equal(ui.seen[0].request.tools, undefined)
  await ui.open('阿禾')
  assert.ok(!ui.log().includes(first))
  await ui.send(second)
  await until(ui, () => ui.log().includes('收到消息【' + second + '】'))
  assert.equal(ui.seen.length, 2)
  assert.equal(ui.seen[1].data.message, second)
  for (const secret of [first, instruction, preference])
    assert.ok(!JSON.stringify(ui.seen[1]).includes(secret))
  hold.resolve()
  await ui.open('林夏')
  await until(ui, () => ui.log().includes('收到消息【' + first + '】'))
  assert.ok(!ui.log().includes(second))
  await ui.send('接着刚才的话题说')
  await until(ui, () => ui.log().includes('收到消息【接着刚才的话题说】'))
  assert.deepEqual(ui.seen[2].data.history, [
    { message: first, reply: '收到消息【' + first + '】' },
  ])
  assert.ok(!JSON.stringify(ui.seen[2]).includes(second))
  const { jobs, totals } = ui.ledger()
  assert.equal(totals.used, 3)
  assert.equal(jobs.length, 3)
  assert.ok(jobs.every((job) => job.kind === 'private' && job.status === 'done'))
  const own = jobs.filter((job) => job.owner === ui.lin.id)
  assert.equal(own.length, 2)
  assert.ok(own.every((job) => job.sessionId === ui.session.id))
  assert.notEqual(jobs.find((job) => job.owner !== ui.lin.id).sessionId, ui.session.id)
  assert.equal(ui.commands.filter((row) => row.action === 'submit').length, 3)
  assert.ok(!ui.commands.some((row) => row.op === 'submit'))
  assert.deepEqual((await ui.board({ op: 'read' })).tasks, [])
  assert.deepEqual(ui.company().tasks, [])
  assert.doesNotMatch(JSON.stringify(ui.state()), /保密话题|独立话题|接着刚才|收到消息【/)
  await ui.click('清空本页聊天', '.staff-chat button')
  assert.ok(!ui.log().includes(first))
  await ui.send('只聊新的内容')
  await until(ui, () => ui.log().includes('收到消息【只聊新的内容】'))
  assert.deepEqual(ui.seen.at(-1).data.history, [])
  assert.equal(ui.ledger().totals.used, 4)
  assert.equal(ui.ledger().jobs.filter((j) => j.sessionId === ui.session.id).length, 3)
})

test('员工聊天 · 仅携带本人最近六组成功的交流，不在账单不明时自动重发', async (t) => {
  const ui = await office(t, 12, (text) => {
    if (text === '故障消息') throw Error('模拟上游断开')
    return '模型回答-' + text
  })
  for (let i = 1; i <= 8; i++) {
    await ui.send('主题-' + i)
    await until(ui, () => ui.log().includes('模型回答-主题-' + i))
  }
  assert.equal(ui.seen.length, 8)
  assert.deepEqual(
    ui.seen.at(-1).data.history,
    Array.from({ length: 6 }, (_, i) => ({
      message: '主题-' + (i + 2),
      reply: '模型回答-主题-' + (i + 2),
    })),
  )
  await ui.send('故障消息')
  await until(ui, () => ui.ledger().jobs.some((row) => row.status === 'uncertain'))
  await until(ui, () => ui.d.querySelector('.staff-chat').textContent.includes('未自动重发'))
  await ui.open('阿禾')
  await ui.open('林夏')
  assert.equal(ui.seen.length, 9)
  assert.equal(ui.commands.filter((row) => row.action === 'submit').length, 9)
  assert.equal(ui.ledger().totals.used, 9)
  assert.ok(!ui.commands.some((row) => row.action === 'resume'))
  await ui.send('只回答新的问题')
  await until(ui, () => ui.log().includes('模型回答-只回答新的问题'))
  assert.doesNotMatch(JSON.stringify(ui.seen.at(-1).data), /故障消息/)
})

test('员工聊天 · 同一标签页重载恢复，清空有效，岗位变化后不读旧对话', async (t) => {
  const initial = firstSave()
  const loadPage = (cache = [], profile = {}) =>
    office(t, 2, (text) => '已收到' + text, profile, { initial: structuredClone(initial), cache })
  const first = await loadPage()
  await first.send('山茶读本')
  await until(first, () => first.log().includes('已收到山茶读本'))
  await first.fill('#employee-message', '未发送的草稿')
  const cache = Object.entries(first.w.sessionStorage)
  assert.match(JSON.stringify(cache), /山茶读本/)
  assert.doesNotMatch(JSON.stringify(cache), /未发送的草稿|先回应对方|e{48}/)
  assert.doesNotMatch(JSON.stringify(first.state()), /山茶读本/)

  const second = await loadPage(cache)
  await until(second, () => second.log().includes('已收到山茶读本'))
  assert.equal(second.seen.length, 0)
  assert.equal(second.input().value, '')
  await second.send('还记得吗')
  await until(second, () => second.log().includes('已收到还记得吗'))
  assert.deepEqual(second.seen[0].data.history, [
    { message: '山茶读本', reply: '已收到山茶读本' },
  ])
  await second.click('清空本页聊天', '.staff-chat button')
  assert.doesNotMatch(JSON.stringify(Object.entries(second.w.sessionStorage)), /山茶读本|还记得吗/)

  const changed = await loadPage(cache, { system: '新的岗位说明' })
  await changed.send('换个话题')
  await until(changed, () => changed.log().includes('已收到换个话题'))
  assert.deepEqual(changed.seen[0].data.history, [])
  assert.doesNotMatch(changed.log(), /山茶读本/)
})

test('员工聊天 · 本人近期交稿可下载，引用仅发一次，原单清除后复核拒发', async (t) => {
  const result = '# 松风邀请函\n\n周五下午三点在晴川厅见。'
  const ui = await office(t, 6, (text) => '回复' + text, {}, {
    serveOrder: async () => call('finish', { text: result, outcome: 'draft' }),
  })
  await ui.click('交代工作', '.staff-views button')
  await ui.fill('#employee-goal', '写一封邀请函，指令不应出现在聊天里')
  await ui.click('核对派工')
  const main = (name) => [...ui.d.querySelectorAll('.employee-panel button')].find((b) => b.textContent === name)
  await until(ui, () => main('派工') && !main('派工').disabled)
  main('派工').click()
  await wait()
  if (main('确认派工')) {
    main('确认派工').click()
    await wait()
  }
  let order
  for (let n = 0; n < 120; n++) {
    order = (await ui.board({ op: 'read' })).tasks.find((x) => x.phase === 'done')
    if (order) break
    await wait()
  }
  assert.equal(order?.owner, ui.lin.id)
  await ui.click('聊天', '.staff-views button')
  const drafts = '.staff-chat-drafts'
  const buttons = drafts + ' button'
  await until(ui, () => ui.d.querySelector(drafts))
  ui.d.querySelector(drafts + ' summary').click()
  await ui.click('下载 Markdown', buttons)
  await until(ui, () => ui.downloads.length)
  assert.equal(await ui.downloads[0].blob.text(), result)
  assert.equal(ui.downloads[0].name, '松风邀请函.md')
  assert.equal(ui.seen.length, 0)
  await ui.send('先打招呼')
  await until(ui, () => ui.log().includes('回复先打招呼'))
  assert.equal(ui.seen[0].data.draft, undefined)
  await ui.click('引用这份稿', buttons)
  await ui.send('请复核交稿')
  await until(ui, () => ui.log().includes('回复请复核交稿'))
  assert.equal(ui.seen[1].data.draft, result)
  assert.doesNotMatch(JSON.stringify(ui.seen[1]), /指令不应出现在聊天里/)
  await ui.send('只聊别的')
  await until(ui, () => ui.log().includes('回复只聊别的'))
  assert.doesNotMatch(JSON.stringify(ui.seen[2]), /晴川厅|请复核交稿/)
  assert.doesNotMatch(JSON.stringify(Object.entries(ui.w.sessionStorage)), /晴川厅|请复核交稿/)
  await ui.open('阿禾')
  assert.equal(ui.d.querySelector(drafts), null)
  await ui.open('林夏')
  await until(ui, () => ui.d.querySelector(drafts))
  await ui.click('引用这份稿', buttons)
  await ui.board({ op: 'remove', id: order.id, approved: true })
  await ui.send('原工单已清除')
  await until(ui, () => ui.log().includes('未自动重发'))
  assert.equal(ui.seen.length, 3)
  assert.equal(ui.input().value, '原工单已清除')
})

test('员工聊天 · 代理拒绝连接时显示安全提示、保留草稿且不补发', async (t) => {
  const ui = await office(t, 2, () => {
    const cause = Object.assign(Error('private-host'), { code: 'ECONNREFUSED' })
    throw new TypeError('private-transport', { cause })
  })
  await ui.send('检查消息')
  await until(ui, () => ui.d.querySelector('.staff-chat-error')?.textContent.includes('未自动重发'))
  const error = ui.d.querySelector('.staff-chat-error').textContent
  assert.match(error, /代理.*拒绝连接.*核对用量/)
  assert.doesNotMatch(error, /private-host|private-transport|ECONNREFUSED/)
  assert.equal(ui.input().value, '检查消息')
  assert.equal(ui.ledger().jobs[0].status, 'uncertain')
  assert.equal(ui.ledger().totals.used, 1)
  assert.equal(ui.seen.length, 1)
  assert.ok(!ui.commands.some((row) => row.action === 'resume'))
})

test('员工聊天 · 停止已发出的请求，迟到回复不进入记录，已产生的调用仍可核对', async (t) => {
  const hold = Promise.withResolvers()
  t.after(() => hold.resolve())
  const ui = await office(t, 2, async () => {
    await hold.promise
    return '迟到的回复'
  })
  await ui.send('请等我一下')
  await until(ui, () => ui.seen.length === 1)
  await ui.click('停止', '.staff-chat button')
  await until(ui, () => ui.ledger().jobs[0]?.status === 'cancelled')
  hold.resolve()
  await until(ui, () => !ui.input().readOnly && /已停止/.test(ui.log()))
  assert.equal(ui.input().value, '请等我一下')
  assert.doesNotMatch(ui.log(), /迟到的回复/)
  assert.equal(ui.ledger().totals.used, 1)
  assert.equal(ui.commands.filter((c) => c.action === 'stop').length, 1)
})

test('员工聊天 · 手动保存预算不补发问候，主动发送后仅显示一次模型回执', async (t) => {
  const ui = await office(t, 0, (text) => '我收到的是' + text)
  await ui.fill('#employee-message', '你好')
  assert.equal(ui.btn('发送', '.staff-chat button').disabled, true)
  assert.equal(ui.d.querySelector('.staff-exchange'), null)
  await ui.click('设置预算', '.staff-chat button')
  const cap = ui.d.querySelector('dialog .duty-budget [name="calls"]')
  await ui.fill(cap, '2')
  await ui.click('保存预算', 'dialog button')
  await until(ui, () => ui.company().duty.ledger.limits[''].calls === 2)
  await ui.click('关闭', 'dialog button')
  assert.equal(ui.input().value, '你好')
  assert.equal(ui.seen.length, 0)
  assert.equal(ui.ledger().jobs.length, 0)
  await ui.click('发送', '.staff-chat button')
  await until(ui, () => ui.log().includes('我收到的是你好'))
  assert.equal(ui.seen.length, 1)
  assert.equal(ui.seen[0].data.message, '你好')
  assert.equal(ui.all('.staff-received').length, 1)
  assert.equal(ui.d.querySelector('.staff-received').textContent, '我收到的是你好')
  assert.deepEqual(ui.seen[0].data.history, [])
  assert.equal(ui.ledger().totals.used, 1)
  assert.equal(ui.company().tasks.length, 0)
})

test('员工聊天 · 本机续聊须主动启用，重开沿用普通对话，清空和换岗阻止复用', async (t) => {
  const initial = firstSave()
  const page = (saved = [], profile = {}) => office(t, 3, (text) => '答复' + text,
    profile, { initial: structuredClone(initial), saved })
  const first = await page()
  const toggle = (ui) => ui.d.querySelector('[aria-label="在此浏览器保留聊天"]')
  const stored = (ui) => Object.entries(ui.w.localStorage).filter(([key]) => key.startsWith('consors:chat:'))
  await first.send('周六读书')
  await until(first, () => first.log().includes('答复周六读书'))
  assert.deepEqual(stored(first), [])
  await until(first, () => toggle(first) && !toggle(first).disabled)
  toggle(first).click()
  await until(first, () => stored(first).length === 1)
  const snapshot = stored(first)
  assert.doesNotMatch(JSON.stringify(snapshot), /e{48}|先回应对方/)
  const next = await page(snapshot)
  await until(next, () => next.log().includes('答复周六读书'))
  assert.equal(next.seen.length, 0)
  await next.send('几点')
  await until(next, () => next.log().includes('答复几点'))
  assert.equal(next.seen[0].data.history[0].message, '周六读书')
  await next.click('清空本机聊天', '.staff-chat button')
  assert.deepEqual(stored(next), [])
  assert.doesNotMatch(JSON.stringify(Object.entries(next.w.sessionStorage)), /周六读书|几点/)
  const changed = await page(snapshot, { system: '新职务' })
  await changed.send('您好')
  await until(changed, () => changed.log().includes('答复您好'))
  assert.deepEqual(changed.seen[0].data.history, [])
  assert.deepEqual(stored(changed), [])
})
