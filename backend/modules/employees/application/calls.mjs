import { authorized, find, granted } from '../domain/turns.mjs'

// Durable state owns the result. This map is only an in-process cancellation
// handle and a guard against scheduling a second decision while one drains.
export function trackCalls({ store, kick, onError }) {
  const live = new Map()
  let closed = false
  // Dispatch only after the pending id is on disk. The pending id also fences
  // stale replies from a previous attempt (including a replaced company).
  function launch(key, state, task, run, settle) {
    const { phase, owner, root, id } = task
    const receipt = task.pending.id
    const controller = new AbortController()
    const access = authorized(state, task)
    store.write(key, state)
    live.set(receipt, { key, root, owner, phase, controller })
    async function resolve() {
      let value, failure
      try {
        value = await run(controller.signal)
      } catch (e) {
        failure = e || Error('调用中断')
      }
      if (closed || controller.signal.aborted) return
      const fresh = store.read(key)
      const target = find(fresh, id)
      if (
        target?.phase !== phase ||
        target.pending?.id !== receipt ||
        target.root !== root ||
        target.owner !== owner
      )
        return
      const valid = granted(fresh, target) && access === authorized(fresh, target)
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
  return { launch, occupied, abort, close }
}
