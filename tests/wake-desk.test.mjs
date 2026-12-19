import assert from 'node:assert/strict'
import { test } from 'node:test'
import { config, gatewayPage } from '../backend/dist/http/gateway.js'
import { openDuty } from '../backend/dist/modules/workforce/application/duty.js'
import { html, run, wait } from './browser-fixture.mjs'
import { load } from './load.mjs'

const { receiptFor, workLabel, workAttention } = await load('frontend/modules/employees/hooks/harnessClient.ts')
const ack = ({ id, mode, version, revision }) => ({
  id, mode, version, revision: revision + 1, accepted: true, duplicate: false,
})

test('M84 唤醒回执核对操作与两层版本，重复确认仍须匹配，旧工作单保持原标签', () => {
  const command = { op: 'wake', mode: 'evidence', id: 'work', version: 'call', revision: 3 }
  const verify = receiptFor(command)
  const receipt = ack(command)
  verify(receipt)
  verify({ ...receipt, duplicate: true })
  for (const patch of [
    { id: 'other' }, { mode: 'quiet' }, { version: 'old' }, { revision: 3 },
    { accepted: false }, { duplicate: undefined },
  ]) assert.throws(() => verify({ ...receipt, ...patch }), /无法核对/)
  assert.throws(() => verify(null), /无法核对/)
  assert.equal(workLabel({ phase: 'queued' }), '排队中')
  assert.equal(workLabel({ phase: 'waiting' }), '等同事回复')
})

test('M84 等证据和静默照常计数，工作单优先提示待核账或审批的分项', () => {
  const waiting = { root: 'one', phase: 'listening' }
  const approval = { root: 'one', phase: 'approval' }
  const uncertain = { root: 'one', phase: 'uncertain' }
  const quiet = { root: 'two', phase: 'queued', wake: { quiet: true } }
  const { byRoot, count } = workAttention([
    waiting, uncertain, approval, { root: 'one', phase: 'queued' }, quiet,
  ])
  assert.equal(count, 4)
  assert.equal(byRoot.get('one'), uncertain)
  assert.equal(byRoot.get('two'), quiet)
  assert.equal(workAttention([waiting, approval]).byRoot.get('one'), approval)
})

async function until(check) {
  for (let i = 0; i < 120; i++) {
    if (check()) return
    await wait()
  }
  assert.fail('等待事件唤醒面板超时')
}

async function desk(t) {
  const settings = config({ CONSORS_MODEL: 'controlled' }, true)
  const duty = openDuty({ settings, path: ':memory:', transport: assert.fail })
  t.after(() => duty.close())
  const stats = { waiting: 1, quiet: 0, queued: 0, oldestMs: 0, lastDelayMs: 0 }
  const writes = []
  const board = { tasks: [], employees: [], sessions: [], wakeStats: stats }
  const server = { respond: ack }
  const ui = await run(t, undefined, {
    client: 'd'.repeat(48),
    html: gatewayPage(html, settings, true),
    async fetch(url, options) {
      const data = JSON.parse(options.body)
      if (url === '/api/duty') return Response.json(duty.request(data))
      assert.equal(url, '/api/harness')
      if (data.op === 'read') return Response.json(board)
      writes.push(data)
      assert.equal(data.op, 'wake')
      return Response.json(server.respond(data))
    },
  })
  const since = ui.w.Date.now()
  const team = ui.company().staff.slice(0, 2).map((person) => person.id)
  const task = {
    id: 'one', root: 'one', owner: team[0], team, engine: 'model',
    goal: '核对日期', phase: 'listening', history: [], result: '',
    attempts: 1, limit: 6, usage: { input: 2, output: 1, unknown: 0 },
    created: since, updated: since,
    wake: {
      kind: 'evidence', revision: 0, version: 'wait-1', reason: '请补充开馆日',
      since, expires: since + 60_000, quiet: false,
    },
  }
  board.tasks.push(task)
  await ui.click('经营工作台', 'nav button')
  await ui.click('查看后台工作单', '.hr-intro button')
  const input = () => ui.d.querySelector('.hr-wake textarea')
  const consent = () => ui.d.querySelector('.hr-wake input')
  const panel = () => ui.d.querySelector('.hr-panel').textContent
  const write = async (value) => {
    Object.getOwnPropertyDescriptor(ui.w.HTMLTextAreaElement.prototype, 'value').set.call(input(), value)
    input().dispatchEvent(new ui.w.Event('input', { bubbles: true }))
    await wait()
  }
  await until(input)
  return { ...ui, server, task, board, stats, input, consent, write, panel, writes }
}

test('M84 补证前逐次同意，静默换版要复核，错回执保留草稿，同一事件只在用户重试时重发', async (t) => {
  const ui = await desk(t)
  const { task, stats, server, consent, input, panel, writes } = ui
  const submit = () => ui.btn('提交证据')
  assert.match(panel(), /请补充开馆日/)
  assert.match(panel(), /等证据 1/)
  assert.equal(input().maxLength, 1200)
  input().focus()
  assert.equal(ui.d.activeElement, input())
  assert.match(input().getAttribute('aria-label'), /补充证据/)
  await ui.write('   ')
  assert.equal(consent().disabled, true)
  await ui.write('周三')
  consent().click()
  await wait()
  assert.equal(submit().disabled, false)
  await ui.write('周五')
  assert.equal(consent().checked, false)
  consent().click()
  await wait()
  server.respond = (data) => {
    task.wake.revision++
    task.wake.quiet = true
    stats.quiet = 1
    return ack(data)
  }
  await ui.click('静默唤醒')
  await until(() => panel().includes('恢复唤醒'))
  assert.equal(writes[0].mode, 'quiet')
  assert.equal('text' in writes[0], false)
  assert.equal(input().value, '周五')
  assert.equal(consent().checked, false)
  assert.equal(submit().disabled, true)
  consent().click()
  await wait()
  server.respond = (data) => ({ ...ack(data), version: 'wrong', tasks: [] })
  submit().click()
  submit().click()
  await until(() => panel().includes('无法核对唤醒操作回执') && !submit().disabled)
  assert.equal(writes.length, 2)
  assert.equal(input().value, '周五')
  server.respond = (data) => {
    task.phase = 'queued'
    Object.assign(task.wake, { receivedAt: task.created + 100, revision: 2 })
    Object.assign(stats, { waiting: 0, queued: 1, oldestMs: 350 })
    return { ...ack(data), duplicate: true, tasks: [] }
  }
  await ui.click('提交证据')
  await until(() => !input() && panel().includes('静默中 · 已收事件'))
  assert.match(panel(), /最长积压 350 毫秒/)
  assert.ok(!panel().includes('周五'))
  assert.equal(writes.length, 3)
  assert.deepEqual(writes[2], writes[1])
  const { eventId, client, company, ...sent } = writes[2]
  assert.match(eventId, /^[0-9a-f-]{36}$/)
  assert.equal(company, ui.company().id)
  assert.deepEqual(sent, {
    op: 'wake', mode: 'evidence', id: 'one', version: 'wait-1', revision: 1, approved: true, text: '周五',
  })
  server.respond = (data) => {
    delete task.wake
    task.phase = 'thinking'
    task.lastWake = { at: task.created + 600, delayMs: 500, kind: 'evidence' }
    task.history.push({ at: task.lastWake.at, type: 'wake', text: '已收到本次补充证据。' })
    Object.assign(stats, { quiet: 0, queued: 0, lastDelayMs: 500 })
    return ack(data)
  }
  await ui.click('恢复唤醒')
  await until(() => panel().includes('最近唤醒耗时 500 毫秒'))
  assert.equal(writes[3].mode, 'resume')
  assert.equal(writes[3].revision, 2)
  assert.equal(ui.d.querySelector('.hr-wake'), null)
  assert.match(ui.d.querySelector('.hr-events').textContent, /已接收补充证据/)
  assert.doesNotMatch(panel(), /周五/)
})

test('M84 换订阅与切单清空草稿和取消确认，回信只显示控制，停单绑定实际分项', async (t) => {
  const ui = await desk(t)
  const { task, board, writes, panel, input, consent } = ui
  await ui.write('本项专用')
  consent().click()
  await ui.click('取消唤醒并停单')
  assert.match(panel(), /确认取消并停单/)
  delete task.wake.revision
  await ui.click('刷新进度')
  await until(() => panel().includes('无法核对唤醒状态'))
  assert.equal(input(), null)
  task.wake.revision = 0
  task.wake.version = 'wait-2'
  task.wake.reason = '请补充闭馆日'
  await ui.click('刷新进度')
  await until(() => panel().includes('请补充闭馆日'))
  assert.equal(input().value, '')
  assert.equal(consent().checked, false)
  assert.ok(!panel().includes('确认取消并停单'))
  await ui.write('旧草稿')
  board.tasks.unshift({ ...task, id: 'two', root: 'two', phase: 'waiting', wake: undefined })
  const sub = {
    ...task, owner: task.team[1], root: 'two', parent: 'two', id: 'sub', phase: 'queued',
    wake: {
      ...task.wake, kind: 'reply', receivedAt: task.created, reason: '同事已回信',
      version: 'reply-1', revision: 1, quiet: true,
    },
  }
  board.tasks.push(sub)
  await ui.click('刷新进度')
  const list = ui.d.querySelector('[aria-label="选择后台工作单"]')
  await until(() => list.options.length === 2)
  list.value = 'two'
  list.dispatchEvent(new ui.w.Event('change', { bubbles: true }))
  await until(() => panel().includes('同事已回信'))
  assert.equal(input(), null)
  assert.equal(writes.length, 0)
  await ui.click('取消唤醒并停单')
  await ui.click('保留工作单')
  assert.equal(writes.length, 0)
  await ui.click('取消唤醒并停单')
  ui.server.respond = (data) => {
    delete sub.wake
    sub.phase = board.tasks[0].phase = 'stopped'
    return ack(data)
  }
  await ui.click('确认取消并停单')
  await until(() => !ui.d.querySelector('.hr-wake'))
  assert.equal(writes.length, 1)
  const { client, company, ...sent } = writes[0]
  assert.deepEqual(sent, {
    op: 'wake', mode: 'cancel', id: 'sub', version: 'reply-1', revision: 1, approved: true,
  })
})
