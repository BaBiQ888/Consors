import type { WorkState, WorkTask } from '../domain/types.ts'
import { createHash } from 'node:crypto'

// Reconstruct links from immutable identifiers. Restoring an old invitation
// must not depend on current display names or profile configuration.
export function childId(state: Pick<WorkState, 'company'>, parent: Pick<WorkTask, 'id'>, callId: string, peer?: string) {
  // Existing single-recipient requests keep their original IDs across upgrades.
  const parts = [state.company, parent.id, callId]
  if (peer !== undefined) parts.push(peer)
  return 'msg_' + createHash('sha256').update(JSON.stringify(parts)).digest('hex').slice(0, 32)
}

export function invitationGoal(peer: string, part: string, text: string) {
  return peer + ' 邀请你协作「' + part + '」。请先回应邀请。\n' + text
}

export function replyText(task: WorkTask, active: boolean) {
  if (!active) return '成员权限已变化，未转交回复内容。'
  // These replies have their own decision. Their help phase prevents
  // delivery, but a declined invitation is not a request for assistance.
  if (task.phase === 'help' && task.history?.[0]?.name === 'invite_work') {
    if (task.history.some((e) => e.type === 'objection')) return task.result
    const answer = task.history.find((e) => e.type === 'answer')
    if (['decline', 'counter', 'expired'].includes(answer?.decision ?? '')) return task.result
  }
  const prefix =
    task.phase === 'help' ? '同事需要帮助。' : task.phase === 'stopped' ? '同事已停止任务。' : ''
  return prefix + task.result
}
