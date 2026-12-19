import type { DecisionTask, HistoryEntry, Plan, PlanPart, WorkTask } from '../domain/types.ts'
import type { TaskTree } from '../domain/communication.ts'
import { exact, id, text } from '../domain/schema.ts'
import { ended } from '../domain/turns.ts'
import { childId, invitationGoal, replyText } from './message-links.ts'

export const inviteTTL = 120000
const invite = 'invite_work'
const respond = 'respond_invite'
const fields = ['type', 'name', 'call', 'version', 'text', 'at']
const link = [...fields, 'peer', 'part']
const sentFields = [...link, 'batchSize', 'expires']
const receivedFields = [...link, 'expires']
const answerFields = [...link, 'decision']
const replyFields = [...link, 'outcome']
const decidedFields = [...replyFields, 'decision']
const outcomes = new Set(['done', 'help', 'stopped', 'withheld'])
const decisions = new Set(['accept', 'decline', 'counter', 'expired'])
const time = (at: unknown): at is number => typeof at === 'number' && Number.isSafeInteger(at) && at >= 0
const valid = (value: unknown, length: number): value is string => text(value, length) && !value.includes('\ufffd')
export const validArgument = (s: unknown): s is string =>
  valid(s, 400) && !/[\r\n\u0085\u2028\u2029]/u.test(s)
function validObjection(value: unknown) {
  if (!valid(value, 807) || !value.startsWith('异议：')) return false
  const [point, evidence, ...extra] = value.slice(3).split('\n依据：')
  return !extra.length && validArgument(point) && validArgument(evidence)
}

export const resolutions = (version: number) =>
  version < 3 ? ['adopt', 'overrule', 'reassign'] : ['adopt', 'overrule']

export function settledPart(p: PlanPart) {
  return p.reply?.outcome === 'done' || (p.reply?.decision === 'object' &&
    (p.resolution?.decision === 'adopt' || p.resolution?.decision === 'overrule'))
}

const title = (s: unknown): s is string => valid(s, 48) && s === s.trim() && !/[\r\n\u0085\u2028\u2029]/u.test(s)
const sentOrReply = (e: HistoryEntry) => e.name === invite && (e.type === 'sent' || e.type === 'reply')

// Each sender owns its own version sequence, including a colleague who has
// accepted an invitation. Keep the original event references for the planner.
export function invitationState(task: DecisionTask): Plan | null {
  if (!Array.isArray(task?.history)) return null
  const parts: Plan['parts'] = new Map()
  const calls = new Set<string>()
  const peers = new Set<string>()
  let batch: HistoryEntry | undefined,
    size = 0,
    replies = 0
  for (const e of task.history) {
    if (!e || typeof e !== 'object') return null
    if (e.type === 'invitation') {
      if (
        task.engine !== 'model' ||
        !Array.isArray(task.team) ||
        !task.team.includes(task.owner) ||
        !exact(e, fields) ||
        e.name !== invite ||
        !valid(e.call, 256) ||
        calls.has(e.call) ||
        e.version !== calls.size + 1 ||
        e.version > 3 ||
        !time(e.at) ||
        !valid(e.text, 400) ||
        (batch && (!size || replies !== size))
      )
        return null
      batch = e
      calls.add(e.call)
      peers.clear()
      size = replies = 0
      continue
    }
    if (e.type === 'resolution') {
      const item = e.part && parts.get(e.part)
      if (!batch || !size || replies !== size || !item || item.resolution ||
        item.reply?.decision !== 'object' || !exact(e, answerFields) ||
        e.name !== 'resolve_objection' || e.call !== item.sent.call ||
        e.peer !== item.sent.peer || e.version !== item.sent.version ||
        !e.decision || !resolutions(calls.size).includes(e.decision) ||
        !time(e.at) || e.at < item.reply.at || e.at > task.updated || !validArgument(e.text))
        return null
      item.resolution = e
      continue
    }
    if (!sentOrReply(e)) {
      if (batch && e.type === 'sent' && (!size || replies !== size)) return null
      continue
    }
    if (!batch || e.call !== batch.call || e.version !== batch.version || !title(e.part))
      return null
    const current = parts.get(e.part)
    if (e.type === 'sent') {
      if (
        !exact(e, sentFields) ||
        e.at !== batch.at ||
        !time(e.expires) ||
        e.expires !== e.at + inviteTTL ||
        !valid(e.text, 1200) ||
        !id(e.peer) ||
        !task.team.includes(e.peer) ||
        task.owner === e.peer ||
        peers.has(e.peer) ||
        replies ||
        typeof e.batchSize !== 'number' || !Number.isInteger(e.batchSize) ||
        e.batchSize < 1 ||
        e.batchSize > 4 ||
        (size && size !== e.batchSize) ||
        peers.size >= e.batchSize ||
        current?.sent.version === e.version ||
        current?.reply?.outcome === 'done' ||
        (current?.reply?.decision === 'object' && (current.resolution?.decision !== 'reassign' ||
          (e.peer === current.sent.peer && e.text === current.sent.text)))
      )
        return null
      for (const { sent, reply } of parts.values())
        if (reply?.outcome === 'done' && sent.peer === e.peer && sent.text === e.text) return null
      peers.add(e.peer)
      size = e.batchSize
      parts.set(e.part, { sent: e })
      if (parts.size > 4) return null
    } else {
      if (
        !exact(e, e.decision === undefined ? replyFields : decidedFields) ||
        !size ||
        peers.size !== size ||
        !current || current.sent.call !== batch.call ||
        current.sent.peer !== e.peer ||
        current.reply ||
        !time(e.at) ||
        e.at < batch.at ||
        !e.outcome || !outcomes.has(e.outcome) ||
        typeof e.text !== 'string' ||
        !e.text.trim() ||
        (e.decision === 'object'
          ? e.outcome !== 'help' || !validObjection(e.text)
          : e.decision !== undefined && (!decisions.has(e.decision) || e.outcome === 'withheld')) ||
        (e.outcome === 'done' && e.decision !== 'accept')
      )
        return null
      current.reply = e
      replies++
    }
  }
  if (batch && (!size || peers.size !== size)) return null
  return { version: calls.size, call: batch?.call, parts, complete: replies === size }
}

function blockedPart(state: Plan) {
  for (const [part, item] of state.parts) if (!settledPart(item)) return part
}

export function unfinishedInvitations(task: DecisionTask) {
  const current = invitationState(task)
  if (!current) return '邀请记录不完整，请核对分项和回信。'
  const part = blockedPart(current)
  if (part && current.parts.get(part)?.reply?.decision === 'object')
    return '「' + part + '」异议尚未处理完毕，无法交稿。请核对取舍与实际改派。'
  if (part) return '「' + part + '」尚未完成，无法交稿。请核对协作回信，改派或求助。'
}

// Validate the entire chain, including older message types between two
// invitations. A historical employee's current profile can legitimately change.
function validChain(byId: Map<string, WorkTask>, child: WorkTask) {
  const root = byId.get(child.root)
  if (!root || root.parent || !Array.isArray(root.team) || root.root !== root.id) return false
  const owners = new Set<string>()
  for (let t: WorkTask | undefined = child; t; t = t.parent ? byId.get(t.parent) : undefined) {
    const team = t.team
    if (
      t.root !== root.id ||
      t.engine !== 'model' ||
      t.limit !== root.limit ||
      t.source !== root.source ||
      !Array.isArray(t.team) ||
      t.team.length !== root.team.length ||
      !root.team.every((member, i)  => team[i] === member) ||
      !root.team.includes(t.owner) ||
      owners.size > 4 ||
      owners.has(t.owner)
    )
      return false
    if (t === root) return true
    owners.add(t.owner)
  }
  return false
}

function matches(request: HistoryEntry, parent: WorkTask, child: WorkTask) {
  const first = child.history[0]
  return (
    child.owner === request.peer &&
    child.parent === parent.id &&
    typeof request.part === 'string' &&
    child.goal === invitationGoal(parent.owner, request.part, request.text) &&
    child.created === request.at &&
    exact(first, receivedFields) &&
    first.peer === parent.owner &&
    first.call === request.call &&
    first.part === request.part &&
    first.version === request.version &&
    first.text === request.text &&
    first.at === request.at &&
    first.expires === request.expires
  )
}

// An unanswered invitation can fail, stop or need reconciliation. It cannot
// invoke another tool, access the source, re-delegate or become a delivery.
const terminalEvents = new Set(['help', 'stopped', 'uncertain', 'resolved'])
export function validInvitationReply(task: DecisionTask) {
  const first = task?.history?.[0]
  if (first?.type !== 'received' || first.name !== invite || !time(first.expires)) return false
  let objection: HistoryEntry | undefined
  let answer: HistoryEntry | undefined,
    closed = false
  for (let i = 1; i < task.history.length; i++) {
    const e = task.history[i]
    if (!e) return false
    if (objection) {
      if (!((e.type === 'tool' && e.name === 'raise_objection' && task.history[i - 1] === objection) ||
        (e.type === 'help' && e.text === objection.text && i === task.history.length - 1))) return false
    } else if (e.type === 'objection') {
      if (!answer || answer.decision !== 'accept' || closed ||
        !exact(e, link) || e.name !== 'raise_objection' || !validObjection(e.text) ||
        e.peer !== first.peer || e.part !== first.part || e.call !== first.call ||
        e.version !== first.version || !time(e.at) || e.at < answer.at || e.at > task.updated ||
        task.phase !== 'help' || task.result !== e.text) return false
      objection = e
    } else if (e.type === 'answer') {
      if (
        answer ||
        closed ||
        !exact(e, answerFields) ||
        e.name !== respond ||
        e.peer !== first.peer ||
        e.part !== first.part ||
        e.call !== first.call ||
        e.version !== first.version ||
        !e.decision || !decisions.has(e.decision) ||
        !valid(e.text, 400) ||
        !time(e.at) ||
        e.at < first.at ||
        !(e.at <= task.updated) ||
        (e.decision === 'expired'
          ? e.at < first.expires || e.text !== '协作邀请已超时。'
          : e.at >= first.expires)
      )
        return false
      answer = e
    } else if (e.type === 'tool' && e.name === 'raise_objection') {
      return false
    } else if (!answer) {
      if (terminalEvents.has(e.type)) closed = true
      else if (e.type !== 'error' && e.type !== 'recovery') return false
    } else if (answer.decision === 'accept') {
      if (terminalEvents.has(e.type) || e.type === 'finish') closed = true
    } else if (
      e.type !== 'help' &&
      !(e.type === 'tool' && e.name === respond)
    )
      return false
  }
  if (!answer)
    return (
      ['uncertain', 'help', 'stopped'].includes(task.phase) ||
      (!closed && ['queued', 'thinking'].includes(task.phase))
    )
  return answer.decision === 'accept' || (task.phase === 'help' && task.result === answer.text)
}

function validSender(state: TaskTree, task: WorkTask, branches: Map<string, WorkTask>, superseded?: Set<string>) {
  const current = invitationState(task)
  const closed = task.phase === 'done' || task.history.some((e) => e.type === 'objection')
  if (!current?.version || (closed && blockedPart(current))) return false
  const last = task.history.findLast((e) => e.type === 'sent')
  if (!current.complete && !['waiting', 'stopped'].includes(task.phase)) return false
  if (current.complete && task.phase === 'waiting' && last?.name === invite) return false
  const pending = new Map<string, WorkTask>()
  for (const e of task.history) {
    if (!sentOrReply(e)) continue
    if (!e.part || !e.call) return false
    if (e.type === 'sent') {
      const key = childId(state, task, e.call, e.peer)
      const child = branches.get(key)
      if (!child || !matches(e, task, child)) return false
      if (current.parts.get(e.part)?.sent !== e) superseded?.add(key)
      pending.set(e.part, child)
      branches.delete(key)
    } else {
      const child = pending.get(e.part)
      const active = e.outcome !== 'withheld'
      const answer = child?.history.find((event) => event.type === 'answer')
      const objection = child?.history.find((event) => event.type === 'objection')
      if (
        !child ||
        !ended(child) ||
        (active && e.outcome !== child.phase) ||
        e.decision !== (active ? objection ? 'object' : answer?.decision : undefined) ||
        (objection && e.at < objection.at) ||
        (answer && e.at < answer.at) ||
        e.text !== replyText(child, active)
      )
        return false
      pending.delete(e.part)
    }
  }
  for (const child of pending.values()) {
    if (task.phase === 'stopped' ? !['stopped', 'uncertain'].includes(child.phase) : ended(child))
      return false
  }
  return true
}

// Rebuild forward and reverse links on commit and restart. Only a stopped
// sender may keep a cancelled child without receiving a final reply.
export function validInvitations(state: TaskTree, superseded?: Set<string>) {
  const senders = []
  const branches = new Map<string, WorkTask>()
  for (const task of state.tasks) {
    const first = task.history[0]
    const received = first?.type === 'received' && first.name === invite
    let sender = false
    for (let i = 0; i < task.history.length; i++) {
      const e = task.history[i]
      if (!e) return false
      if (e.type === 'invitation' || e.type === 'resolution' || sentOrReply(e)) sender = true
      if (e.type === 'tool' && e.name === 'resolve_objection' && task.history[i - 1]?.type !== 'resolution')
        return false
      if (e.type === 'received' && e.name === invite && i !== 0) return false
      if (!received && (e.type === 'answer' || e.type === 'objection' ||
        (e.type === 'tool' && (e.name === respond || e.name === 'raise_objection'))))
        return false
    }
    if (received) {
      if (
        !task.parent ||
        Object.hasOwn(task, 'sourceFromRoot') ||
        task.history.some((e) => Object.hasOwn(e, 'readFromRoot')) ||
        !validInvitationReply(task)
      )
        return false
      branches.set(task.id, task)
    }
    if (sender) senders.push(task)
  }
  if (!branches.size) return !senders.length
  const byId = new Map(state.tasks.map((t) => [t.id, t]))
  for (const task of branches.values()) if (!validChain(byId, task)) return false
  for (const task of senders) if (!validSender(state, task, branches, superseded)) return false
  return branches.size === 0
}
