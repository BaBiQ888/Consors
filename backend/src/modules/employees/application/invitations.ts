import type { DecisionTask, HistoryEntry, ToolCall, ToolDefinition, ToolSchema, WorkState, WorkTask } from '../domain/types.ts'
import type { Invitation, MessageRequest } from '../domain/communication.ts'
import { check, exact, id, text } from '../domain/schema.ts'
import { enabled } from '../domain/turns.ts'
import { childId } from './message-links.ts'
import { invitationState, settledPart, validInvitationReply } from './invitation-journal.ts'
import { planTool } from './plan-work.ts'

export const inviteWork = 'invite_work'
export const respondInvite = 'respond_invite'
const responseTypes = ['accept', 'decline', 'counter']
const field = (s: unknown, n: number): s is string => text(s, n) && !s.includes('\ufffd')
const incoming = (task: DecisionTask) => {
  const first = task.history?.[0]
  if (first?.type === 'received' && first.name === inviteWork) return first
}

export function isInvitation(entry: HistoryEntry): entry is Invitation {
  return typeof entry.version === 'number' && typeof entry.part === 'string' &&
    typeof entry.call === 'string' && typeof entry.peer === 'string' && typeof entry.expires === 'number'
}

export function pendingInvite(task: DecisionTask): Invitation | undefined {
  const first = incoming(task)
  if (!first || task.history.some((e) => e.type === 'answer')) return
  check(isInvitation(first), '邀请记录不完整。')
  return first
}

export function acceptedInvite(task: DecisionTask) {
  return (
    !!incoming(task) &&
    validInvitationReply(task) &&
    task.history.find((e) => e.type === 'answer')?.decision === 'accept'
  )
}

export function responseTool(first: Invitation): ToolDefinition {
  return {
    name: respondInvite,
    kind: 'team',
    description:
      '根据本项要求决定接受、拒绝或提出替代建议。accept 后才可开始工作，decline 和 counter 直接回复发起人。',
    parameters: {
      type: 'object',
      properties: {
        version: { type: 'integer', enum: [first.version] },
        decision: { type: 'string', enum: [...responseTypes] },
        text: { type: 'string', minLength: 1, maxLength: 400, description: '回应理由或替代建议' },
      },
      required: ['version', 'decision', 'text'],
      additionalProperties: false,
    },
  }
}

function canInvite(task: DecisionTask) {
  return task.engine === 'model' && (!incoming(task) || acceptedInvite(task))
}

export function invitationTool(task: DecisionTask, message: ToolSchema): ToolDefinition | undefined {
  if (!canInvite(task)) return
  const current = invitationState(task)
  if (!current?.complete || current.version >= 3) return
  if (
    current.parts.size === 4 &&
    [...current.parts.values()].every(settledPart)
  )
    return
  // Share the shape of a plan request but not its version or lifecycle.
  const { parameters } = planTool(current.version, message)
  check(parameters.properties?.requests)
  parameters.properties.requests.minItems = 1
  return {
    name: inviteWork,
    kind: 'team',
    description:
      '邀请 1 至 4 位不同的可联系同事协作。对方可接受、拒绝或另提建议。首版 base 为 0，后续仅改派未解决分项或新增分项。已完成分项保留，每位同事至少留两轮，另留一轮汇总。',
    parameters,
  }
}

// Normalize against the submitted base, including when an old call is replayed.
// Exact repeats for the same colleague reuse the first part. Two colleagues
// may still be asked the same question for independent verification.
export function inviteRequests(task: DecisionTask, args: Record<string, unknown>) {
  const { base, reason, requests } = args
  check(
    canInvite(task) &&
      exact(args, ['base', 'reason', 'requests']) &&
      typeof base === 'number' && Number.isInteger(base) &&
      base >= 0 &&
      base < 3 &&
      field(reason, 400) &&
      Array.isArray(requests) &&
      requests.length >= 1 &&
      requests.length <= 4,
    '请核对邀请版本、依据和分项数量。',
  )
  const current = invitationState(task)
  check(current, '邀请记录不完整。')
  const done = [...current.parts.values()].filter(
    (p) => typeof p.sent.version === 'number' && p.sent.version <= base && p.reply?.outcome === 'done',
  )
  const names = new Map<string, Required<MessageRequest>>()
  const next: Required<MessageRequest>[] = []
  const entries: unknown[] = requests
  for (const request of entries) {
    check(
      exact(request, ['part', 'to', 'text']) &&
        field(request.part, 48) &&
        request.part.trim() === request.part &&
        !/[\r\n\u0085\u2028\u2029]/u.test(request.part) &&
        id(request.to) &&
        field(request.text, 1200),
      '请核对邀请分项、员工和要求。',
    )
    const { part, to, text: body } = request
    const seen = names.get(part)
    if (seen) {
      check(seen.to === to && seen.text === body, '同一分项的邀请内容冲突。')
      continue
    }
    const validated = { to, text: body, part }
    names.set(part, validated)
    const prior = current.parts.get(part)
    const exists = prior && typeof prior.sent.version === 'number' && prior.sent.version <= base
    const same = done.find((p) => p.sent.peer === to && p.sent.text === body)
    if (same) {
      check(!exists || same === prior, '已有分项不能与其他交付合并。')
      continue
    }
    check(!(exists && prior.reply?.outcome === 'done'), '已完成分项不可覆盖。')
    const other = next.find((r) => r.to === to)
    if (other) {
      check(!exists && other.text === body, '同一位同事每版只可收到一项邀请。')
      continue
    }
    next.push(validated)
  }
  return next
}

export function checkInvitation(task: WorkTask, base: unknown, requests: MessageRequest[]) {
  const current = invitationState(task)
  check(current?.complete && current.version === base, '协作邀请版本已变化或回信尚未收齐。')
  const parts = new Set(current.parts.keys())
  for (const request of requests) {
    check(request.part)
    const item = current.parts.get(request.part)
    if (item?.reply?.decision === 'object')
      check(item.resolution?.decision === 'reassign' &&
        (item.sent.peer !== request.to || item.sent.text !== request.text),
        '请先说明取舍，再变更同一分项的要求或人选。')
    parts.add(request.part)
  }
  check(parts.size <= 4, '每个发起任务最多保留四项邀请。')
}

// The scheduler owns completion and wakeup. Stage only the answering employee's
// observation here, keeping the runtime ticket and its pending id unchanged.
export function answerInvitation(state: WorkState, task: WorkTask, call: ToolCall, now: number) {
  const first = pendingInvite(task)
  const { args } = call
  const at = Math.max(now, task.updated)
  check(
    first &&
      task.engine === 'model' &&
      ['queued', 'thinking'].includes(task.phase) &&
      (!task.pending || task.pending.id === call.id) &&
      task.history.slice(1).every((e) => ['error', 'recovery'].includes(e.type)) &&
      exact(args, ['version', 'decision', 'text']) &&
      args.version === first.version &&
      typeof args.decision === 'string' && responseTypes.includes(args.decision) &&
      field(args.text, 400) &&
      at >= first.at &&
      at < first.expires,
    '邀请已失效或回应无效，请核对当前版本。',
  )
  checkOriginalInvitation(state, task, first)
  task.history.push({
    type: 'answer',
    name: respondInvite,
    call: first.call,
    version: first.version,
    part: first.part,
    peer: first.peer,
    decision: args.decision,
    text: args.text,
    at,
  })
  task.updated = at
  return args.decision === 'accept' ? '已接受邀请，请按本项要求处理。' : '已登记回应。'
}

export function checkOriginalInvitation(state: WorkState, task: WorkTask, first: Invitation) {
  const parent = state.tasks.find((t) => t.id === task.parent)
  const current = parent && invitationState(parent)
  const item = current?.parts.get(first.part)
  const sent = item?.sent
  check(
    parent && current && sent &&
      !item.reply &&
      parent.phase === 'waiting' &&
      parent.owner === first.peer &&
      parent.history.findLast((e) => e.type === 'sent')?.call === first.call &&
      current.call === first.call &&
      sent.call === first.call &&
      sent.peer === task.owner &&
      sent.version === first.version &&
      sent.expires === first.expires &&
      sent.at === first.at &&
      sent.text === first.text &&
      childId(state, parent, first.call, task.owner) === task.id &&
      enabled(
        state.employees.find((p) => p.id === parent.owner),
        task.engine,
      ),
    '发起人、原邀请或分项已变化。',
  )
}
