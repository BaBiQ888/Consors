import type { WorkEvent, WorkJob, workTimeline } from './harnessClient'

export const decisionLabels = {
  accept: '已接受',
  decline: '已拒绝',
  counter: '提出其他方案',
  expired: '邀请已超时',
  object: '提出异议',
  adopt: '采纳异议',
  overrule: '保留异议，维持原判断',
  reassign: '决定改派',
}

type Received = Pick<WorkJob, 'phase'> & { accepted: boolean }
export type Invitation = {
  part: string
  peer: string
  version: number
  request: string
  previous?: string
  expires?: number
  received?: Received
  reply?: Pick<WorkEvent, 'outcome' | 'decision' | 'text'>
  resolution?: { decision: 'adopt' | 'overrule' | 'reassign'; text: string }
}
type Round = { version: number; call: string; reason: string; changes: Invitation[] }
type Thread = Pick<WorkJob, 'id' | 'owner' | 'phase'> & {
  rounds: Round[]
  current: Map<string, Invitation>
  subject?: string
  historical: boolean
}

// An invitation can originate below a revised M74 plan or another
// invitation. Keep that branch for audit without presenting it as active.
function historical(task: WorkJob, tasks: Map<string, WorkJob>) {
  for (let i = 0; task.parent && i < tasks.size; i++) {
    const parent = tasks.get(task.parent)
    if (!parent) break
    const first = task.history[0]
    if (
      first?.type === 'received' &&
      (first.name === 'invite_work' || first.name === 'plan_work') &&
      parent.history.some(
        (e) =>
          e.type === 'sent' &&
          e.name === first.name &&
          e.part === first.part &&
          (e.version ?? 0) > (first.version ?? 0),
      )
    )
      return true
    task = parent
  }
  return false
}

// The child can show acceptance while work is still in progress. Only its
// sender's matching, forwarded reply can supply a result or count as done.
function received(group: WorkJob[], sender: WorkJob, sent: WorkEvent) {
  const child = group.find((task) => {
    const first = task.history[0]
    return (
      task.parent === sender.id &&
      task.root === sender.root &&
      task.owner === sent.peer &&
      first?.type === 'received' &&
      first.name === 'invite_work' &&
      first.call === sent.call &&
      first.version === sent.version &&
      first.part === sent.part &&
      first.peer === sender.owner &&
      first.text === sent.text &&
      first.at === sent.at &&
      first.expires === sent.expires
    )
  })
  if (!child) return
  const answer = child.history.find((e) => e.type === 'answer' && e.name === 'respond_invite')
  const accepted =
    !!answer &&
    answer.decision === 'accept' &&
    answer.peer === sender.owner &&
    answer.call === sent.call &&
    answer.version === sent.version &&
    answer.part === sent.part &&
    answer.at >= sent.at &&
    sent.expires !== undefined &&
    answer.at < sent.expires
  return { phase: child.phase, accepted }
}

export function invitationThreads(group: WorkJob[], timeline: ReturnType<typeof workTimeline>) {
  const tasks = new Map(group.map((task) => [task.id, task]))
  const threads = new Map<string, Thread>()
  // Start from the same filtered timeline as the conversation, so a withheld
  // branch cannot surface its own nested invitations in a separate panel.
  for (const e of timeline) {
    const resolving = e.name === 'resolve_objection' && e.type === 'resolution'
    if ((!resolving && e.name !== 'invite_work') || !e.call || !e.version) continue
    const sender = tasks.get(e.taskId)
    if (!sender || sender.engine !== 'model') continue
    let thread = threads.get(sender.id)
    if (e.type === 'invitation') {
      if (!thread) {
        if (e.version !== 1) continue
        const { id, owner, phase } = sender
        const first = sender.history[0]
        const subject = first?.type === 'received' ? first.part : undefined
        thread = {
          id,
          owner,
          phase,
          subject,
          historical: historical(sender, tasks),
          rounds: [],
          current: new Map(),
        }
        threads.set(id, thread)
      }
      if (
        e.version === thread.rounds.length + 1 &&
        e.version <= 3 &&
        !thread.rounds.some((r) => r.call === e.call)
      )
        thread.rounds.push({ version: e.version, call: e.call, reason: e.text, changes: [] })
      continue
    }
    // A carried-over part retains its own batch, even after a later
    // round changed another part. Never attach a reason to its replacement.
    if (resolving) {
      const part = e.part && thread?.current.get(e.part)
      const decision = e.decision
      if (
        part && part.version === e.version && part.peer === e.peer &&
        thread?.rounds[e.version - 1]?.call === e.call &&
        part.reply?.decision === 'object' && part.reply.outcome === 'help' &&
        !part.resolution && (decision === 'adopt' || decision === 'overrule' || decision === 'reassign')
      )
        part.resolution = { decision, text: e.text }
      continue
    }
    const round = thread?.rounds.at(-1)
    if (!thread || !round || round.version !== e.version || round.call !== e.call) continue
    if (!e.part || !e.peer || e.peer === sender.owner || !sender.team.includes(e.peer)) continue
    const prior = thread.current.get(e.part)
    if (e.type === 'sent') {
      if (
        prior?.version === e.version ||
        prior?.reply?.outcome === 'done' ||
        (prior?.reply?.decision === 'object' && prior.resolution?.decision !== 'reassign') ||
        (!prior && thread.current.size >= 4) ||
        round.changes.some((a) => a.peer === e.peer)
      )
        continue
      const item = {
        part: e.part,
        peer: e.peer,
        version: e.version,
        request: e.text,
        previous: prior?.peer,
        expires: e.expires,
        received: received(group, sender, e),
      }
      round.changes.push(item)
      thread.current.set(e.part, item)
    } else if (e.type === 'reply' && prior?.version === e.version && prior.peer === e.peer) {
      if (e.outcome === 'withheld') {
        delete prior.received
        delete prior.resolution
        prior.reply = { outcome: 'withheld', text: '' }
      } else if (
        !prior.reply &&
        ((e.outcome === 'done' && e.decision === 'accept') ||
          e.outcome === 'help' ||
          e.outcome === 'stopped')
      ) {
        prior.reply = { outcome: e.outcome, text: e.text, decision: e.decision }
      }
    }
  }
  return Array.from(threads.values()).filter((thread) => thread.current.size)
}
