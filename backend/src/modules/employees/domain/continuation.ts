import type { WorkTask } from './types.ts'
import { continuationBlocker, materialIssue } from '../../../../../shared/contracts/work-order.ts'
import { check, id } from './schema.ts'

export type WorkRequest = Pick<WorkTask, 'owner' | 'goal' | 'engine' | 'source' | 'parallelReviews' | 'negotiation'>

const root = (t: WorkTask) => !t.parent && t.root === t.id
export const sameWork = (a: WorkRequest, b: WorkRequest) =>
  a.owner === b.owner &&
  a.goal === b.goal &&
  a.engine === b.engine &&
  !!a.negotiation === !!b.negotiation &&
  !!a.parallelReviews === !!b.parallelReviews

// An explicitly reauthorized source can keep its own navigation link.
// A desk follow-up without an origin stays outside the entry index.
export function sameSource(previous: Pick<WorkTask, 'origin'>, next: Pick<WorkTask, 'origin'>) {
  const a = previous.origin, b = next.origin
  return !b || (!!a?.version && a.version === b.version && a.kind !== 'schedule' &&
    a.kind === b.kind && a.id === b.id && a.topic === b.topic)
}

// A continuation creates an independent root. The caller supplies every
// permission again. Never resume an old tool call or copy the old journal.
export function priorHelp(tasks: WorkTask[], order: WorkRequest & { continuedFrom: string }) {
  const previous = tasks.find((t) => t.id === order.continuedFrom)
  const blocker = continuationBlocker(previous, tasks)
  check(previous && !blocker, blocker)
  const issue = materialIssue(previous, order.source)
  check(!issue, issue)
  check(sameWork(previous, order), '续办须保留原负责人、工作目标和执行方式。')
  return previous
}

// Roots are appended in admission order. Forward-only, reciprocal links
// exclude cycles and forks. Each side may be independently removed later.
// At startup, check missing endpoints against the scoped removal ledger.
export function checkContinuations(tasks: WorkTask[], wasRemoved?: (id: string) => boolean) {
  if (!tasks.some((t) => t.continuedBy !== undefined || t.continuedFrom !== undefined)) return
  const positions = new Map(tasks.map((t, index) => [t.id, index]))
  for (const [index, t] of tasks.entries()) {
    const { continuedBy: next, continuedFrom: prior } = t
    if (next !== undefined) {
      check(root(t) && id(next) && t.phase === 'help' && !t.pending)
      const pos = positions.get(next)
      if (pos === undefined) check(!wasRemoved || wasRemoved(next))
      else check(pos > index && tasks[pos]?.continuedFrom === t.id)
    }
    if (prior !== undefined) {
      check(root(t) && id(prior) && prior !== next && (!t.origin || t.origin.version))
      const pos = positions.get(prior)
      if (pos === undefined) check(!wasRemoved || wasRemoved(prior))
      else check(pos < index && tasks[pos]?.continuedBy === t.id && sameWork(tasks[pos], t) && sameSource(tasks[pos], t))
    }
  }
}
