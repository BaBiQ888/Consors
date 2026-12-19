import {
  runtimeVersion, validTurn, validAction, permits, matchesReceipt,
  type Turn, type CallIdentity, type Observation, type RuntimeAction,
} from '../../../../shared/contracts/agent-runtime.ts'

export interface SessionPort<Session> {
  run<T>(turn: Turn, work: (session: Session) => T | PromiseLike<T>, guard: () => void): Promise<T>
  withLane<T>(turn: Turn, work: () => T | PromiseLike<T>): Promise<T>
}

interface RecoveryState {
  sent: boolean
  settled: boolean
  approved: boolean
}

function deny(): never {
  throw Object.assign(Error('工作版本、授权或预算已变更，请核对后再继续。'), {
    code: 'RUNTIME_DENIED',
  })
}

// The durable ledger owns recovery. Never replay a sent, unsettled action.
export function recover({ sent, settled, approved }: RecoveryState) {
  if (![sent, settled, approved].every((v) => typeof v === 'boolean')) deny()
  if (settled) return 'keep'
  if (sent) return 'reconcile'
  return approved ? 'resume' : 'block'
}

function sync<T>(fn: () => T): T {
  if (fn?.constructor?.name === 'AsyncFunction') deny()
  const result = fn()
  if (result != null && (typeof result === 'object' || typeof result === 'function') &&
      'then' in result && typeof result.then === 'function') deny()
  return result
}

export class RuntimeKernel<Session> {
  readonly #sessions?: SessionPort<Session>
  constructor(sessions?: SessionPort<Session>) {
    this.#sessions = sessions
  }

  readonly recover = recover

  // Capture only the binding. The durable pending row owns the payload and budget.
  readonly begin = <T>(input: RuntimeAction, observe: () => Observation, register: () => T) => {
    const action = { version: runtimeVersion, ...input }
    if (!validAction(action)) deny()
    const observation = { version: runtimeVersion, ...sync(observe) }
    if (!permits(action, observation)) deny()
    const value = sync(register)
    let consumed = false
    return {
      value,
      accept(current: CallIdentity) {
        if (consumed || !matchesReceipt(action, { version: runtimeVersion, ...current })) return false
        consumed = true
        return true
      },
    }
  }

  readonly turn = <T>(input: Turn, work: (session?: Session) => T | Promise<T>, guard?: () => unknown) => {
    const turn = { version: runtimeVersion, ...input }
    if (!validTurn(turn)) deny()
    let checked = false
    function check() {
      turn.signal?.throwIfAborted()
      if (!checked && guard && sync(guard) === false) deny()
      checked = true
    }
    function execute(session?: Session) {
      check()
      return work(session)
    }
    if (!this.#sessions) return execute()
    // Autonomous orders advance their own session inside the work-order transaction.
    return turn.source === 'duty'
      ? this.#sessions.run(turn, execute, check)
      : this.#sessions.withLane(turn, execute)
  }
}

export function createKernel<Session>(sessions?: SessionPort<Session>) {
  return new RuntimeKernel(sessions)
}
