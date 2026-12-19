import type { HistoryEntry, Wake, WorkTask } from '../domain/types.ts'
import { code, text } from '../domain/orders.ts'
import { exact } from '../domain/schema.ts'
import { waitForEvent } from './wake-tools.ts'

const kinds = ['reply', 'approval', 'evidence']
const count = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0
const fields = ['kind', 'version', 'binding', 'revision', 'reason', 'since', 'expires', 'quiet']
const payload = ['eventId', 'text', 'inputRevision']
const observation = ['type', 'version', 'at', 'delayMs', ...payload]

function validTicket(task: WorkTask, w: Wake, last: HistoryEntry | undefined, events: Set<string>) {
  if (!last || task.pending || !task.session || !kinds.includes(w?.kind) ||
      !code(w.version) || last?.call !== w.version || typeof w.binding !== 'string' || !/^[a-f0-9]{64}$/.test(w.binding) ||
      !count(w.since) || !count(w.expires) || !count(w.revision) ||
      typeof w.quiet !== 'boolean' || !text(w.reason, 240)) return false
  const received = w.receivedAt !== undefined
  if (received ? task.phase !== 'queued' || !count(w.receivedAt) ||
      w.receivedAt < w.since || w.receivedAt >= w.expires : task.phase !== 'listening') return false
  if (w.kind !== 'evidence') {
    if (!exact(w, [...fields, 'receivedAt']) || w.since !== last.at ||
        w.since !== w.receivedAt || w.expires !== w.since + 86400000) return false
    const previous = task.history.at(-2)
    return w.kind === 'reply' ? last.type === 'reply' && code(last.peer) :
      last.type === 'tool' && previous?.type === 'approval' && previous.call === w.version
  }
  if (last.type !== 'tool' || typeof last.args?.timeoutSeconds !== 'number' || last.name !== waitForEvent || w.reason !== last.args?.reason ||
      w.expires !== w.since + last.args.timeoutSeconds * 1000) return false
  return received
    ? exact(w, [...fields, 'receivedAt', ...payload]) && code(w.eventId) && !events.has(w.eventId) &&
        count(w.inputRevision) && w.inputRevision < w.revision && text(w.text, 1200)
    : exact(w, fields)
}

// A missing subscription must never turn a parked task into an ordinary
// runnable turn. Older orders with no waits have no new required fields.
export function validWakeJournal(task: WorkTask) {
  const { wake, history, lastWake } = task
  if (lastWake !== undefined && (!exact(lastWake, ['kind', 'at', 'delayMs']) ||
      !kinds.includes(lastWake.kind) || !count(lastWake.at) || !count(lastWake.delayMs))) return false
  if (wake === undefined && task.waitCount === undefined && task.phase !== 'listening')
    return !history.some((e) => e.type === 'wake' || (e.type === 'tool' && e.name === waitForEvent))
  const events = new Set<string>()
  const waits = new Set<string>()
  let pending: string | undefined
  for (const item of history) {
    if (item.type === 'tool' && item.name === waitForEvent) {
      if (pending || task.engine !== 'model' || !code(item.call) || waits.has(item.call) ||
          !exact(item.args, ['reason', 'timeoutSeconds']) || !text(item.args.reason, 240) ||
          !count(item.args.timeoutSeconds) || item.args.timeoutSeconds < 30 ||
          item.args.timeoutSeconds > 86400) return false
      pending = item.call
      waits.add(pending)
    } else if (item.type === 'wake') {
      if (!pending || !exact(item, observation) || item.version !== pending || !code(item.eventId) ||
          events.has(item.eventId) || !count(item.at) || !count(item.delayMs) ||
          !count(item.inputRevision) || !text(item.text, 1200)) return false
      events.add(item.eventId)
      pending = undefined
    } else if (pending && !['stopped', 'help', 'revoke'].includes(item.type)) return false
  }
  if ((task.waitCount ?? 0) !== waits.size || waits.size > 3) return false
  if (wake !== undefined) return validTicket(task, wake, history.at(-1), events)
  return task.phase !== 'listening' && (!pending || ['stopped', 'help'].includes(task.phase))
}
