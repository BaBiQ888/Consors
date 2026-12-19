import { authorized, find, granted, hash, rootOf, sessionOf, withinBudget } from '../domain/turns.mjs'
import { spaceOf } from './sessions.mjs'

// Bind the operation, not a company-wide revision. A sibling may legitimately
// advance the same employee's session while this tool is waiting for a reply.
function binding(space, state, task) {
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

function allowed(state, task) {
  return (
    granted(state, task) &&
    !!task.session &&
    task.session === sessionOf(state, task.owner)?.id &&
    !task.receipts?.includes(task.pending.id)
  )
}

// Durable state owns the result. This map is only an in-process cancellation
// handle and a guard against scheduling a second decision while one drains.
export function trackCalls({ store, kernel, kick, onDenied, onError }) {
  const live = new Map()
  let closed = false
  // The scheduler has just read this state while holding the lane, settling
  // another call, or confirming an MCP request. No await before registration.
  // Keep registration callbacks in this synchronous scope. A network wait
  // should retain only the binding and ticket, never the full snapshot.
  function begin(key, state, task, kind, approved, register) {
    const command = binding(spaceOf(key), state, task)
    const ticket = kernel.begin(
      { ...command, kind },
      () => ({
        revision: binding(command.space, state, task).revision,
        authorized: allowed(state, task),
        approved,
        budget: withinBudget(state, task),
      }),
      register ?? (() => store.write(key, state)),
    )
    return { command, ticket }
  }

  // Team interactions only stage events and children. The caller commits
  // the whole batch with the parent transition after checking the receipt.
  function stage(key, state, task, interact) {
    const { command, ticket } = begin(key, state, task, 'tool', true, interact)
    if (!ticket.accept(binding(command.space, state, task))) throw Error('协作回执已失效。')
    return ticket.value
  }

  // Dispatch only after the pending id is on disk. The pending id also fences
  // stale replies from a previous attempt (including a replaced company).
  function launch(key, state, task, run, settle, approved = true) {
    const { phase, owner, root, id } = task
    const receipt = task.pending.id
    const controller = new AbortController()
    const kind = phase === 'thinking' ? 'model' : 'tool'
    let registration
    try {
      registration = begin(key, state, task, kind, approved)
    } catch (error) {
      if (error.code !== 'RUNTIME_DENIED') throw error
      return onDenied(key, state, task)
    }
    const { command, ticket } = registration
    live.set(receipt, { key, root, owner, phase, controller })
    function matches(target) {
      return (
        target?.phase === phase &&
        target.pending?.id === receipt &&
        target.root === root &&
        target.owner === owner
      )
    }
    // A model codec or MCP discovery can yield between registration and
    // transport. Re-read at that boundary without consuming the ticket.
    function current(snapshot) {
      if (closed || controller.signal.aborted) return
      const fresh = snapshot ?? store.read(key)
      const target = find(fresh, id)
      if (
        matches(target) &&
        allowed(fresh, target) &&
        withinBudget(fresh, target) &&
        binding(command.space, fresh, target).revision === command.revision
      )
        return fresh
    }
    async function resolve() {
      let value, failure
      try {
        value = await run(controller.signal, current)
      } catch (e) {
        failure = e || Error('调用中断')
      }
      if (closed || controller.signal.aborted) return
      const fresh = store.read(key)
      const target = find(fresh, id)
      if (!matches(target)) return
      // Even a rejected answer may have incurred real charges. Let the
      // scheduler account for it, but never use the body as an observation.
      const valid = ticket.accept(binding(command.space, fresh, target)) && allowed(fresh, target)
      settle(fresh, target, value, failure, valid)
    }
    return resolve()
      .catch(onError)
      .finally(() => {
        live.delete(receipt)
        kick(key)
      })
  }

  function occupied(key) {
    const owners = new Set()
    for (const op of live.values())
      if (op.key === key && op.phase === 'thinking') owners.add(op.owner)
    return owners
  }
  function abort(key, roots) {
    for (const op of live.values()) if (op.key === key && roots.has(op.root)) op.controller.abort()
  }
  function close() {
    closed = true
    for (const op of live.values()) op.controller.abort()
    live.clear()
  }
  return { launch, stage, occupied, abort, close }
}
