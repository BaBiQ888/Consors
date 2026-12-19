import type { WorkState, WorkTask, ToolCall, ToolDefinition } from '../domain/types.ts'
import { isDeepStrictEqual } from 'node:util'
import { exact, id, text } from '../domain/schema.ts'
import { toolError } from '../domain/tool-contract.ts'
import { find, granted, withinBudget } from '../domain/turns.ts'
import { unfinishedInvitations } from './invitation-journal.ts'
import { acceptedInvite, inviteWork } from './invitations.ts'

export const waitForEvent = 'wait_for_event'

function eligible(state: WorkState, task: WorkTask) {
  if (
    task?.engine !== 'model' ||
    !['queued', 'thinking'].includes(task.phase) ||
    find(state, task.id) !== task ||
    !granted(state, task) ||
    task.wake !== undefined ||
    unfinishedInvitations(task)
  ) return false
  const first = task.history[0]
  if (first?.type === 'received' && first.name === inviteWork && !acceptedInvite(task))
    return false
  const count = task.waitCount ?? 0
  // Catalog construction precedes consume(). Dispatch rechecks after the
  // current turn and any concurrent work have spent their shared allowance.
  return Number.isSafeInteger(count) && count >= 0 && count < 3 &&
    withinBudget(state, task, task.phase === 'queued' ? 2 : 1)
}

export function wakeTools(state: WorkState, task: WorkTask): ToolDefinition[] {
  if (!eligible(state, task)) return []
  return [{
    name: waitForEvent,
    kind: 'team',
    description:
      '需要负责人补充新证据时可暂停本项。简述所缺证据，勿填隐私或原文。收到补充后重新判断，超时求助。每项最多等待三次，后续决策仍消耗共享额度。',
    parameters: {
      type: 'object',
      properties: {
        reason: { type: 'string', minLength: 1, maxLength: 240 },
        timeoutSeconds: { type: 'integer', minimum: 30, maximum: 86400 },
      },
      required: ['reason', 'timeoutSeconds'],
      additionalProperties: false,
    },
  }]
}

// Stage a single subscription in the scheduler's copy. Keep pending intact
// for the runtime receipt check. No asynchronous listener or extra session.
export function startWait(state: WorkState, task: WorkTask, call: ToolCall, { now = Date.now() }: { now?: number } = {}) {
  if (
    !eligible(state, task) ||
    task.phase !== 'thinking' ||
    !exact(call, ['id', 'name', 'args']) ||
    !id(call.id) ||
    call.name !== waitForEvent ||
    !isDeepStrictEqual(task.pending, call) ||
    task.history.some((e) => e.call === call.id)
  ) throw toolError('TOOL_UNAVAILABLE')
  const { args } = call
  if (
    !exact(args, ['reason', 'timeoutSeconds']) ||
    !text(args.reason, 240) ||
    typeof args.timeoutSeconds !== 'number' ||
    !Number.isInteger(args.timeoutSeconds) ||
    args.timeoutSeconds < 30 ||
    args.timeoutSeconds > 86400
  ) throw toolError('TOOL_ARGUMENTS')
  const since = Math.max(now, task.updated)
  const expires = since + args.timeoutSeconds * 1000
  if (since < 0 || !Number.isSafeInteger(since) || !Number.isSafeInteger(expires))
    throw toolError('TOOL_UNAVAILABLE')
  task.wake = {
    kind: 'evidence',
    version: call.id,
    revision: 0,
    reason: args.reason,
    since,
    expires,
    quiet: false,
  }
  task.waitCount = (task.waitCount ?? 0) + 1
  task.updated = since
  task.phase = 'listening'
  return '已登记等待负责人补充证据。'
}
