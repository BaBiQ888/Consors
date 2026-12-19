import type { ToolCall, ToolDefinition, WorkState, WorkTask } from '../domain/types.ts'
import { check, exact } from '../domain/schema.ts'
import { enabled } from '../domain/turns.ts'
import { acceptedInvite, checkOriginalInvitation, isInvitation } from './invitations.ts'
import { invitationState, resolutions, unfinishedInvitations, validArgument, validInvitationReply } from './invitation-journal.ts'
import { childId } from './message-links.ts'

// No global vote or mandatory round. These actions only exist on the two
// ends of a live invitation, within the existing team and decision budget.
export function dissentTools(task: WorkTask): ToolDefinition[] {
  if (task.engine !== 'model') return []
  const tools: ToolDefinition[] = []
  const first = task.history[0]
  const current = invitationState(task)
  // A nested sender cannot turn unfinished downstream work into a single
  // objection that the next manager could dismiss as fully handled.
  if (first && acceptedInvite(task) && current && !unfinishedInvitations(task)) {
    tools.push({
      kind: 'team',
      name: 'raise_objection',
      description: '对已接受的邀请提出异议，写明争议和依据，各限一行。结束本项并交发起人判断，不算交付。',
      parameters: {
        type: 'object',
        properties: {
          version: { type: 'integer', enum: [first.version] },
          text: { type: 'string', minLength: 1, maxLength: 400 },
          evidence: { type: 'string', minLength: 1, maxLength: 400 },
        },
        required: ['version', 'text', 'evidence'],
        additionalProperties: false,
      },
    })
  }
  if (!current?.complete) return tools
  const open = [...current.parts.values()].filter((p) => p.reply?.decision === 'object' && !p.resolution)
  if (open.length) tools.push({
    kind: 'team',
    name: 'resolve_objection',
    description: '按原分项、版本和提出人处理异议。单行说明依据，采纳 adopt 或保留异议 overrule 后自行负责。选择 reassign 仍须实际改派。',
    parameters: {
      type: 'object',
      properties: {
        version: { type: 'integer', enum: [...new Set(open.map((p) => p.sent.version))] },
        part: { type: 'string', enum: open.map((p) => p.sent.part) },
        peer: { type: 'string', enum: [...new Set(open.map((p) => p.sent.peer))] },
        decision: { type: 'string', enum: resolutions(current.version) },
        reason: { type: 'string', minLength: 1, maxLength: 400 },
      },
      required: ['version', 'part', 'peer', 'decision', 'reason'],
      additionalProperties: false,
    },
  })
  return tools
}

export function dissentAction(state: WorkState, task: WorkTask, call: ToolCall, now: number) {
  const { name, args } = call
  const at = Math.max(now, task.updated)
  check(task.engine === 'model' && ['thinking', 'queued'].includes(task.phase) &&
    (!task.pending || task.pending.id === call.id) && Number.isSafeInteger(at) &&
    !task.history.some((e) => e.type === 'tool' && e.call === call.id), '协商已失效。')
  if (name === 'raise_objection') {
    const first = task.history[0]
    check(first && isInvitation(first) && acceptedInvite(task) && !unfinishedInvitations(task) &&
      exact(args, ['version', 'text', 'evidence']) && first.version === args.version &&
      validArgument(args.text) && validArgument(args.evidence), '请按已接受的版本说明异议和依据。')
    checkOriginalInvitation(state, task, first)
    const { call: original, version, part, peer } = first
    task.history.push({
      type: 'objection', name, at, call: original, version, part, peer,
      text: '异议：' + args.text + '\n依据：' + args.evidence,
    })
    task.updated = at
    return '异议和依据已登记。'
  }

  const { part, version, peer, decision, reason } = args
  const current = invitationState(task)
  check(name === 'resolve_objection' && current?.complete &&
    exact(args, ['part', 'version', 'peer', 'decision', 'reason']) &&
    typeof part === 'string' && typeof decision === 'string' &&
    resolutions(current.version).includes(decision) && validArgument(reason),
    '请说明本次取舍及依据。')
  const item = current.parts.get(part)
  const reply = item?.reply
  check(item && !item.resolution && reply?.call && reply.decision === 'object' &&
    reply.version === version && reply.peer === peer && at >= reply.at &&
    enabled(state.employees.find((s) => s.id === peer), task.engine), '分项或异议已变化。')
  const id = childId(state, task, reply.call, reply.peer)
  const child = state.tasks.find((t) => t.id === id)
  check(child && child.root === task.root && child.parent === task.id && child.owner === peer &&
    child.history[0]?.call === reply.call && child.history[0].part === part &&
    child.history[0].version === version && child.history[0].peer === task.owner &&
    child.history.some((e) => e.type === 'objection') && validInvitationReply(child) &&
    child.result === reply.text, '原异议记录已变化。')
  task.history.push({
    type: 'resolution', name, at, call: reply.call, version: reply.version, part,
    peer: reply.peer, decision, text: reason,
  })
  task.updated = at
  return decision === 'reassign' ? '已记录原因，仍须实际调整此分项。' : '已记录取舍，请结合证据继续判断。'
}
