import {
  runtimeVersion,
  validTurn,
  validAction,
  permits,
  matchesReceipt,
} from '../../../shared/contracts/agent-runtime.mjs'

function deny() {
  throw Object.assign(Error('工作版本、授权或预算已变更，请核对后再继续。'), {
    code: 'RUNTIME_DENIED',
  })
}

// Adapters expose facts from their own durable rows. Never replay a sent
// action because a process restarted or a browser switched transports.
export function recover({ sent, settled, approved }) {
  if (![sent, settled, approved].every((v) => typeof v === 'boolean')) deny()
  if (settled) return 'keep'
  if (sent) return 'reconcile'
  return approved ? 'resume' : 'block'
}

function sync(fn) {
  if (fn?.constructor?.name === 'AsyncFunction') deny()
  const result = fn()
  if (typeof result?.then === 'function') deny()
  return result
}

// No cross-turn cache. The existing ledger or pending work row is the only
// restart authority. Observation and registration share one synchronous turn
// in the office service (also when it runs inside a PostgreSQL worker).
function begin(input, observe, register) {
  const action = { version: runtimeVersion, ...input }
  if (!validAction(action)) deny()
  const observation = { version: runtimeVersion, ...sync(observe) }
  if (!permits(action, observation)) deny()
  const value = sync(register)
  let consumed = false
  return {
    value,
    accept(current) {
      if (consumed || !matchesReceipt(action, { version: runtimeVersion, ...current })) return false
      consumed = true
      return true
    },
  }
}

export function createKernel(sessions) {
  function turn(input, work, guard) {
    const turn = { version: runtimeVersion, ...input }
    if (!validTurn(turn)) deny()
    let checked = false
    function check() {
      turn.signal?.throwIfAborted()
      if (!checked && guard && sync(guard) === false) deny()
      checked = true
    }
    function execute(session) {
      check()
      return work(session)
    }
    if (!sessions) return execute()
    // A duty ticket advances the employee session on admission. Autonomous
    // orders advance it inside their own atomic state update instead.
    return turn.source === 'duty'
      ? sessions.run(turn, execute, check)
      : sessions.withLane(turn, execute)
  }
  return { turn, begin, recover }
}
