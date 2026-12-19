import {
  commandAction,
  commandLimits,
  runtimeSources,
  runtimeVersion,
} from '../../../shared/contracts/agent-runtime.mjs'

export function runtimeEntries(value) {
  const setting = value?.trim()
  if (!setting) return runtimeSources
  if (setting === 'legacy') return []
  const selected = setting.split(',').map((s) => s.trim())
  if (
    new Set(selected).size !== selected.length ||
    selected.some((s) => !runtimeSources.includes(s))
  )
    throw Error('CONSORS_RUNTIME_ENTRIES 只接受 duty、harness、两者以逗号分隔或 legacy。')
  return selected
}

export class CommandError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

// Preserve the native idempotency keys, status cursors and error semantics.
// Transport selection never creates a second scheduler or retries a command.
export function runtimeCommands(duty, harness, entries = runtimeSources) {
  const adapters = { duty: (data) => duty.request(data) }
  if (typeof harness?.request !== 'function') return adapters
  adapters.harness = (data, signal) => {
    // Only the scheduler can claim a paid slot. Neither public transport
    // can label a manual submission as a run of a confirmed plan.
    if (data?.op === 'submit' && data.origin?.kind === 'schedule')
      throw new CommandError(400, '请从周期计划确认试跑或等待下一次执行。')
    return harness.request(data, signal)
  }
  if (!entries.length) return adapters
  return {
    ...adapters,
    async agentRuntime(input, signal) {
      const action = commandAction(input)
      if (!action) throw new CommandError(400, '工作命令格式或版本有误。')
      const { source, command } = input
      if (!entries.includes(source)) throw new CommandError(404, '此工作入口未启用。')
      const limit = commandLimits[source]
      if (Buffer.byteLength(JSON.stringify(command)) > limit)
        throw new CommandError(413, '资料太长，请精简后再试。')
      signal?.throwIfAborted()
      const receipt = await adapters[source](command, signal)
      return { version: runtimeVersion, source, action, receipt }
    },
  }
}
