import { continuationBlocker, materialIssue } from '../../../../shared/contracts/work-order.mjs'
import { check, id } from './schema.mjs'

const root = (t) => !t.parent && t.root === t.id
export const sameWork = (a, b) =>
  a.owner === b.owner &&
  a.goal === b.goal &&
  a.engine === b.engine &&
  !!a.negotiation === !!b.negotiation &&
  !!a.parallelReviews === !!b.parallelReviews

// A continuation creates an independent root. The caller supplies every
// permission again. Never resume an old tool call or copy the old journal.
export function priorHelp(tasks, order) {
  const previous = tasks.find((t) => t.id === order.continuedFrom)
  const reason = continuationBlocker(previous, tasks) || materialIssue(previous, order.source)
  check(!reason, reason)
  check(sameWork(previous, order), '续办须保留原负责人、工作目标和执行方式。')
  return previous
}

// Roots are appended in admission order. Forward-only, reciprocal links
// exclude cycles and forks. Each side may be independently removed later.
// At startup, check missing endpoints against the scoped removal ledger.
export function checkContinuations(tasks, wasRemoved) {
  if (!tasks.some((t) => t.continuedBy !== undefined || t.continuedFrom !== undefined)) return
  const positions = new Map(tasks.map((t, index) => [t.id, index]))
  for (const [index, t] of tasks.entries()) {
    const { continuedBy: next, continuedFrom: prior } = t
    if (next !== undefined) {
      check(root(t) && id(next) && t.phase === 'help' && !t.pending)
      const pos = positions.get(next)
      if (pos === undefined) check(!wasRemoved || wasRemoved(next))
      else check(pos > index && tasks[pos].continuedFrom === t.id)
    }
    if (prior !== undefined) {
      check(root(t) && id(prior) && !t.origin && prior !== next)
      const pos = positions.get(prior)
      if (pos === undefined) check(!wasRemoved || wasRemoved(prior))
      else check(pos < index && tasks[pos].continuedBy === t.id && sameWork(tasks[pos], t))
    }
  }
}
