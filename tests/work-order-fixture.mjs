import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'
import { config } from '../backend/dist/http/gateway.js'
import { openDuty } from '../backend/dist/modules/workforce/application/duty.js'
import { openHarness } from '../backend/dist/modules/employees/runtime.js'
import { openEmployeeRepository } from '../backend/dist/modules/employees/application/recovery.js'
import { createSessions, spaceOf } from '../backend/dist/modules/employees/application/sessions.js'

const scope = { client: 'a'.repeat(48), company: 'venue' }
const key = JSON.stringify([scope.client, scope.company])
const settings = config({ CONSORS_MODEL: 'review-fixture' })
const people = ['lin', 'he', 'yan', 'lei', 'wu', 'sun'].map((id, i) => ({
  id,
  name: ['林夏', '阿禾', '阿言', '小雷', '小吴', '小孙'][i],
  role: i ? '校对' : '主编',
  profile: { model: '', system: '', tools: ['draft_markdown', 'build_brief'] },
}))
function fixture(
  t,
  transport = () => assert.fail('无模型演练不得联系外部服务'),
  { modelAdapter, env = {}, settings: gateway = settings } = {},
) {
  const dir = mkdtempSync(join(tmpdir(), 'consors-reviews-'))
  const path = join(dir, 'reviews.sqlite')
  const duty = openDuty({ settings: gateway, path: ':memory:', transport })
  let store, sessions, service
  function open() {
    store = openEmployeeRepository(path)
    sessions = createSessions(store.sessionStore)
    service = openHarness({ settings: gateway, modelAdapter, duty, transport, store, sessions, env })
  }
  function close() {
    service?.close()
    sessions?.close()
    store?.close()
  }
  open()
  t.after(() => {
    close()
    duty.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const request = (data = {}) => service.request({ ...scope, op: 'read', ...data })
  const read = async (condition) => {
    let board
    for (let i = 0; i < 300; i++) {
      board = await request()
      if (condition(board.tasks)) return board
      await pause(5)
    }
    assert.fail(
      '工作单未到预期状态 ' +
        JSON.stringify(board.tasks.map((t) => [t.owner, t.phase, t.result.slice(0, 80)])),
    )
  }
  const gate = (owner = 'yan') => {
    const release = Promise.withResolvers()
    const wait = sessions.withLane({ space: spaceOf(key), owner }, () => release.promise)
    return () => {
      release.resolve()
      return wait
    }
  }
  return {
    path,
    open,
    close,
    request,
    read,
    gate,
    ledger: (opts = {}) => duty.request({ ...scope, action: 'sync', ...opts }),
  }
}
const replies = (task) => task.history.filter((e) => e.type === 'reply')
function call(name, args = {}) {
  // Model a deliberate draft submission. Protocol compatibility and missing
  // outcome fields are exercised with raw provider replies in delivery-outcome.
  if (name === 'finish' && !Object.hasOwn(args, 'outcome')) args = { outcome: 'draft', ...args }
  return Response.json({
    choices: [
      {
        finish_reason: 'tool_calls',
        message: {
          role: 'assistant',
          tool_calls: [{ type: 'function', function: { name, arguments: JSON.stringify(args) } }],
        },
      },
    ],
    usage: { prompt_tokens: 7, completion_tokens: 4 },
  })
}

export { key, settings, people, fixture, replies, call }
