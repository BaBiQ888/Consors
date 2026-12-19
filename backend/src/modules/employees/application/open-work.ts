import type { OpenWorkCommand, OpenWorkScope, OpenWorkServices } from './ports.ts'
import type { WorkTask } from '../domain/types.ts'

import { admit } from '../domain/orders.ts'
import { acceptDelivery, deliveryVersion } from '../domain/delivery-review.ts'
import { describeWork, displayStatus } from '../domain/work-status.ts'
import { ended, find, hash } from '../domain/turns.ts'
import { pendingEvidence, wakeCommand } from './wake-queue.ts'

function reject(code: 'UNAVAILABLE' | 'CONFLICT' | 'FORBIDDEN' | 'NOT_FOUND'): never {
  throw Object.assign(Error(code), { code })
}

// Only domain validation failures mean a conflict. Disk and scheduler failures
// must leave the caller uncertain about the outcome of a write.
function validate<T>(change: () => T) {
  try {
    return change()
  } catch (error) {
    if (!(error instanceof Error) || ('code' in error && error.code) || error.constructor !== Error) throw error
    reject('CONFLICT')
  }
}

function project(key: string, id: string, task: WorkTask, ticket: ReturnType<typeof pendingEvidence>) {
  const { owner, phase, result, review } = task
  const version = deliveryVersion(key, task)
  const { state, step, reason, next, progress } = describeWork('harness', {
    ...task, kind: 'harness', status: displayStatus(task), used: task.attempts ?? 0,
    waiting: 0, delivery: review?.decision ?? (version ? 'pending' : undefined),
  })
  const { input, output, unknown } = task.usage
  const base = { id, owner, phase, state, step, reason, next, progress, usage: { input, output, unknown } }
  const card: typeof base & {
    wake?: NonNullable<ReturnType<typeof pendingEvidence>>
    result?: string
    deliveryVersion?: string
    accepted?: boolean
  } = base
  if (ticket) card.wake = ticket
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
export function openWorkCommands({ store, available, runtime, policy, persist }: OpenWorkServices) {
  let last: { id: string; stamp: string | undefined; revision: string; expires?: number } | undefined
  return function openWork(
    { client, company, app, employee }: OpenWorkScope, d: OpenWorkCommand, signal?: AbortSignal,
  ) {
    signal?.throwIfAborted()
    if (!available()) reject('UNAVAILABLE')
    const key = JSON.stringify([client, company])
    const owner = employee.id
    const id = 'ow1_' + hash([key, app, owner, d.id]).slice(0, 60)
    const ack = { id: d.id, accepted: true }
    const stamp = d.op === 'status' ? store.revision?.(key) : undefined
    const unchanged = { id: d.id, revision: d.ifRevision, unchanged: true }
    if (stamp && last?.id === id && last.stamp === stamp && last.revision === d.ifRevision &&
      (last.expires === undefined || last.expires > Date.now()))
      return unchanged
    const s = store.read(key) ?? { company, sessions: [], employees: [], grants: [], tasks: [] }
    const base = { client, company, id, approved: true }
    if (d.op !== 'status' && d.approved !== true) reject('FORBIDDEN')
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
        const card = project(key, d.id, task, pendingEvidence(s, task))
        const revision = hash([id, card])
        last = { id, stamp, revision, expires: card.wake?.expires }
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
