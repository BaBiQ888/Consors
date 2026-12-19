// Each dispatcher keeps queued payloads on disk. Only the currently claimed
// phases own controllers. The shared employee service bounds both pools together.
const capacity = 4
export function openPool(claim, execute, fatal) {
  const active = new Map()
  const key = (space, id) => space + ':' + id
  let pending
  let closed = false
  function wake() {
    if (pending || closed || active.size >= capacity) return
    pending = setImmediate(drain)
  }
  function drain() {
    pending = undefined
    try {
      while (!closed && active.size < capacity) {
        const item = claim([...active.values()])
        if (!item) break
        const { space, id, owner } = item
        const index = key(space, id)
        const controller = new AbortController()
        active.set(index, { space, id, owner, controller, phased: item.phased })
        void execute(item, controller.signal)
          .catch(fatal)
          .finally(() => {
            active.delete(index)
            wake()
          })
      }
    } catch (error) {
      fatal(error)
    }
  }
  return {
    wake,
    cancel(space, id) {
      active.get(key(space, id))?.controller.abort()
    },
    close() {
      closed = true
      clearImmediate(pending)
      for (const item of active.values()) item.controller.abort()
      active.clear()
    },
  }
}

export function openDispatch(ledger, execute, fatal, sessions) {
  let waitingForRelease = false
  function claim(active) {
    // Work already owned by another entry point must stay on disk. It cannot
    // occupy one of the four slots before the employee can actually start.
    const occupied = sessions?.occupied?.() ?? []
    // Multi-person work owns its lead only during the lead's actual steps.
    // The session service tracks those steps, including a return to the lead.
    const reserved = active.filter((item) => !item.phased)
    const row = ledger.next(occupied.length ? [...reserved, ...occupied] : reserved)
    waitingForRelease = !row && occupied.length > 0
    if (!row) return
    const r = JSON.parse(row.receipt)
    const owner = row.checkpoint ? r.designer : r.owner
    r.started ??= Date.now()
    r.status = row.checkpoint ? 'designing' : 'running'
    ledger.save(row.space, r)
    const phased = !!sessions?.occupied && (r.kind === 'mission' || r.kind === 'delegate')
    return { space: row.space, id: r.id, owner, row, r, phased }
  }
  const pool = openPool(claim, ({ row, r, owner }, signal) => execute(row, r, owner, signal), fatal)
  const detach = sessions?.onRelease?.(() => {
    if (waitingForRelease) pool.wake()
  })
  return {
    ...pool,
    close() {
      detach?.()
      pool.close()
    },
  }
}
