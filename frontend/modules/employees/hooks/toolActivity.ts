import type { WorkEvent, WorkJob, workTimeline } from './harnessClient'

type State =
  | 'approval' | 'invalid' | 'running' | 'returned' | 'failed' | 'rejected'
  | 'stopped' | 'uncertain' | 'resolved' | 'unconfirmed'

type Request = Pick<WorkEvent, 'at'> & {
  key: string
  call: string
  owner: string
  name: string
  audit: NonNullable<WorkEvent['audit']>
  state: State
}

// Only join visible events. A parent and several recipients can share the same
// call id. The full task is used only to identify an outstanding approval.
export function toolActivity(group: WorkJob[], rows: ReturnType<typeof workTimeline>) {
  const jobs = new Map(group.map((job) => [job.id, job]))
  const requests = new Map<string, Request>()
  let incomplete = false
  for (const e of rows) {
    if (e.outcome === 'withheld') continue
    const { call, name, audit, type } = e
    const job = jobs.get(e.taskId)
    if (!job || job.owner !== e.owner) continue
    const key = JSON.stringify([e.taskId, call])
    const prior = requests.get(key)
    if (prior) {
      if (name && name !== prior.name) continue
      if (type === 'resolved' && prior.state === 'uncertain') prior.state = 'resolved'
      if (!['approval', 'invalid', 'running', 'unconfirmed'].includes(prior.state)) continue
      if (type === 'uncertain' || type === 'recovery') prior.state = 'uncertain'
      if (type === 'stopped') prior.state = 'stopped'
      if (type === 'approval') continue
    }
    const rejected = type === 'help' && audit?.code === 'TOOL_REJECTED'
    if (!rejected && type !== 'tool' && type !== 'error' && type !== 'approval') continue
    if (!call || !name || !audit || !Number.isSafeInteger(audit.bytes) || audit.bytes < 0) {
      incomplete = true
      continue
    }
    let state: State = 'unconfirmed'
    if (type === 'tool' && audit.code === 'OK') state = 'returned'
    else if (type === 'error') state = 'failed'
    else if (rejected) state = 'rejected'
    else if (type === 'approval' && audit.code === 'APPROVAL_REQUIRED') {
      if (job.phase === 'approval' && job.pending?.id === call)
        state = job.pending.error ? 'invalid' : 'approval'
      if (job.phase === 'running' && job.history.length === e.index + 1) state = 'running'
    }
    requests.set(key, { key, at: prior?.at ?? e.at, call, owner: e.owner, name, audit, state })
  }
  const items = [...requests.values()]
  const returned = items.filter((x) => x.state === 'returned')
  return {
    items,
    incomplete,
    returned: returned.length,
    bytes: returned.reduce((sum, x) => sum + x.audit.bytes, 0),
  }
}
