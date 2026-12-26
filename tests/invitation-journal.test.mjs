import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { key, people } from './work-order-fixture.mjs'
import { openEmployeeRepository } from '../backend/dist/modules/employees/application/recovery.js'
import { sendMessage, deliverReply } from '../backend/dist/modules/employees/application/messages.js'
import { childId } from '../backend/dist/modules/employees/application/message-links.js'
import {
  invitationState,
  unfinishedInvitations,
  validInvitations,
} from '../backend/dist/modules/employees/application/invitation-journal.js'

const location = { part: '地点', to: 'he', text: '确认活动地点。' }
const time = { part: '时间', to: 'yan', text: '确认活动时间。' }
const material = '合成材料'.repeat(120)
const read = {
  type: 'tool',
  name: 'read_source',
  call: 'read-root',
  text: '〔第 1 行〕' + material,
  at: 1,
}

function invite(state, task, requests, base = 0) {
  const args = { base, requests, reason: '核对开放日安排' }
  sendMessage(
    state,
    task,
    { id: 'send-' + task.owner + base, name: 'invite_work', args },
    task.updated + 1,
  )
}

function office(requests = [location]) {
  const employees = structuredClone(people.slice(0, 4))
  const root = {
    id: 'notice',
    root: 'notice',
    owner: 'lin',
    team: employees.map((p) => p.id),
    engine: 'model',
    goal: '核对开放日安排',
    source: material,
    history: [{ ...read }],
    created: 1,
    updated: 1,
    phase: 'queued',
    usage: { input: 0, output: 0, unknown: 0 },
    attempts: 1,
    result: '',
    limit: 24,
  }
  const state = { company: 'venue', employees, sessions: [], tasks: [root] }
  invite(state, root, requests)
  return state
}

function answer(state, task, decision) {
  const args = { version: task.history[0].version, decision, text: '确认回应' }
  sendMessage(
    state,
    task,
    { id: 'answer-' + task.owner, name: 'respond_invite', args },
    task.updated + 1,
  )
  task.attempts++
  if (decision !== 'accept') finish(state, task, args.text, 'help')
}

function finish(state, task, result, phase = 'done') {
  task.phase = phase
  task.result = result
  task.updated++
  task.history.push({ type: phase === 'done' ? 'finish' : 'help', text: result, at: task.updated })
  assert.equal(deliverReply(state, task, task.updated), true)
}

function revised() {
  const state = office([location, time])
  const [root, first, second] = state.tasks
  answer(state, second, 'counter')
  assert.equal(root.phase, 'waiting')
  answer(state, first, 'accept')
  first.history.push({ ...read, call: 'read-child', at: first.updated })
  finish(state, first, '二楼')
  invite(state, root, [{ ...time, to: 'lei' }], 1)
  return state
}

function temporary(t, state) {
  const dir = mkdtempSync(join(tmpdir(), 'consors-invitation-'))
  const path = join(dir, 'employee.sqlite')
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const store = openEmployeeRepository(path)
  try {
    store.write(key, state)
  } finally {
    store.close()
  }
  return path
}

function snapshot(path, body) {
  const db = new DatabaseSync(path)
  try {
    if (body === undefined)
      return JSON.parse(db.prepare('SELECT body FROM m72_state WHERE scope=?').get(key).body)
    db.prepare('UPDATE m72_state SET body=? WHERE scope=?').run(JSON.stringify(body), key)
  } finally {
    db.close()
  }
}

test('M82 邀请恢复保留已答分项、改派历史和唯一原文，拒绝不匹配的读取引用', (t) => {
  const path = temporary(t, revised())
  const raw = snapshot(path)
  const [root, first] = raw.tasks
  assert.ok(
    raw.tasks.slice(1).every((child) => child.sourceFromRoot === root.id && !('source' in child)),
  )
  const copy = first.history.find((e) => e.name === 'read_source')
  assert.equal(copy.readFromRoot, read.call)
  assert.ok(!('text' in copy))
  copy.readFromRoot = 'other'
  snapshot(path, raw)
  assert.throws(() => openEmployeeRepository(path), /员工运行记录无效/)
  copy.readFromRoot = read.call
  snapshot(path, raw)
  const store = openEmployeeRepository(path)
  try {
    const state = store.read(key)
    const [sender, retained, old, current] = state.tasks
    assert.equal(retained.source, root.source)
    assert.equal(retained.history.find((e) => e.name === 'read_source').text, read.text)
    const view = invitationState(sender)
    assert.equal(view.version, 2)
    assert.equal(view.complete, false)
    assert.equal(view.parts.get(location.part).reply.text, '二楼')
    assert.equal(view.parts.get(time.part).sent.peer, 'lei')
    assert.match(unfinishedInvitations(sender), /时间/)
    const rows = store.workStatus(key, { limit: 10 }).items
    assert.equal(rows.find((r) => r.id === old.id).status, 'superseded')
    assert.equal(rows.find((r) => r.id === retained.id).status, 'done')
    assert.equal(deliverReply(state, old, 100), false)
    answer(state, current, 'accept')
    finish(state, current, '周五')
    assert.equal(unfinishedInvitations(sender), undefined)
    assert.equal(sender.phase, 'queued')
    store.write(key, state)
    assert.equal(invitationState(store.read(key).tasks[0]).parts.size, 2)
  } finally {
    store.close()
  }
})

test('M82 快照双向核验邀请请求、回应、版本、权限、时间与结果', (t) => {
  const state = revised()
  const path = temporary(t, state)
  const store = openEmployeeRepository(path)
  try {
    for (const edit of [
      ([root]) => {
        root.history.findLast((e) => e.type === 'invitation').version = 1
      },
      ([root]) => {
        root.history.findLast((e) => e.type === 'sent').part = location.part
      },
      ([root]) => {
        root.history.find((e) => e.type === 'reply').decision = 'accept'
      },
      ([root]) => {
        root.history.push(root.history.find((e) => e.type === 'reply'))
      },
      ([root]) => {
        root.phase = 'done'
      },
      ([, first]) => {
        first.result = '被替换的地点'
      },
      ([, first]) => {
        first.goal = '改变任务'
      },
      ([, first]) => {
        first.history[1].part = time.part
      },
      ([, first]) => {
        first.history[1].at = first.history[0].expires
      },
      ([, first]) => {
        first.history.splice(1, 0, first.history[2])
      },
      ([, first]) => {
        first.history.splice(1, 0, { type: 'stopped', text: '停止', at: first.created })
      },
      ([, first]) => {
        first.history.splice(1, 1)
      },
      ([, , second]) => {
        second.history[1].call = '伪造'
      },
      ([, , second]) => {
        second.history[1].text = '改写建议'
      },
      ([, , , current]) => {
        current.history[0].expires++
      },
      ([, , , current]) => {
        current.team.pop()
      },
      ([, , , current]) => {
        current.root = 'other'
      },
      ([, , , current]) => {
        current.source = '其他公司的材料'
      },
      (tasks) => {
        tasks.pop()
      },
    ]) {
      const broken = structuredClone(state)
      edit(broken.tasks)
      assert.throws(() => store.write(key, broken), /员工运行记录无效/)
    }
    assert.deepEqual(store.read(key).tasks, state.tasks)
  } finally {
    store.close()
  }
})

test('M82 已接受的子项可再邀请，改写完整收发双方也不能循环委派', () => {
  const state = office()
  const [root, second] = state.tasks
  answer(state, second, 'accept')
  invite(state, second, [time])
  const third = state.tasks.at(-1)
  assert.equal(validInvitations(state), true)
  const sent = second.history.at(-1)
  sent.peer = third.owner = root.owner
  third.id = childId(state, second, sent.call, third.owner)
  assert.equal(invitationState(second).complete, false)
  assert.equal(validInvitations(state), false)
})

test('M82 接受前模型回执丢失保留人工核对，重启不追加费用和回复', (t) => {
  const state = office()
  Object.assign(state.tasks[1], {
    attempts: 1,
    phase: 'thinking',
    pending: { id: 'call-before-accept', name: 'model', args: {} },
  })
  const path = temporary(t, state)
  for (let n = 0; n < 2; n++) {
    const store = openEmployeeRepository(path)
    try {
      const restored = store.read(key)
      const [root, child] = restored.tasks
      assert.equal(child.phase, 'uncertain')
      assert.equal(child.usage.unknown, 1)
      assert.deepEqual(child.receipts, ['call-before-accept'])
      assert.equal(root.phase, 'waiting')
      assert.equal(invitationState(root).complete, false)
      root.phase = child.phase = 'stopped'
      delete child.pending
      child.history.push({ type: 'resolved', text: '人工核对', at: child.updated })
      assert.equal(validInvitations(restored), true)
    } finally {
      store.close()
    }
  }
})

test('M82 权限失效导致回复未转交，员工状态也不显示具体意愿', (t) => {
  const state = office()
  const [sender, child] = state.tasks
  answer(state, child, 'decline')
  const reply = sender.history.at(-1)
  reply.outcome = 'withheld'
  delete reply.decision
  reply.text = '成员权限已变化，未转交回复内容。'
  const db = openEmployeeRepository(':memory:')
  t.after(() => db.close())
  db.write(key, state)
  const item = db.workStatus(key, { owner: child.owner, limit: 1 }).items[0]
  assert.equal(item.delivery, undefined)
  assert.doesNotMatch(JSON.stringify(item), /decline|确认回应/)
})
