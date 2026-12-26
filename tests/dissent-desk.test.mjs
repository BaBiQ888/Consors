import { test } from 'node:test'
import assert from 'node:assert/strict'
import { html, run, wait } from './browser-fixture.mjs'
import { load } from './load.mjs'
import { config, gatewayPage } from '../backend/dist/http/gateway.js'
import { openDuty } from '../backend/dist/modules/workforce/application/duty.js'

const { workTimeline } = await load('frontend/modules/employees/hooks/harnessClient.ts')
const { invitationThreads } = await load('frontend/modules/employees/hooks/invitations.ts')
const team = ['lead', 'mei', 'xin']
const job = (history) => ({
  id: 'main', root: 'main', owner: 'lead', phase: 'queued', team, history,
  engine: 'model', attempts: 2, limit: 24, created: 1, updated: 20,
  goal: '核对展期', result: '', usage: { input: 50, output: 10, unknown: 0 },
})
const base = { name: 'invite_work', version: 1, call: 'first', at: 1 }
const invite = { ...base, type: 'invitation', text: '核对日期' }
const sent = { ...base, type: 'sent', peer: 'mei', part: '展期', text: '复核展期' }
const reply = { ...sent, type: 'reply', decision: 'object', outcome: 'help', text: '异议：日期矛盾\n依据：第 2 行' }
const resolution = { ...sent, type: 'resolution', name: 'resolve_objection', decision: 'adopt', text: '依据新版通知' }
const thread = (events) => {
  const tasks = [job(events)]
  return invitationThreads(tasks, workTimeline(tasks))[0]
}

test('M89 当前取舍按发起人、分项、批次和提出人绑定，错误版本、重复与未转交不可采纳', () => {
  const events = [invite, sent, reply]
  for (const patch of [{ call: 'another' }, { version: 2 }, { peer: 'xin' }, { part: '地址' }]) {
    events.push({ ...resolution, ...patch })
    assert.equal(thread(events).current.get('展期').resolution, undefined)
  }
  events.push(resolution, { ...resolution, decision: 'overrule' })
  assert.equal(thread(events).current.get('展期').resolution.decision, 'adopt')
  const item = thread([invite, sent, { ...reply, outcome: 'withheld' }, resolution]).current.get('展期')
  assert.equal(item.reply.text, '')
  assert.equal(item.resolution, undefined)
})

test('M89 决定改派不等于已改派，改派后仅历史保留旧依据与取舍', () => {
  const events = [invite, sent, reply, { ...resolution, decision: 'reassign' }]
  const current = thread(events).current.get('展期')
  assert.equal(current.peer, 'mei')
  assert.equal(current.reply.outcome, 'help')
  const second = { call: 'second', version: 2, at: 2 }
  events.push({ ...invite, ...second }, { ...sent, ...second, peer: 'xin' })
  const view = thread(events)
  assert.equal(view.current.get('展期').peer, 'xin')
  assert.equal(view.current.get('展期').resolution, undefined)
  assert.deepEqual(view.rounds[0].changes[0].resolution, { decision: 'reassign', text: resolution.text })
})

test('M89 后台与协作页区分发起人承担与同事完成，保留可键盘访问的异议和取舍依据', async (t) => {
  const settings = config({}, true)
  const duty = openDuty({ settings, path: ':memory:', transport: assert.fail })
  t.after(() => duty.close())
  const ui = await run(t, undefined, {
    client: 'c'.repeat(48),
    html: gatewayPage(html, settings, true),
    async fetch(url, options) {
      const data = JSON.parse(options.body)
      if (url === '/api/duty') return Response.json(duty.request(data))
      assert.equal(url, '/api/harness')
      assert.equal(data.op, 'read')
      return Response.json({
        tasks: [job([invite, sent, reply, resolution])],
        sessions: [],
        employees: team.map((id) => ({ id, name: id, role: '编辑' })),
      })
    },
  })
  await ui.click('经营工作台', 'nav button')
  await ui.click('员工后台', '.ws-menu button')
  for (let i = 0; i < 100 && !ui.d.querySelector('.hr-invites'); i++) await wait()
  const verify = () => {
    const panel = ui.d.querySelector('.hr-invites')
    assert.match(panel.textContent, /同事完成 0 项 · 发起人承担 1 项/)
    assert.match(panel.textContent, /采纳异议/)
    assert.doesNotMatch(panel.textContent, /已完成分项|异议待处理/)
    const [question, reason] = panel.querySelectorAll('pre')
    assert.equal(question.textContent, reply.text)
    assert.equal(reason.textContent, resolution.text)
    reason.focus()
    assert.equal(ui.d.activeElement, reason)
    assert.match(ui.d.querySelector('.hr-events').textContent, /记录取舍/)
  }
  verify()
  await ui.click('查看同事协作', '.hr-panel button')
  verify()
})
