const cooldownMs = 200

// Include completed work. A second ticket for this employee can belong to a
// different order, and a restart must not bypass the interval between claims.
function cooldowns(tasks, now) {
  const until = new Map()
  for (const { owner, lastWake } of tasks) {
    if (!lastWake) continue
    const end = lastWake.at + cooldownMs
    if (end > (until.get(owner) ?? now)) until.set(owner, end)
  }
  return until
}

function readyAt(task, until) {
  const ticket = task.wake
  if (task.phase !== 'queued') return Infinity
  if (ticket === undefined) return 0
  if (ticket?.quiet !== false || !Number.isSafeInteger(ticket.receivedAt)) return Infinity
  return Math.max(ticket.receivedAt, until.get(task.owner) ?? 0)
}

function eligibility(until, now) {
  return (task) => readyAt(task, until) <= now &&
    (task.wake === undefined || task.wake.expires > now)
}

export function wakeReadiness(tasks, now = Date.now()) {
  return eligibility(cooldowns(tasks, now), now)
}

export function wakeClock(kick) {
  const timers = new Map()
  let closed = false

  // Keep snapshots and evidence out of the timer closure. Only signal the
  // scheduler, which re-reads the current version, permissions and deadline.
  function arm(key, next, now) {
    const previous = timers.get(key)
    if (previous?.next === next) return
    if (previous) {
      clearTimeout(previous.timer)
      timers.delete(key)
    }
    if (!Number.isFinite(next)) return
    const timer = setTimeout(() => {
      if (timers.get(key)?.timer !== timer) return
      timers.delete(key)
      kick(key)
    }, Math.min(next - now, 2 ** 31 - 1)).unref()
    timers.set(key, { next, timer })
  }

  function schedule(key, tasks, now = Date.now()) {
    if (closed) return () => false
    const until = cooldowns(tasks, now)
    let next = Infinity
    for (const task of tasks) {
      if (!task.wake || (task.phase !== 'listening' && task.phase !== 'queued')) continue
      const { expires } = task.wake
      if (!(expires > now)) continue
      next = Math.min(next, expires)
      // Already eligible work waits for its lane. A timer for "now" would
      // repeatedly kick the scheduler while another entry holds the lane.
      const due = readyAt(task, until)
      if (due > now) next = Math.min(next, due)
    }
    arm(key, next, now)
    return eligibility(until, now)
  }

  function close() {
    closed = true
    for (const { timer } of timers.values()) clearTimeout(timer)
    timers.clear()
  }
  return { schedule, close }
}
