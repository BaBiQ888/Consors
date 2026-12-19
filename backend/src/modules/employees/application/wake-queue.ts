import type { WorkState, WorkTask, Wake } from '../domain/types.ts'
import { authorized, ended, find, granted, hash, rootOf, sessionOf, event } from '../domain/turns.ts'
import { check, code, text } from '../domain/orders.ts'
import { exact } from '../domain/schema.ts'

// A receipt is a one-shot subscription to a particular operation, never to
// the employee's next task. Unrelated turns may advance the session counter.
function binding(state: WorkState, task: WorkTask) {
  const root = rootOf(state, task)
  check(root && task.wake)
  return hash([authorized(state, task), root.fingerprint, root.pins, root.grants,
    task.attempts, root.limit, task.wake.version])
}

export function bindWake(state: WorkState, task: WorkTask) {
  check(task.wake)
  task.wake.binding = binding(state, task)
}

export function validBinding(state: WorkState, task: WorkTask) {
  const root = rootOf(state, task)
  return !!task.wake && !!root && !ended(root) && granted(state, task) &&
    !!task.session && sessionOf(state, task.owner)?.id === task.session &&
    binding(state, task) === task.wake.binding
}

// Read-only ticket for an authorized root. Neither a summary card nor a
// cached SDK revision can make an expired or revoked wait actionable.
export function pendingEvidence(state: WorkState, task: WorkTask, now = Date.now()) {
  const w = task.wake
  if (task.parent || task.id !== task.root || task.phase !== 'listening' ||
    w?.kind !== 'evidence' || w.receivedAt !== undefined || w.expires <= now ||
    !validBinding(state, task)) return
  const { version, revision, reason, expires, quiet } = w
  return { version, revision, reason, expires, quiet }
}

// Only the scheduler can link an already verified final reply or settled
// external call. Neither an approval request nor a partial batch is a signal.
export function automaticWake(state: WorkState, task: WorkTask, kind: Exclude<Wake['kind'], 'evidence'>) {
  const last = task.history.at(-1)
  check(last?.call)
  const { at, call } = last
  task.wake = {
    kind, version: call, revision: 0, since: at, receivedAt: at,
    expires: at + 86400000, quiet: false,
    reason: kind === 'reply' ? '同事已回信' : '已批准的工具已返回结果',
  }
  bindWake(state, task)
}

// Called inside the same synchronous transition as consume() and registration
// of the new model call. A crash cannot commit a claim without the pending id.
export function claimWake(task: WorkTask, now: number) {
  const w = task.wake
  check(w && w.receivedAt !== undefined)
  const delayMs = Math.max(0, now - w.receivedAt)
  if (w.kind === 'evidence') {
    check(w.text !== undefined)
    event(task, 'wake', w.text, {
      version: w.version, eventId: w.eventId, inputRevision: w.inputRevision, delayMs,
    })
  }
  task.lastWake = { kind: w.kind, at: now, delayMs }
  delete task.wake
}

const fields = ['client', 'company', 'op', 'mode', 'approved', 'id', 'version', 'revision']
const stale = '订阅已变化或不再有效，请刷新工作单。'

export function wakeCommand(state: WorkState, d: Record<string, unknown>, now = Date.now()) {
  const { id, version, mode, revision } = d
  const evidence = mode === 'evidence'
  check(exact(d, evidence ? [...fields, 'eventId', 'text'] : fields) &&
    typeof mode === 'string' && ['evidence', 'quiet', 'resume', 'cancel'].includes(mode) && d.approved === true &&
    code(id) && code(version) && typeof revision === 'number' && Number.isSafeInteger(revision) &&
    revision >= 0 && revision < Number.MAX_SAFE_INTEGER)
  const task = find(state, id)
  const w = task?.wake
  const receipt = { accepted: true, id, mode, version, revision: revision + 1, duplicate: false }
  let payload: { eventId: string; text: string } | undefined
  if (evidence) {
    check(code(d.eventId) && text(d.text, 1200), '请填写有效的新证据，最多 1200 字。')
    payload = { eventId: d.eventId, text: d.text }
    // Keep the original acknowledgment stable even if the first response
    // was lost and the next decision has already consumed this observation.
    const previous = w ?? task?.history.findLast((e) => e.type === 'wake')
    if (previous?.version === version && previous.eventId === d.eventId) {
      check(previous.text === d.text && previous.inputRevision === revision, stale)
      return { ...receipt, duplicate: true }
    }
  }
  check(task && w && w.version === version && w.revision === revision && w.expires > now &&
    validBinding(state, task), stale)
  if (mode === 'cancel') return receipt
  if (payload) {
    check(task.phase === 'listening' && w.kind === 'evidence' && w.receivedAt === undefined, stale)
    check(!task.history.some((e) => e.type === 'wake' && e.eventId === d.eventId), stale)
    w.receivedAt = Math.max(w.since, now)
    w.eventId = payload.eventId
    w.text = payload.text
    w.inputRevision = revision
    task.phase = 'queued'
  } else {
    const quiet = mode === 'quiet'
    check(quiet !== w.quiet, stale)
    w.quiet = quiet
  }
  w.revision++
  task.updated = Math.max(task.updated, now)
  return receipt
}
