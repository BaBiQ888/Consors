import { record as object } from '../../../../../shared/contracts/agent-runtime.ts'
import { revealsCredential } from '../../../../../shared/contracts/model-protocols.ts'
import type { Decision, HistoryEntry, ToolDefinition, ToolSchema } from './types.ts'

type Entry = Pick<ToolDefinition, 'name' | 'description' | 'parameters' | 'contract'>
const text = (value: unknown, max: number): value is string =>
  typeof value === 'string' &&
  !!value.trim() &&
  value.length <= max &&
  !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u202a-\u202e\u2066-\u2069\ud800-\udfff]/u.test(value)
const tokens = (value: unknown) => (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null)
const invalid = '模型没有返回有效的单步工具调用或交付内容，请核对模型兼容性。'
const maxTools = 16
function terminal(name: string, description: string, outcomeVersion?: 1): Entry {
  const properties: Record<string, ToolSchema> = {
    text: { type: 'string', minLength: 1, maxLength: 8000 },
  }
  const required = ['text']
  if (name === 'finish') {
    properties.outcome = {
      type: 'string', enum: ['draft', 'tool', 'blocked'],
      description: 'draft 为文字成果（含文稿、答复或复核结论）。仅当本项目标指定了必须使用的工具时用 tool。blocked 表示尚未完成。',
    }
    properties.toolNames = {
      type: 'array', items: { type: 'string', minLength: 1, maxLength: 64 },
      maxItems: maxTools, description: '仅 outcome=tool 时必填。只列本人本项已成功执行且目标指定的函数名。不要填写目录里的候选工具或同事的调用。其余情况省略。',
    }
    if (outcomeVersion) required.push('outcome')
  }
  return {
    name,
    description,
    parameters: {
      type: 'object',
      properties,
      required,
      additionalProperties: false,
    },
  }
}

// Keep the wire schema portable. Only the platform assigns the prefix;
// extension descriptions remain untrusted documentation after it.
const risks = {
  read: '只读',
  guidance: '仅供参考',
  collaboration: '协作或提议',
  external: '外部操作，须逐次审批',
}
export function catalog(tools: ToolDefinition[], outcomeVersion?: 1) {
  const entries = [
    ...tools,
    ...(tools.some((tool) => tool.kind === 'team' && tool.name === 'respond_invite')
      ? []
      : [terminal('finish', '向委托人交付最终成果或答复。文字成果用 outcome=draft，text 填正文。未达成目标时请用 help。', outcomeVersion)]),
    terminal('help', '遇到阻塞，text 为需要负责人补充的具体内容。'),
  ]
  const seen = new Set<string>()
  return entries.map(({ name, description, parameters, contract }) => {
    if (
      typeof name !== 'string' ||
      !/^[A-Za-z0-9_-]{1,64}$/.test(name) ||
      seen.has(name) ||
      !object(parameters) ||
      parameters.type !== 'object' ||
      typeof description !== 'string'
    )
      throw Error('员工工具定义不完整或重名，请核对工具目录。')
    seen.add(name)
    if (contract)
      description = '〔' + risks[contract.risk] + ' · ' + contract.version + '〕' + description
    return { name, description, parameters }
  })
}

function safeArgs(value: unknown, secret: string | undefined, depth = 0): boolean {
  if (typeof value === 'string') return !revealsCredential(value, secret)
  if (depth > 16) return false
  if (typeof value === 'number') return Number.isFinite(value)
  if (value === null || typeof value !== 'object') return true
  const entries: [string, unknown][] = Object.entries(value)
  return entries.every(
    ([key, v]) =>
      !['__proto__', 'prototype', 'constructor'].includes(key) &&
      !revealsCredential(key, secret) &&
      safeArgs(v, secret, depth + 1),
  )
}

export function interpret(
  result: unknown, tools: Pick<Entry, 'name'>[], key?: string, outcomeVersion?: 1,
): Decision {
  const data = object(result) ? result : undefined
  const meter = object(data?.usage) ? data.usage : undefined
  const usage = {
    input: tokens(meter?.input),
    output: tokens(meter?.output),
  }
  function fail(why = invalid): never {
    // An invalid decision with no metering data cannot settle the pending turn.
    if (usage.input === null && usage.output === null)
      throw Error('模型没有返回有效决策或用量回执，请先核账。')
    throw Object.assign(Error(why), { usage })
  }
  if (data?.truncated) fail('本轮输出被截断，未采用不完整的工具调用或稿件。')
  if (typeof data?.content === 'string' && revealsCredential(data.content, key))
    fail('模型结果含服务凭据，已停止处理。')
  const unconfirmed = (message: string): Decision => ({
    action: 'help', text: '员工未确认目标已完成，请核对以下说明。\n' + message.trim(), usage,
  })
  if (data?.kind === 'text' && text(data.content, 8000))
    return outcomeVersion ? unconfirmed(data.content) : { action: 'finish', text: data.content.trim(), usage }
  if (data?.kind !== 'call') fail()
  const { name, arguments: raw } = data
  if (!tools.some((t) => t.name === name)) fail('模型选择了未获授权的工具，已停止本轮。')
  if (typeof name !== 'string' || typeof raw !== 'string' || Buffer.byteLength(raw) > 48000) fail()
  let args: unknown
  try {
    args = JSON.parse(raw)
  } catch {
    fail()
  }
  if (!object(args) || !safeArgs(args, key)) fail()
  if (name === 'help') {
    if (Object.keys(args).length !== 1 || !text(args.text, 8000)) fail()
    return { action: name, text: args.text.trim(), usage }
  }
  if (name === 'finish') {
    const { text: body, outcome, toolNames } = args
    if (!text(body, 8000) || Object.keys(args).some((k) => !['text', 'outcome', 'toolNames'].includes(k)))
      fail()
    if (toolNames !== undefined && (!Array.isArray(toolNames) || toolNames.length > maxTools ||
      toolNames.some((v: unknown) => typeof v !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(v)) ||
      new Set(toolNames).size !== toolNames.length)) fail()
    if (outcome === 'blocked') return { action: 'help', text: body.trim(), usage }
    if (outcome === 'tool') {
      if (!Array.isArray(toolNames) || !toolNames.length) return unconfirmed(body)
      return { action: 'finish', text: body.trim(), toolNames, usage }
    }
    if (outcome !== undefined && outcome !== 'draft') fail()
    if ((outcomeVersion && !outcome) || (Array.isArray(toolNames) && toolNames.length))
      return unconfirmed(body)
    return { action: 'finish', text: body.trim(), usage }
  }
  return { action: 'tool', name, args, usage }
}

// The model may cite a tool, never supply its receipt. Match the latest
// observation for this task only, not a sibling, an approval, or an older
// success superseded by failure. The grant must still be current.
export function deliveryIssue(
  names: string[], history: HistoryEntry[], tools: ToolDefinition[],
) {
  for (const name of names) {
    const current = tools.find((t) => t.name === name)?.contract
    const last = history.findLast((e) =>
      e.name === name && (e.type === 'tool' || e.type === 'error' || e.type === 'approval'))
    if (!current || last?.type !== 'tool' || !last.call || last.audit?.code !== 'OK' ||
      last.audit.truncated || !last.audit.bytes || last.audit.family !== current.family ||
      last.audit.version !== current.version)
      return '本项缺少指定工具的有效执行结果，请核对工具授权和执行记录。'
  }
}
