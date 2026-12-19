import { authorized, ended, find, granted, hash, rootOf, sessionOf, event } from '../domain/turns.mjs'
import { check, code, text } from '../domain/orders.mjs'
import { exact } from '../domain/schema.mjs'

// A receipt is a one-shot subscription to a particular operation, never to
// the employee's next task. Unrelated turns may advance the session counter.
function binding(state, task) {
  const root = rootOf(state, task)
  return hash([authorized(state, task), root.fingerprint, root.pins, root.grants,
    task.attempts, root.limit, task.wake.version])
}

export function bindWake(state, task) {
  task.wake.binding = binding(state, task)
}

export function validBinding(state, task) {
  const root = rootOf(state, task)
  return !!root && !ended(root) && granted(state, task) &&
    !!task.session && sessionOf(state, task.owner)?.id === task.session &&
    binding(state, task) === task.wake.binding
}

// Only the scheduler can link an already verified final reply or settled
// external call. Neither an approval request nor a partial batch is a signal.
export function automaticWake(state, task, kind) {
  const { at, call } = task.history.at(-1)
  task.wake = {
    kind, version: call, revision: 0, since: at, receivedAt: at,
    expires: at + 86400000, quiet: false,
    reason: kind === 'reply' ? '同事已回信' : '已批准的工具已返回结果',
  }
  bindWake(state, task)
}

// Called inside the same synchronous transition as consume() and registration
// of the new model call. A crash cannot commit a claim without the pending id.
export function claimWake(task, now) {
  const w = task.wake
  const delayMs = Math.max(0, now - w.receivedAt)
  if (w.kind === 'evidence')
    event(task, 'wake', w.text, {
      version: w.version, eventId: w.eventId, inputRevision: w.inputRevision, delayMs,
    })
  task.lastWake = { kind: w.kind, at: now, delayMs }
  delete task.wake
}

const fields = ['client', 'company', 'op', 'mode', 'approved', 'id', 'version', 'revision']
const stale = '订阅已变化或不再有效，请刷新工作单。'

export function wakeCommand(state, d, now = Date.now()) {
  const { id, version, mode, revision } = d
  const evidence = mode === 'evidence'
  check(exact(d, evidence ? [...fields, 'eventId', 'text'] : fields) &&
    ['evidence', 'quiet', 'resume', 'cancel'].includes(mode) && d.approved === true &&
    code(id) && code(version) && Number.isSafeInteger(revision) &&
    revision >= 0 && revision < Number.MAX_SAFE_INTEGER)
  const task = find(state, id)
  const w = task?.wake
  const receipt = { accepted: true, id, mode, version, revision: revision + 1, duplicate: false }
  if (evidence) {
    check(code(d.eventId) && text(d.text, 1200), '请填写有效的新证据，最多 1200 字。')
    // Keep the original acknowledgment stable even if the first response
    // was lost and the next decision has already consumed this observation.
    const previous = w ?? task?.history.findLast((e) => e.type === 'wake')
    if (previous?.version === version && previous.eventId === d.eventId) {
      check(previous.text === d.text && previous.inputRevision === revision, stale)
      return { ...receipt, duplicate: true }
    }
  }
  check(w && w.version === version && w.revision === revision && w.expires > now &&
    validBinding(state, task), stale)
  if (mode === 'cancel') return receipt
  if (evidence) {
    check(task.phase === 'listening' && w.kind === 'evidence' && w.receivedAt === undefined, stale)
    check(!task.history.some((e) => e.type === 'wake' && e.eventId === d.eventId), stale)
    w.receivedAt = Math.max(w.since, now)
    w.eventId = d.eventId
    w.text = d.text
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
