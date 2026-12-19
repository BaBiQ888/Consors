import type { WorkState, WorkTask, ToolCall } from '../domain/types.ts'
import type { ToolOptions, ToolProvider } from './ports.ts'
import { isDeepStrictEqual } from 'node:util'
import {
  checkToolCall,
  describeTool,
  toolError,
  toolErrorCode,
  toolOutput,
} from '../domain/tool-contract.ts'

export { toolErrorCode }

const capacity = 64

function deferred(value: unknown): value is PromiseLike<unknown> {
  return value != null && (typeof value === 'object' || typeof value === 'function') &&
    'then' in value && typeof value.then === 'function'
}

function synchronous(value: unknown) {
  if (!deferred(value)) return
  // A misconfigured async adapter cannot join a synchronous transaction.
  // Drain a potential rejection without ever accepting the late result.
  Promise.resolve(value).catch(() => {})
  throw toolError('TOOL_INVALID')
}

// Trusted platform adapters only. External plugins register descriptions and
// data via M69. They never receive this state or an executable callback.
export function toolDirectory(providers: ToolProvider[]) {
  if (!Array.isArray(providers)) throw toolError('TOOL_INVALID')
  if (providers.length > capacity) throw toolError('TOOL_LIMIT')
  const registered = [...providers]
  if (registered.some((p) => typeof p?.list !== 'function')) throw toolError('TOOL_INVALID')

  function resolve(state: WorkState, task: WorkTask) {
    const entries = new Map<string, { provider: ToolProvider; tool: ReturnType<typeof describeTool> }>()
    for (const provider of registered) {
      let items: ReturnType<ToolProvider['list']>
      try {
        items = provider.list(state, task)
      } catch {
        throw toolError('TOOL_UNAVAILABLE')
      }
      synchronous(items)
      if (!Array.isArray(items)) throw toolError('TOOL_INVALID')
      if (entries.size + items.length > capacity) throw toolError('TOOL_LIMIT')
      for (const item of items) {
        const tool = describeTool(item, provider.family)
        if (entries.has(tool.name)) throw toolError('TOOL_CONFLICT')
        const method = tool.kind === 'team' ? 'interact' : 'execute'
        if (typeof provider[method] !== 'function') throw toolError('TOOL_INVALID')
        entries.set(tool.name, { provider, tool })
      }
    }
    return entries
  }

  function invoke(method: 'interact', state: WorkState, task: WorkTask, call: ToolCall, options?: ToolOptions): string
  function invoke(method: 'execute', state: WorkState, task: WorkTask, call: ToolCall, options?: ToolOptions): string | Promise<string>
  function invoke(
    method: 'interact' | 'execute', state: WorkState, task: WorkTask, call: ToolCall, options: ToolOptions = {},
  ) {
    const { signal, expected, approved, onTruncate } = options
    if (signal?.aborted) throw toolError('TOOL_ABORTED')
    const entry = resolve(state, task).get(call?.name)
    const team = method === 'interact'
    if (
      !entry ||
      team !== (entry.tool.kind === 'team') ||
      (expected !== undefined && !isDeepStrictEqual(entry.tool, expected))
    )
      throw toolError('TOOL_UNAVAILABLE')
    checkToolCall(entry.tool, call.args, approved)
    const result = (value: unknown) => {
      if (signal?.aborted) throw toolError('TOOL_ABORTED')
      return toolOutput(value, team, onTruncate)
    }
    const failure = (error: unknown): never => {
      throw toolError(signal?.aborted ? 'TOOL_ABORTED' : toolErrorCode(error))
    }
    let value: unknown
    try {
      const run = entry.provider[method]
      if (!run) throw toolError('TOOL_INVALID')
      value = run.call(entry.provider, state, task, call, options)
    } catch (error) {
      return failure(error)
    }
    // The scheduler commits the staged team tree in the same synchronous turn.
    if (team) synchronous(value)
    return deferred(value) ? Promise.resolve(value).then(result, failure) : result(value)
  }

  return {
    list: (state: WorkState, task: WorkTask) => Array.from(resolve(state, task).values(), (entry) => entry.tool),
    execute: (state: WorkState, task: WorkTask, call: ToolCall, options?: ToolOptions) => invoke('execute', state, task, call, options),
    interact: (state: WorkState, task: WorkTask, call: ToolCall, options?: ToolOptions) => invoke('interact', state, task, call, options),
  }
}
