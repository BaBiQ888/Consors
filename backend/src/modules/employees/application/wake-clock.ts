import type { WorkTask } from '../domain/types.ts'
import { DeadlineTimers } from './deadline-timers.ts'

const cooldownMs = 200

// Include completed work. A second ticket for this employee can belong to a
// different order, and a restart must not bypass the interval between claims.
function cooldowns(tasks: WorkTask[], now: number) {
  const until = new Map<string, number>()
  for (const { owner, lastWake } of tasks) {
    if (!lastWake) continue
    const end = lastWake.at + cooldownMs
    if (end > (until.get(owner) ?? now)) until.set(owner, end)
  }
  return until
}

function readyAt(task: WorkTask, until: Map<string, number>) {
  const ticket = task.wake
  if (task.phase !== 'queued') return Infinity
  if (ticket === undefined) return 0
  if (ticket?.quiet !== false || ticket.receivedAt === undefined || !Number.isSafeInteger(ticket.receivedAt)) return Infinity
  return Math.max(ticket.receivedAt, until.get(task.owner) ?? 0)
}

function eligibility(until: Map<string, number>, now: number) {
  return (task: WorkTask) => readyAt(task, until) <= now &&
    (task.wake === undefined || task.wake.expires > now)
}

export function wakeReadiness(tasks: WorkTask[], now = Date.now()) {
  return eligibility(cooldowns(tasks, now), now)
}

export class WakeClock {
  readonly #timers: DeadlineTimers

  constructor(kick: (key: string) => void) {
    this.#timers = new DeadlineTimers(kick, (next, now) => Math.min(next - now, 2 ** 31 - 1))
  }

  readonly schedule = (key: string, tasks: WorkTask[], now = Date.now()) => {
    if (this.#timers.closed) return () => false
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
    this.#timers.arm(key, next, now)
    return eligibility(until, now)
  }

  readonly close = () => this.#timers.close()
}

export function wakeClock(kick: (key: string) => void) {
  return new WakeClock(kick)
}
