import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { gatewayPage } from '../backend/dist/http/gateway.js'
import { readEntry } from '../backend/dist/modules/employees/application/entry.js'
import { inspectTeam } from '../backend/dist/modules/employees/application/team-discovery.js'
import { describeWork, displayStatus } from '../backend/dist/modules/employees/domain/work-status.js'
import { openDuty } from '../backend/dist/modules/workforce/application/duty.js'
import { html, run, wait } from './browser-fixture.mjs'
import { call, fixture, people, settings } from './work-order-fixture.mjs'

const origin = { kind: 'chat', id: 'project' }
const bound = { ...origin, version: 'a'.repeat(64) }
const goal = '确认开放时间'
const order = {
  op: 'submit',
  approved: true,
  id: 'root',
  owner: 'lin',
  engine: 'model',
  origin: bound,
  goal,
  source: '仅该员工可见的资料',
  limit: 6,
  employees: people.slice(0, 1),
  grants: [],
  routes: [{
    owner: 'lin',
    model: settings.model,
    alias: settings.model,
    destination: new URL(settings.endpoint).origin,
  }],
}

test('M84 静默收件更新 SQLite 工作索引和来源版本，轮询不消费事件，恢复后显示最近耗时', async (t) => {
  let sent = 0
  const f = fixture(t, () => sent++
    ? call('finish', { text: '已核实开放日。' })
    : call('wait_for_event', { reason: '内部待核实项', timeoutSeconds: 60 }))
  f.ledger({ action: 'limit', target: '', calls: 4, usd: null })
  await f.request(order)
  const { tasks: [{ id, wake }] } = await f.read(([task]) => task?.phase === 'listening')
  const entry = { op: 'entry', origin }
  const list = { op: 'workStatus', owner: 'lin' }
  const first = await f.request(list)
  assert.equal(first.items[0].state, 'waiting')
  assert.match(first.items[0].step, /等待新证据/)
  const page = await f.request(entry)
  const expected = {
    owner: 'lin', kind: 'evidence', received: false, expires: wake.expires, quiet: false, pending: 1,
  }
  assert.deepEqual(page.items[0].wake, expected)
  assert.equal(page.items[0].open, true)
  assert.equal(page.items[0].result, '')
  const op = { op: 'wake', id, approved: true, version: wake.version }
  const quiet = await f.request({ ...op, mode: 'quiet', revision: wake.revision })
  const paused = await f.request({ ...list, ifRevision: first.revision })
  assert.match(paused.items[0].step, /静默/)
  const eventId = randomUUID()
  const added = await f.request({
    ...op, mode: 'evidence', revision: quiet.revision, eventId, text: '内部证据，周五开放。',
  })
  const pending = await f.request({ ...entry, ifRevision: page.revision })
  assert.deepEqual(pending.items[0].wake, { ...expected, quiet: true, received: true })
  assert.match(pending.items[0].next, /恢复唤醒/)
  const current = await f.request({ ...list, ifRevision: paused.revision })
  assert.equal(current.items[0].state, 'waiting')
  assert.match(current.items[0].reason, /已收到新证据/)
  assert.ok((await f.request({ ...entry, ifRevision: pending.revision })).unchanged)
  assert.ok((await f.request({ ...list, ifRevision: current.revision })).unchanged)
  assert.equal(sent, 1)
  await f.request({ ...op, mode: 'resume', revision: added.revision })
  const { tasks: [done] } = await f.read(([task]) => task.phase === 'done')
  const final = await f.request({ ...entry, ifRevision: pending.revision })
  assert.equal(final.items[0].wake, undefined)
  assert.deepEqual(final.items[0].lastWake, { owner: 'lin', ...done.lastWake })
  assert.equal((await f.request(list)).items[0].state, 'done')
  const surfaces = JSON.stringify([first, page, paused, pending, current, final])
  assert.doesNotMatch(surfaces, /内部|仅该员工|eventId|receivedAt|binding|history/)
  assert.ok(!surfaces.includes(wake.version) && !surfaces.includes(eventId))
})

const task = (owner, phase, props = {}) => ({
  id: owner, owner, phase, root: 'lin', engine: 'model', team: ['lin', 'he', 'yan', 'lei'],
  limit: 8, attempts: 1, updated: 10, created: 2, goal, result: '', history: [],
  usage: { input: 1, output: 1, unknown: 0 },
  ...(owner === 'lin' ? { origin: bound } : { parent: 'lin' }),
  ...props,
})
const ticket = { kind: 'evidence', quiet: false, expires: 30010, reason: '内部要求' }

test('M84 只显示可见分支最近到期和最近唤醒各一项，审批和核账仍优先', () => {
  const tasks = [
    task('lin', 'waiting', {
      history: [{ type: 'reply', peer: 'lei', call: 'old', outcome: 'withheld' }],
    }),
    task('he', 'queued', {
      wake: { ...ticket, receivedAt: 10, text: '内部资料' },
      lastWake: { kind: 'approval', at: 9, delayMs: 2, version: '内部调用' },
    }),
    task('yan', 'listening', { wake: { ...ticket, expires: 30000 } }),
    task('lei', 'done', {
      history: [{ type: 'received', call: 'old' }, { type: 'wake', text: '内部历史' }],
      lastWake: { kind: 'reply', at: 10, delayMs: 1 },
    }),
  ]
  const store = { read: () => ({ tasks }), revision: () => 'snapshot' }
  const show = () => readEntry(store, 'space', { op: 'entry', company: 'company', origin }).items[0]
  const page = show()
  assert.deepEqual(page.wake, {
    owner: 'yan', kind: 'evidence', pending: 2, expires: 30000, quiet: false, received: false,
  })
  assert.deepEqual(page.lastWake, { owner: 'he', kind: 'approval', at: 9, delayMs: 2 })
  assert.match(page.next, /补充证据/)
  assert.doesNotMatch(JSON.stringify(page), /内部|lei|history/)
  tasks.push(task('wu', 'approval'))
  assert.match(show().next, /批准或拒绝/)
  tasks.push(task('sun', 'uncertain'))
  assert.match(show().next, /核对服务回执/)
})

test('M84 同事发现仅看等待计数，已回信和工具回执在静默期间不显示为执行中', () => {
  const root = task('lin', 'waiting')
  const observer = task('he', 'thinking')
  const colleague = task('yan', 'listening', { wake: ticket })
  const state = { tasks: [root, observer, colleague], employees: people.slice(0, 4) }
  const read = () => {
    const result = inspectTeam(state, observer, { name: 'inspect_team', id: 'read', args: {} })
    assert.doesNotMatch(result, /内部|expires|receivedAt|wake/)
    return JSON.parse(result).find((person) => person.id === 'yan').work
  }
  assert.equal(read().waiting, 1)
  colleague.phase = 'queued'
  for (const [kind, label] of [['reply', '同事回信'], ['approval', '工具回执']]) {
    for (const quiet of [true, false]) {
      colleague.wake = { ...ticket, kind, quiet, receivedAt: 10 }
      const status = displayStatus(colleague)
      const info = describeWork('harness', { ...colleague, kind: 'harness', status })
      assert.equal(info.state, quiet ? 'waiting' : 'queued')
      assert.ok(info.reason.includes(label))
      assert.equal(read()[quiet ? 'waiting' : 'active'], 1)
    }
  }
})

test('M84 原入口显示静默、期限和最近唤醒，拒绝夹带正文的摘要', async (t) => {
  const duty = openDuty({ settings, path: ':memory:', transport: assert.fail })
  t.after(() => duty.close())
  const wake = {
    owner: 'he', kind: 'evidence', quiet: true, received: true, expires: 1800000060000, pending: 2,
  }
  const ui = await run(t, undefined, {
    client: 'c'.repeat(48),
    html: gatewayPage(html, settings, true, false, false, true),
    async fetch(path, { body }) {
      const cmd = JSON.parse(body)
      if (path === '/api/duty') return Response.json(duty.request(cmd))
      if (cmd.op !== 'entry') return Response.json({ tasks: [], sessions: [], employees: [] })
      const item = {
        ...task('lin', 'waiting'), origin: { ...cmd.origin, version: bound.version },
        used: 3, open: true, next: '到员工后台核对期限', wake,
        lastWake: { owner: 'yan', kind: 'reply', at: 1800000000000, delayMs: 43 },
      }
      return Response.json({ version: 1, revision: 'b'.repeat(64), items: [item], more: false })
    },
  })
  await ui.click('私聊交付')
  const panel = ui.d.querySelector('details[data-entry-kind="private"]')
  panel.querySelector('summary').click()
  for (let i = 0; i < 80 && !panel.querySelector('[aria-label="待唤醒工作"]'); i++) await wait()
  assert.match(panel.textContent, /共 2 项待唤醒.*已收到新证据.*已静默.*到期时间/)
  assert.match(panel.textContent, /最近唤醒.*同事回信.*43 毫秒/)
  wake.text = '内部证据'
  panel.querySelector('.entry-tools button').click()
  for (let i = 0; i < 80 && !panel.textContent.includes('无法读取最新进度'); i++) await wait()
  assert.match(panel.textContent, /无法读取最新进度/)
  assert.doesNotMatch(panel.textContent, /内部证据/)
})
