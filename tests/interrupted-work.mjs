import assert from 'node:assert/strict'
import { recordTurnUsage } from '../backend/dist/modules/employees/application/recovery.js'
import { sendMessage } from '../backend/dist/modules/employees/application/messages.js'
import { spaceOf } from '../backend/dist/modules/employees/application/sessions.js'
import { bindWake, claimWake, wakeCommand } from '../backend/dist/modules/employees/application/wake-queue.js'
import { startWait } from '../backend/dist/modules/employees/application/wake-tools.js'

const key = JSON.stringify(['fixture', 'interrupt'])
const space = spaceOf(key)
const team = ['editor', 'reviewer']
const origin = { kind: 'schedule', id: 'weekly', version: 'a'.repeat(64) }
const evidence = {
  client: 'fixture', company: 'interrupt', op: 'wake', id: 'notice', mode: 'evidence',
  approved: true, version: 'wait1', revision: 0, eventId: 'note1', text: '周五开馆',
}

// Persist calls at the send/receipt boundary without contacting an external tool.
function seedWork(store) {
  const now = Date.now()
  const primary = store.sessionStore.advance(space, team[0], 'reply', 'entry')
  const colleague = store.sessionStore.advance(space, team[1], 'reply', 'review')
  const state = store.read(key)
  state.employees = team.map((id) => ({
    id, name: id, role: '编辑', profile: { model: '', tools: ['draft_markdown'] },
  }))
  function start(id) {
    const task = {
      id, root: id, team, owner: team[0], session: primary.id, source: '合成开馆通知'.repeat(120),
      phase: 'thinking', engine: 'model', attempts: 1, limit: 6, created: now, updated: now,
      usage: { input: 0, output: 0, unknown: 0 }, history: [],
    }
    state.tasks.push(task)
    return task
  }
  const scheduled = start('daily')
  scheduled.origin = origin
  scheduled.pending = { id: 'scheduled1', name: 'model', args: {} }

  const tools = start('tools')
  tools.phase = 'running'
  tools.pending = { id: 'delivery1', name: 'deliver', args: {}, external: true }
  tools.history.push({ type: 'approval', call: 'delivery1', at: now, text: '已确认本次操作' })
  recordTurnUsage(tools, 'model1', { input: 12, output: 3 })

  const parent = start('invite')
  sendMessage(state, parent, {
    id: 'invite1', name: 'invite_work', args: { base: 0, reason: '确认开馆日',
      requests: [{ to: team[1], part: '日期', text: '哪天开馆？' }] },
  }, now)
  const child = state.tasks.find((t) => t.parent === parent.id)
  Object.assign(child, {
    session: colleague.id, phase: 'thinking', attempts: 1,
    pending: { id: 'review1', name: 'model', args: {} },
  })

  const notice = start('notice')
  const args = { reason: '请补充开馆日', timeoutSeconds: 60 }
  const wait = { name: 'wait_for_event', id: evidence.version, args }
  notice.pending = wait
  const text = startWait(state, notice, wait, { now })
  delete notice.pending
  notice.history.push({ type: 'tool', name: wait.name, call: wait.id, args, at: now, text })
  bindWake(state, notice)
  assert.equal(wakeCommand(state, evidence, now + 1).duplicate, false)
  claimWake(notice, now + 2)
  notice.attempts++
  notice.phase = 'thinking'
  notice.pending = { id: 'woken1', name: 'model', args: {} }
  store.write(key, state)
}

export function verifyInterruptedWork(store, seed) {
  if (seed) return seedWork(store)
  const state = store.read(key)
  const task = (id) => state.tasks.find((t) => t.id === id)
  const invited = state.tasks.filter((t) => t.parent === 'invite')
  assert.equal(invited.length, 1)
  assert.equal(invited[0].source, task('invite').source)
  assert.equal(task('invite').phase, 'waiting')
  assert.equal(store.hasEntry(key, origin, 'daily'), true)
  const status = store.workStatus(key, { limit: 8 }).items
  assert.equal(status.length, 5)
  for (const [item, call] of [
    [task('daily'), 'scheduled1'], [invited[0], 'review1'], [task('notice'), 'woken1'],
    [task('tools'), 'delivery1'],
  ]) {
    assert.equal(item.phase, 'uncertain')
    assert.equal(status.find((s) => s.id === item.id).status, 'uncertain')
    assert.equal(item.session, store.sessionStore.get(space, item.owner).id)
    assert.equal(item.pending.id, call)
    assert.deepEqual(item.history.filter((e) => e.type === 'recovery').map((e) => e.call), [call])
    if (item.id === 'tools') {
      assert.deepEqual(item.usage, { input: 12, output: 3, unknown: 0 })
      assert.deepEqual(item.receipts, ['model1'])
    } else {
      assert.deepEqual(item.receipts, [call])
      assert.deepEqual(item.usage, { input: 0, output: 0, unknown: 1 })
      assert.equal(recordTurnUsage(item, call, { input: 99, output: 99 }), false)
    }
  }
  const before = structuredClone(state)
  assert.equal(wakeCommand(state, evidence).duplicate, true)
  assert.throws(() => wakeCommand(state, { ...evidence, text: '冲突正文' }))
  assert.deepEqual(state, before)
  assert.equal(task('notice').history.filter((e) => e.type === 'wake').length, 1)
}
