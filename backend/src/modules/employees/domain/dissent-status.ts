import type { WorkTask } from './types.ts'

export type Disposition = 'pending' | 'adopt' | 'overrule' | 'reassign'

// Project committed replies only. A local objection that never reached the
// parent (revocation, late result) must not be visible as a team decision.
export function dissentStatus(tasks: readonly WorkTask[]) {
  const results = new Map<string, Disposition>()
  const parents = new Map(tasks.map((t) => [t.id, t]))
  for (const child of tasks) {
    const first = child.history?.[0]
    if (!child.parent || first?.name !== 'invite_work' || child.phase !== 'help') continue
    const parent = parents.get(child.parent)
    if (!parent || child.root !== parent.root) continue
    for (const event of parent.history) {
      if (event.call !== first.call || event.peer !== child.owner ||
          event.version !== first.version || event.part !== first.part) continue
      if (event.type === 'reply' && event.decision === 'object' && event.outcome === 'help')
        results.set(child.id, 'pending')
      if (event.type !== 'resolution' || !results.has(child.id)) continue
      const { decision } = event
      if (decision === 'adopt' || decision === 'overrule' || decision === 'reassign')
        results.set(child.id, decision)
    }
  }
  return results
}
