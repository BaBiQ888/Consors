import {
  commandLimits, isRuntimeSource, record, runtimeSources, runtimeVersion, validRequest,
  type RuntimeResponse, type RuntimeSource,
} from '../../../../shared/contracts/agent-runtime.ts'

export function runtimeEntries(value?: string): readonly RuntimeSource[] {
  const setting = value?.trim()
  if (!setting) return runtimeSources
  if (setting === 'legacy') return []
  const selected = setting.split(',').map((source) => source.trim())
  if (new Set(selected).size !== selected.length || !selected.every(isRuntimeSource))
    throw Error('CONSORS_RUNTIME_ENTRIES 只接受 duty、harness、两者以逗号分隔或 legacy。')
  return selected
}

export class CommandError extends Error {
  constructor(readonly status: number, message: string) {
    super(message)
  }
}

export interface CommandService {
  request(data: unknown, signal?: AbortSignal): unknown
}

// The same service handles legacy and v1 commands. Never retry at this boundary.
export class RuntimeController {
  constructor(
    private readonly dutyService: CommandService,
    private readonly employeeService: CommandService,
    private readonly entries: readonly RuntimeSource[],
  ) {}

  readonly duty = (data: unknown) => this.dutyService.request(data)

  readonly harness = (data: unknown, signal?: AbortSignal) => {
    // Only the scheduler may claim an already confirmed scheduled run.
    if (record(data) && data.op === 'submit' && record(data.origin) && data.origin.kind === 'schedule')
      throw new CommandError(400, '请从周期计划确认立即执行，或等待下一次触发。')
    return this.employeeService.request(data, signal)
  }

  readonly agentRuntime = async (input: unknown, signal?: AbortSignal): Promise<RuntimeResponse> => {
    if (!validRequest(input)) throw new CommandError(400, '工作命令格式或版本有误。')
    const { source, command } = input
    if (!this.entries.includes(source)) throw new CommandError(404, '此工作入口未启用。')
    if (Buffer.byteLength(JSON.stringify(command)) > commandLimits[source])
      throw new CommandError(413, '资料太长，请精简后再试。')
    signal?.throwIfAborted()
    const action = source === 'duty' ? command.action : command.op
    const receipt = await this[source](command, signal)
    return { version: runtimeVersion, source, action, receipt }
  }
}

export function runtimeCommands(
  dutyService: CommandService,
  employeeService?: CommandService,
  entries: readonly RuntimeSource[] = runtimeSources,
) {
  if (typeof employeeService?.request !== 'function')
    return { duty: (data: unknown) => dutyService.request(data) }
  const { duty, harness, agentRuntime } = new RuntimeController(dutyService, employeeService, entries)
  return entries.length ? { duty, harness, agentRuntime } : { duty, harness }
}
