import { record as object } from '../../../../../shared/contracts/agent-runtime.ts'
import type { Decision, ToolDefinition } from './types.ts'

type Entry = Pick<ToolDefinition, 'name' | 'description' | 'parameters' | 'contract'>
const text = (value: unknown, max: number): value is string =>
  typeof value === 'string' &&
  !!value.trim() &&
  value.length <= max &&
  !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u202a-\u202e\u2066-\u2069\ud800-\udfff]/u.test(value)
const tokens = (value: unknown) => (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null)
const invalid = '模型没有返回有效的单步工具调用或交付内容，请核对模型兼容性。'
function terminal(name: string, description: string): Entry {
  return {
    name,
    description,
    parameters: {
      type: 'object',
      properties: { text: { type: 'string', minLength: 1, maxLength: 8000 } },
      required: ['text'],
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
export function catalog(tools: ToolDefinition[]) {
  const entries = [
    ...tools,
    ...(tools.some((tool) => tool.kind === 'team' && tool.name === 'respond_invite')
      ? []
      : [terminal('finish', '交付最终成果，text 为交付正文。')]),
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
  if (typeof value === 'string') return !secret || !value.includes(secret)
  if (depth > 16) return false
  if (typeof value === 'number') return Number.isFinite(value)
  if (value === null || typeof value !== 'object') return true
  const entries: [string, unknown][] = Object.entries(value)
  return entries.every(
    ([key, v]) =>
      !['__proto__', 'prototype', 'constructor'].includes(key) &&
      (!secret || !key.includes(secret)) &&
      safeArgs(v, secret, depth + 1),
  )
}

export function interpret(result: unknown, tools: Pick<Entry, 'name'>[], key?: string): Decision {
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
  if (key && typeof data?.content === 'string' && data.content.includes(key))
    fail('模型结果含服务凭据，已停止处理。')
  if (data?.kind === 'text' && text(data.content, 8000))
    return { action: 'finish', text: data.content.trim(), usage }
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
  if (name === 'finish' || name === 'help') {
    if (Object.keys(args).length !== 1 || !text(args.text, 8000)) fail()
    return { action: name, text: args.text.trim(), usage }
  }
  return { action: 'tool', name, args, usage }
}
