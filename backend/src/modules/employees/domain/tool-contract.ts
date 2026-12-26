import type { ToolContract, ToolDefinition, ToolFamily } from './types.ts'
import { check, id, mcpSchema, object, text, validateToolArguments, withinArgumentBudget } from './schema.ts'

// Adapter exceptions can contain credentials, request data or remote text.
// Only these codes and platform-owned messages may cross the directory.
const errors = {
  TOOL_CONFLICT: '工具名称冲突，请核对工具目录。',
  TOOL_INVALID: '工具定义无效，请检查版本、类型及参数说明。',
  TOOL_LIMIT: '工具目录超限，请缩小本单的授权范围。',
  TOOL_UNAVAILABLE: '工具已不可用，请重新核对本单授权与版本。',
  TOOL_ARGUMENTS: '工具参数无效，请核对当前参数定义。',
  TOOL_APPROVAL: '请先核对并确认本次外部调用。',
  TOOL_OUTPUT: '工具未返回可用结果。',
  TOOL_ABORTED: '工具调用已中断。',
  TOOL_FAILED: '工具执行失败，请核对调用结果。',
}

type ToolErrorCode = keyof typeof errors
const known = (code: unknown): code is ToolErrorCode =>
  typeof code === 'string' && Object.hasOwn(errors, code)
export function toolErrorCode(error: unknown): ToolErrorCode {
  const code = error && typeof error === 'object' && 'code' in error ? error.code : undefined
  return known(code) ? code : 'TOOL_FAILED'
}

export const toolError = (code: ToolErrorCode) => Object.assign(Error(errors[code]), { code })

const kinds = new Set(['builtin', 'plugin', 'skill', 'mcp', 'team'])
const builtins = new Set(['builtin', 'memory', 'experience', 'rework'])
const reserved = new Set(['finish', 'help', 'unavailable'])
const noArgs = { type: 'object', properties: {}, required: [], additionalProperties: false }

export function validToolVersion(version: unknown): version is string {
  return typeof version === 'string' && /^[A-Za-z0-9][A-Za-z0-9.+_-]{0,63}$/.test(version)
}

export function toolRisk(family: string, name: string): ToolContract['risk'] {
  if (family === 'mcp') return 'external'
  if (family === 'skill') return 'guidance'
  if (family === 'team' && !['list_employees', 'inspect_team'].includes(name))
    return 'collaboration'
  if (family === 'experience' && name === 'propose_experience') return 'collaboration'
  return 'read'
}

// The platform derives policy. Never spread an extension's own contract,
// callback, examples or other private adapter fields into the public entry.
export function describeTool(
  raw: Partial<ToolDefinition>,
  family: ToolFamily | undefined = raw?.kind,
): ToolDefinition & { contract: ToolContract } {
  const { name, kind, version = '1' } = raw ?? {}
  if (
    !object(raw) ||
    !id(name) ||
    reserved.has(name) ||
    !kind || !family || !kinds.has(kind) ||
    !(kind === 'builtin' ? builtins.has(family) : kind === family) ||
    !validToolVersion(version)
  )
    throw toolError('TOOL_INVALID')
  // Legacy platform lookups with no schema remain zero-argument operations.
  const minimal = kind === 'builtin' && raw.description === undefined && raw.parameters === undefined
  const description = minimal ? name : raw.description
  if (!text(description, 1024)) throw toolError('TOOL_INVALID')
  let schema: string
  try {
    schema = JSON.stringify(minimal ? noArgs : raw.parameters)
  } catch {
    throw toolError('TOOL_INVALID')
  }
  if (schema?.length > 6000) throw toolError('TOOL_LIMIT')
  let parameters: ReturnType<typeof mcpSchema>
  try {
    // Parse into a detached tree. A provider may reuse and edit its schema
    // on the next turn, but cannot change a decision already in progress.
    parameters = mcpSchema({ schema })
  } catch {
    throw toolError('TOOL_INVALID')
  }
  if (
    kind === 'skill' &&
    (parameters.additionalProperties !== false || Object.keys(parameters.properties ?? {}).length)
  )
    throw toolError('TOOL_INVALID')
  const risk = toolRisk(family, name)
  const approval = risk === 'external' ? 'each' : 'none'
  return { name, kind, description, parameters, contract: { family, version, risk, approval } }
}

export function checkToolCall(
  tool: ToolDefinition & { contract: ToolContract },
  args: unknown,
  approved?: boolean,
) {
  if (tool.contract.approval === 'each' && approved !== true) throw toolError('TOOL_APPROVAL')
  try {
    // Team actions check their own nested work versions, peers and receipts
    // against the staged tree before making any changes.
    if (tool.kind === 'team') check(object(args) && withinArgumentBudget(args))
    else validateToolArguments(tool, args)
  } catch {
    throw toolError('TOOL_ARGUMENTS')
  }
}

const outputLimit = 30000
const truncated = '…〔工具结果已截断〕'

export function toolOutput(raw: unknown, team: boolean, onTruncate?: () => void) {
  if (typeof raw !== 'string') throw toolError('TOOL_OUTPUT')
  let value = raw
  const clipped = value.length > outputLimit
  // A partial roster is not valid JSON. Fail the staged interaction instead.
  if (clipped && team) throw toolError('TOOL_OUTPUT')
  if (clipped) {
    let end = outputLimit - truncated.length
    if (value.charCodeAt(end - 1) >= 0xd800 && value.charCodeAt(end - 1) <= 0xdbff) end--
    value = value.slice(0, end)
  }
  if (!value.trim() || !value.isWellFormed() || value.includes('\0')) throw toolError('TOOL_OUTPUT')
  if (!clipped) return value
  onTruncate?.()
  return value + truncated
}
