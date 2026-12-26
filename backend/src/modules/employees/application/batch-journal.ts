import type { HistoryEntry, Plan, WorkTask } from '../domain/types.ts'
import type { TaskTree } from '../domain/communication.ts'
import { text } from '../domain/schema.ts'
import { ended } from '../domain/turns.ts'
import { childId, replyText } from './message-links.ts'

// Rules shared by the two versioned batch protocols: plan_work assigns parts
// to colleagues directly, invite_work asks them first. Each protocol keeps its
// own state machine; only the wire checks and the link walk below are common.
export const journalText = (s: unknown, n: number): s is string => text(s, n) && !s.includes('\ufffd')
export const journalTitle = (s: unknown): s is string =>
  journalText(s, 48) && s === s.trim() && !/[\r\n\u0085\u2028\u2029]/u.test(s)
export const replyOutcomes = new Set(['done', 'help', 'stopped', 'withheld'])

interface BatchLinks {
  // The sent and reply events of this protocol on the sender's history.
  protocol(event: HistoryEntry): boolean
  // plan_work always names a recipient; older invitations may not.
  requirePeer: boolean
  matches(sent: HistoryEntry, child: WorkTask): boolean
  // Extra checks a protocol adds to a reply, on top of the common ones.
  replyMatches?(reply: HistoryEntry, child: WorkTask, active: boolean): boolean
}

// Snapshots hold nested records, not relational rows. Rebuild both directions
// of every link on commit and restart, consuming each matched child from
// branches. Superseded assignments are collected for the caller.
export function validBatchLinks(
  state: TaskTree,
  sender: WorkTask,
  current: Plan,
  branches: Map<string, WorkTask>,
  links: BatchLinks,
  superseded?: Set<string>,
) {
  const pending = new Map<string, WorkTask>()
  for (const e of sender.history) {
    if (!links.protocol(e)) continue
    if (!e.part || !e.call || (links.requirePeer && !e.peer)) return false
    if (e.type === 'sent') {
      const key = childId(state, sender, e.call, e.peer)
      const child = branches.get(key)
      if (!child || !links.matches(e, child)) return false
      // Compare per part. An unchanged first-version assignment may still be
      // current after another part has been reassigned.
      if (current.parts.get(e.part)?.sent !== e) superseded?.add(key)
      pending.set(e.part, child)
      branches.delete(key)
    } else {
      const child = pending.get(e.part)
      const active = e.outcome !== 'withheld'
      if (
        !child ||
        !ended(child) ||
        (active && e.outcome !== child.phase) ||
        e.text !== replyText(child, active) ||
        (links.replyMatches && !links.replyMatches(e, child, active))
      )
        return false
      pending.delete(e.part)
    }
  }
  // Only a stopped sender may keep a cancelled child without a final reply.
  for (const child of pending.values()) {
    if (sender.phase === 'stopped' ? !['stopped', 'uncertain'].includes(child.phase) : ended(child))
      return false
  }
  return true
}
