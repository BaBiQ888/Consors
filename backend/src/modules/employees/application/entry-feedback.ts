import { validWorkOrigin } from '../../../../../shared/contracts/work-status.ts'
import { check, code } from '../domain/orders.ts'
import { exact } from '../domain/schema.ts'
import { find } from '../domain/turns.ts'
import type { EmployeeCommand, OpenWorkServices } from './ports.ts'
import { checkEntryStop } from './entry.ts'
import { pendingEvidence, wakeCommand } from './wake-queue.ts'

const query = ['client', 'company', 'op', 'id', 'origin']
const evidence = [...query, 'approved', 'version', 'revision', 'eventId', 'text']
const stale = '此入口没有可用的等待项，请刷新工作单。'

// A source card can summarize a waiting colleague. Only the matching root
// may disclose its question here. Colleagues remain in the employee desk.
export function entryFeedback(
  { store, persist }: Pick<OpenWorkServices, 'store' | 'persist'>,
  key: string,
  d: EmployeeCommand,
) {
  const { client, company, id, origin } = d
  check((d.op === 'entryWait' || d.op === 'entryEvidence') &&
    exact(d, d.op === 'entryWait' ? query : evidence) &&
    code(id) && validWorkOrigin(origin) && origin.version, stale)
  // The status index is a negative filter only. Authenticate against the
  // committed work and session before returning a reason or queuing evidence.
  check(store.hasEntry(key, origin, id), stale)
  const state = store.read(key)
  const task = state && find(state, id)
  check(state && task, stale)
  checkEntryStop(task, { op: d.op, client, company, id, origin })

  if (d.op === 'entryWait') {
    const pending = pendingEvidence(state, task)
    check(pending, stale)
    return { id, owner: task.owner, ...pending }
  }

  // Let the durable wake journal recognize identical retries even after the
  // next turn has consumed the evidence. Never schedule twice.
  const { approved, version, revision, eventId, text } = d
  const ack = wakeCommand(state, {
    client, company, id, op: 'wake', mode: 'evidence', approved, version, revision, eventId, text,
  })
  if (!ack.duplicate) persist(key, state)
  return ack
}
