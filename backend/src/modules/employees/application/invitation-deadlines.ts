import type { WorkState, WorkTask } from '../domain/types.ts'
import { inviteTTL } from './invitation-journal.ts'
import { pendingInvite } from './invitations.ts'

// Only acceptance is time-limited. Never turn an unknown paid request into
// a timeout reply. The original in-flight call must settle or be reconciled.
export function expireInvitation(state: WorkState, task: WorkTask,
  complete: (state: WorkState, task: WorkTask, text: string) => void, now = Date.now()) {
  const received = pendingInvite(task)
  if (!received || now < received.expires) return false
  const { call, version, part, peer } = received
  const text = '协作邀请已超时。'
  task.updated = Math.max(now, task.updated)
  task.history.push({
    type: 'answer',
    name: 'respond_invite',
    call,
    version,
    part,
    peer,
    decision: 'expired',
    text,
    at: task.updated,
  })
  complete(state, task, text)
  return true
}

// A queued employee may be busy in another entry. One timer per space
// wakes the normal scheduler at the closest deadline. Retain no snapshot.
export function invitationDeadlines(kick: (key: string) => void) {
  const timers = new Map<string, { next: number; timer: NodeJS.Timeout }>()
  function schedule(key: string, tasks: WorkTask[], now: number) {
    let next = Infinity
    for (const task of tasks) {
      if (task.phase !== 'queued') continue
      const request = pendingInvite(task)
      if (request) next = Math.min(next, request.expires)
    }
    const previous = timers.get(key)
    if (previous?.next === next) return
    if (previous) {
      clearTimeout(previous.timer)
      timers.delete(key)
    }
    if (!Number.isFinite(next)) return
    const timer = setTimeout(
      () => {
        timers.delete(key)
        kick(key)
      },
      Math.max(1, Math.min(inviteTTL, next - now)),
    ).unref()
    timers.set(key, { next, timer })
  }
  function close() {
    for (const { timer } of timers.values()) clearTimeout(timer)
    timers.clear()
  }
  return { schedule, close }
}
