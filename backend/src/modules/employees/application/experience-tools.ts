import type { DecisionTask, HistoryEntry, ToolCall, ToolDefinition, WorkTask } from '../domain/types.ts'
import { isExperienceText, validateExperienceText } from '../domain/experience.ts'
import { check, exact, id, validateToolArguments } from '../domain/schema.ts'
import { treeTurnLimit } from '../domain/turns.ts'

const propose = 'propose_experience'
const recall = 'recall_experience'
const proposed = '已提出工作方法，等待用户确认，尚未生效。'
const recalled = '已读取本单授权的个人工作方法。'

export const isExperienceTool = (name: unknown) => name === propose || name === recall

const success = (event: HistoryEntry, name: string) => event.type === 'tool' && event.name === name
const receipt = (event: HistoryEntry) =>
  success(event, recall) && id(event.call) && exact(event.args, []) && event.text === recalled

export const hasRecalledExperience = (task: DecisionTask) => task.engine === 'model' && task.history.some(receipt)

// queued precedes consume(). The same decision is already charged during
// dispatch and when the scheduler rechecks the tool after execution.
export function experienceTools(task: WorkTask, allowed: boolean, remaining?: number): ToolDefinition[] {
  if (
    task.engine !== 'model' ||
    !['queued', 'thinking', 'running'].includes(task.phase) ||
    !Number.isSafeInteger(task.limit) ||
    !Number.isSafeInteger(task.attempts) ||
    task.attempts < 0 ||
    treeTurnLimit(task.limit) - task.attempts - (task.phase === 'queued' ? 1 : 0) < 1 ||
    (remaining !== undefined && (!Number.isSafeInteger(remaining) || remaining < 1))
  )
    return []
  const tools: ToolDefinition[] = []
  if (!task.history.some((e) => success(e, propose))) {
    tools.push({
      kind: 'builtin',
      name: propose,
      description:
        '本次工作产生可复用方法时，可提议一条个人经验，等待用户确认。只写通用做法，省略隐私、原文、凭据和个案事实。每任务一次。',
      parameters: {
        type: 'object',
        properties: {
          text: { type: 'string', minLength: 1, maxLength: 240, description: '单行工作方法' },
        },
        required: ['text'],
        additionalProperties: false,
      },
    })
  }
  if (allowed === true && !task.history.some((e) => success(e, recall))) {
    tools.push({
      kind: 'builtin',
      name: recall,
      description: '按需读取本单授权给本人的一条已确认工作方法，供核对参考。每任务一次。',
      parameters: { type: 'object', properties: {}, additionalProperties: false },
    })
  }
  return tools
}

export function executeExperience(task: WorkTask, call: ToolCall, allowed: boolean, remaining?: number) {
  const tool = experienceTools(task, allowed, remaining).find((t) => t.name === call?.name)
  check(tool, '当前任务无法使用此经验工具。')
  validateToolArguments(tool, call.args)
  if (tool.name === recall) return recalled
  validateExperienceText(call.args.text)
  return proposed
}

// Called only for the user-role projection. Never echo proposal arguments,
// source identifiers or arbitrary persisted text as an authorized method.
export function experienceObservation(event: HistoryEntry, experienceText?: string) {
  if (receipt(event))
    return isExperienceText(experienceText)
      ? experienceText
      : '本轮未提供该经验，请依据当前材料继续。'
  if (success(event, propose) && event.text === proposed) return proposed
  return '本次经验工具没有可用结果。'
}
