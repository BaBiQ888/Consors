import { admit } from '../domain/orders.mjs'
import { acceptDelivery, deliveryVersion } from '../domain/delivery-review.mjs'
import { describeWork, displayStatus } from '../domain/work-status.mjs'
import { ended, find, hash } from '../domain/turns.mjs'
import { wakeCommand } from './wake-queue.mjs'

function reject(code) {
  throw Object.assign(Error(code), { code })
}

// Only domain validation failures mean a conflict. Disk and scheduler failures
// must leave the caller uncertain about the outcome of a write.
function validate(change) {
  try {
    return change()
  } catch (error) {
    if (error.code || error.constructor !== Error) throw error
    reject('CONFLICT')
  }
}

function project(key, id, task) {
  const { owner, phase, wake, result, review } = task
  const version = deliveryVersion(key, task)
  const { state, step, reason, next, progress } = describeWork('harness', {
    ...task, kind: 'harness', status: displayStatus(task), used: task.attempts ?? 0,
    waiting: 0, delivery: review?.decision ?? (version ? 'pending' : undefined),
  })
  const card = { id, owner, phase, state, step, reason, next, progress }
  if (phase === 'listening' && wake?.kind === 'evidence')
    card.wake = { version: wake.version, revision: wake.revision, reason: wake.reason }
  if (version) {
    card.result = result
    if (review?.decision !== 'returned') card.deliveryVersion = version
    card.accepted = review?.decision === 'accepted'
  }
  return card
}

// Called only after validating the administrator binding and the v1 envelope.
// Authorization, validation and commit are synchronous on the employee lane.
// There is no second scheduler, session store or queue of external callbacks.
export function openWorkCommands({ store, available, runtime, policy, persist }) {
  let last
  return function openWork({ client, company, app, employee }, d, signal) {
    signal?.throwIfAborted()
    if (!available()) reject('UNAVAILABLE')
    const key = JSON.stringify([client, company])
    const owner = employee.id
    const id = 'ow1_' + hash([key, app, owner, d.id]).slice(0, 60)
    const ack = { id: d.id, accepted: true }
    const stamp = d.op === 'status' && store.revision?.(key)
    const unchanged = { id: d.id, revision: d.ifRevision, unchanged: true }
    if (stamp && last?.id === id && last.stamp === stamp && last.revision === d.ifRevision)
      return unchanged
    const s = store.read(key) ?? { company, sessions: [], employees: [], grants: [], tasks: [] }
    const base = { client, company, id, approved: true }
    if (d.approved !== true && d.op !== 'status') reject('FORBIDDEN')
    const task = find(s, id)
    // A pre-v1 installation could already have a manually assigned ID in
    // this namespace. Only orders marked at admission belong to this API.
    if (task && (task.openVersion !== 1 || task.parent || task.owner !== owner || task.root !== id))
      reject('NOT_FOUND')
    if (d.op === 'submit') {
      const order = {
        ...base, op: 'submit', owner, engine: 'model', goal: d.goal, source: d.source,
        limit: d.limit, employees: [employee], grants: [], routes: [policy.route(employee).publicRoute],
      }
      const removed = store.wasRemoved?.(key, id)
      if (validate(() => admit(s, order, { ...policy, key, openWork: true }, removed))) persist(key, s)
      return ack
    }
    if (!task) reject('NOT_FOUND')
    switch (d.op) {
      case 'status': {
        const card = project(key, d.id, task)
        const revision = hash([id, card])
        last = { id, stamp, revision }
        return d.ifRevision === revision ? unchanged : { ...card, revision }
      }
      case 'evidence': {
        const result = validate(() => wakeCommand(s, {
          ...base, op: 'wake', mode: 'evidence', version: d.wakeVersion,
          revision: d.revision, eventId: d.eventId, text: d.text,
        }))
        if (!result.duplicate) persist(key, s)
        break
      }
      case 'cancel':
        if (ended(task) && task.phase !== 'stopped') reject('CONFLICT')
        if (!ended(task)) runtime.stop(key, id)
        break
      case 'accept':
        if (validate(() => acceptDelivery(s.tasks, key, {
          ...base, op: 'acceptDelivery', deliveryVersion: d.deliveryVersion,
        }))) persist(key, s, false)
        break
      default:
        reject('FORBIDDEN')
    }
    return ack
  }
}
