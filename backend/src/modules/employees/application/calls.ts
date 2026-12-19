import type { CallIdentity } from '../../../../../shared/contracts/agent-runtime.ts'
import type { WorkTask, WorkState, ToolCall } from '../domain/types.ts'
import type { EmployeeKernel, WorkStore } from './ports.ts'

import { authorized, find, granted, hash, rootOf, sessionOf, withinBudget } from '../domain/turns.ts'
import { spaceOf } from './sessions.ts'

interface CallServices {
  store: WorkStore
  kernel: EmployeeKernel
  kick(key: string): void
  onDenied(key: string, state: WorkState, task: WorkTask): void
  onError(error: unknown): void
}

type LiveCall = Pick<WorkTask, 'root' | 'owner' | 'phase'> & { key: string; controller: AbortController }
type PendingTask = WorkTask & { pending: ToolCall }
type Current = (snapshot?: WorkState) => WorkState | undefined
type Settle<T> = (
  state: WorkState, task: PendingTask, value: T | undefined, failure: unknown, valid: boolean,
) => void

// Bind the operation, not a company-wide revision. A sibling may legitimately
// advance the same employee's session while this tool is waiting for a reply.
function binding(space: string, state: WorkState, task: WorkTask): CallIdentity {
  if (!task.pending) throw Error('缺少调用记录。')
  const root = rootOf(state, task)
  return {
    source: 'harness',
    space,
    owner: task.owner,
    id: task.id,
    call: task.pending.id,
    revision: hash([
      authorized(state, task),
      task.attempts,
      task.pending,
      root?.limit,
      root?.pins,
      root?.grants,
      sessionOf(state, task.owner)?.preference,
    ]),
  }
}

function allowed(state: WorkState, task: WorkTask): boolean {
  return (
    !!task.pending && granted(state, task) &&
    !!task.session &&
    task.session === sessionOf(state, task.owner)?.id &&
    !task.receipts?.includes(task.pending.id)
  )
}

// Durable state owns the result. This map is only an in-process cancellation
// handle and a guard against scheduling a second decision while one drains.
export class CallTracker {
  readonly #live = new Map<string, LiveCall>()
  #closed = false

  readonly #services: CallServices

  constructor(services: CallServices) {
    this.#services = services
  }

  // The scheduler has just read this state while holding the lane, settling
  // another call, or confirming an MCP request. No await before registration.
  // Keep registration callbacks in this synchronous scope. A network wait
  // should retain only the binding and ticket, never the full snapshot.
  #begin<T>(
    key: string, state: WorkState, task: WorkTask, kind: 'model' | 'tool', approved: boolean, register: () => T,
  ) {
    const command = binding(spaceOf(key), state, task)
    const ticket = this.#services.kernel.begin(
      { ...command, kind },
      () => ({
        revision: binding(command.space, state, task).revision,
        authorized: allowed(state, task),
        approved,
        budget: withinBudget(state, task),
      }),
      register,
    )
    return { command, ticket }
  }

  // Team interactions only stage events and children. The caller commits
  // the whole batch with the parent transition after checking the receipt.
  readonly stage = (key: string, state: WorkState, task: WorkTask, interact: () => string) => {
    const { command, ticket } = this.#begin(key, state, task, 'tool', true, interact)
    if (!ticket.accept(binding(command.space, state, task))) throw Error('协作回执已失效。')
    return ticket.value
  }

  // Dispatch only after the pending id is on disk. The pending id also fences
  // stale replies from a previous attempt (including a replaced company).
  readonly launch = <T>(
    key: string, state: WorkState, task: WorkTask,
    run: (signal: AbortSignal, current: Current) => T | Promise<T>, settle: Settle<T>, approved = true,
  ) => {
    const { store, kick, onDenied, onError } = this.#services
    if (!task.pending) throw Error('缺少调用记录。')
    const { phase, owner, root, id } = task
    const receipt = task.pending.id
    const controller = new AbortController()
    const kind = phase === 'thinking' ? 'model' : 'tool'
    let registration: { command: CallIdentity; ticket: ReturnType<EmployeeKernel['begin']> }
    try {
      registration = this.#begin(key, state, task, kind, approved, () => store.write(key, state))
    } catch (error) {
      if (!error || typeof error !== 'object' || !('code' in error) || error.code !== 'RUNTIME_DENIED') throw error
      return onDenied(key, state, task)
    }
    const { command, ticket } = registration
    this.#live.set(receipt, { key, root, owner, phase, controller })
    function matches(target: WorkTask | undefined): target is PendingTask {
      return (
        target?.phase === phase &&
        target.pending?.id === receipt &&
        target.root === root &&
        target.owner === owner
      )
    }
    // A model codec or MCP discovery can yield between registration and
    // transport. Re-read at that boundary without consuming the ticket.
    const current: Current = (snapshot) => {
      if (this.#closed || controller.signal.aborted) return
      const fresh = snapshot ?? store.read(key)
      const target = find(fresh, id)
      if (
        fresh && matches(target) &&
        allowed(fresh, target) &&
        withinBudget(fresh, target) &&
        binding(command.space, fresh, target).revision === command.revision
      )
        return fresh
    }
    const resolve = async () => {
      let value: T | undefined, failure: unknown
      try {
        value = await run(controller.signal, current)
      } catch (e) {
        failure = e || Error('调用中断')
      }
      if (this.#closed || controller.signal.aborted) return
      const fresh = store.read(key)
      const target = find(fresh, id)
      if (!fresh || !matches(target)) return
      // Even a rejected answer may have incurred real charges. Let the
      // scheduler account for it, but never use the body as an observation.
      const valid = ticket.accept(binding(command.space, fresh, target)) && allowed(fresh, target)
      settle(fresh, target, value, failure, valid)
    }
    return resolve()
      .catch(onError)
      .finally(() => {
        this.#live.delete(receipt)
        kick(key)
      })
  }

  readonly occupied = (key: string) => {
    const owners = new Set<string>()
    for (const op of this.#live.values())
      if (op.key === key && op.phase === 'thinking') owners.add(op.owner)
    return owners
  }
  readonly abort = (key: string, roots: ReadonlySet<string>) => {
    for (const op of this.#live.values()) if (op.key === key && roots.has(op.root)) op.controller.abort()
  }
  readonly close = () => {
    this.#closed = true
    for (const op of this.#live.values()) op.controller.abort()
    this.#live.clear()
  }
}

export function trackCalls(services: CallServices) {
  return new CallTracker(services)
}
