import type { WorkState, WorkTask, ToolCall, ToolDefinition } from './domain/types.ts'
import type { EmployeeKernel, Sessions, ToolProvider } from './application/ports.ts'
import type { Transport, DecisionModelAdapter, ModelSettings, DutyPort } from './model-ports.ts'
import type { EmployeeStore } from './application/employee-store.ts'

// One protected local endpoint for employee work. Models never receive the ledger,
// grant documents, client identifier, or another assignment's transcript.
import { validAgent } from '../../generated/worker.js'
import { createSessions } from './application/sessions.ts'
import { createEmployeeScheduler } from './application/scheduler.ts'
import {
  executeTool,
  grantedTools,
  validateToolArguments,
  validateGrants,
  previewTool,
  grantedToolName,
} from './tool-runtime.ts'
import { sendMessage, deliverReply, messageTools } from './application/messages.ts'
import { wakeTools, startWait } from './application/wake-tools.ts'
import { pendingInvite } from './application/invitations.ts'
import { discoveryTools, inspectTeam } from './application/team-discovery.ts'
import { experienceScope, readExperience } from './application/experience-commands.ts'
import { experienceTools, executeExperience } from './application/experience-tools.ts'
import { executeRework, reworkTools } from './application/rework-tools.ts'
import { executeMemory, memoryTools, readMemory } from './application/memory-tools.ts'
import { toolDirectory } from './application/tool-directory.ts'
import { decideTurn } from './planner.ts'
import { openEmployeeRepository } from './repository.ts'
import { recordTurnUsage } from './application/recovery-policy.ts'

import { hash, rootOf, signature } from './domain/turns.ts'
import { mcpBinding } from './adapters/mcp.ts'
import { workStatusReader } from './application/work-status.ts'
import { employeeCommands } from './application/commands.ts'
import { board } from './adapters/board.ts'
import { budgetedDecision, routeBinding } from './adapters/models.ts'

export interface HarnessOptions {
  path?: string
  settings: ModelSettings
  duty?: DutyPort
  transport?: Transport
  env?: NodeJS.ProcessEnv
  modelAdapter?: DecisionModelAdapter
  openStore?(path?: string): EmployeeStore
  store?: EmployeeStore
  sessions?: Sessions
  kernel?: EmployeeKernel
  correlate?: Parameters<typeof workStatusReader>[2]
}

const view = (s: WorkState, t: WorkTask) => ({ ...s, grants: rootOf(s, t)?.grants ?? [] })
export function openHarness({
  path,
  settings,
  duty,
  transport = fetch,
  env = process.env,
  modelAdapter,
  openStore = openEmployeeRepository,
  store: providedStore,
  sessions: providedSessions,
  kernel,
  correlate,
}: HarnessOptions) {
  const store = providedStore ?? openStore(path)
  const sessions = providedSessions ?? (store.sessionStore && createSessions(store.sessionStore))
  let closed = false,
    failed = false
  const messages: ToolProvider = {
    list: (s, t) => messageTools(view(s, t), t),
    interact: (s, t, call, { now }) => sendMessage(view(s, t), t, call, now),
  }
  // Before acceptance even registration must not open memory, employee
  // experience, other assignments or extension definitions.
  const incoming = toolDirectory([messages])
  const directory = toolDirectory([
    {
      list: (s, t) => grantedTools(view(s, t), t),
      execute: (s, t, call, opts) =>
        executeTool(view(s, t), t, call, {
          ...opts,
          env,
          transport,
          current: () => {
            const fresh = opts.current?.()
            return fresh && view(fresh, t)
          },
        }),
    },
    messages,
    { list: wakeTools, interact: startWait },
    {
      list: (s, t) => discoveryTools(view(s, t), t),
      interact: (s, t, call) => inspectTeam(view(s, t), t, call),
    },
    { family: 'rework', list: reworkTools, execute: executeRework },
    {
      family: 'memory',
      list: memoryTools,
      execute: (s, t, call, { space }) => executeMemory(s, t, call, store.memory, space),
    },
    {
      family: 'experience',
      list(s, t) {
        if (!store.experience || t.engine !== 'model') return []
        const { allowed, remaining } = experienceScope(s, t)
        return experienceTools(t, allowed, remaining)
      },
      execute(s, t, call) {
        const { allowed, remaining } = experienceScope(s, t)
        return executeExperience(t, call, allowed, remaining)
      },
    },
  ])
  const directoryFor = (task: WorkTask) => pendingInvite(task) ? incoming : directory
  // The connector's credential binding belongs only in the server-side
  // approval signature. It must never reach a model, board or audit record.
  function sign(state: WorkState, task: WorkTask, tool: ToolDefinition, call: ToolCall) {
    const value = signature(state, task, tool, call)
    if (tool.kind !== 'mcp') return value
    const grant = rootOf(state, task)?.grants?.find(
      (g) => g.kind === 'mcp' && g.owners.includes(task.owner) && grantedToolName(g) === tool.name,
    )
    if (grant?.kind !== 'mcp') throw Error('授权已失效。')
    return hash([value, mcpBinding(grant.item, env)])
  }
  const decide = budgetedDecision({
    store,
    settings,
    duty,
    transport,
    choose: (input) => decideTurn({ ...input, modelAdapter }),
    readExperience: (input) => readExperience(store.experience, input),
    readMemory: (input) => readMemory(store.memory, input),
  })
  const runtime = createEmployeeScheduler({
    store,
    sessions,
    kernel,
    decide,
    tools: (s, t) => directoryFor(t).list(s, t),
    sign,
    validate: validateToolArguments,
    reply: deliverReply,
    charge: recordTurnUsage,
    interact: (s, t, call, now, opts) => directoryFor(t).interact(s, t, call, { ...opts, now }),
    execute: directory.execute,
    onError: () => {
      console.error('员工后台写入失败，请先检查磁盘和服务状态。')
      failed = true
      runtime.close()
    },
  })
  for (const key of store.keys()) runtime.kick(key)

  const { request, openWork } = employeeCommands({
    readStatus: workStatusReader(store, duty, correlate),
    restrictSchedules: duty?.restrictSchedules,
    store,
    sessions,
    runtime,
    available: () => !closed && !failed,
    policy: {
      validAgent,
      validateGrants,
      route: (e) => routeBinding(settings, e),
    },
    snapshot: (s, key) =>
      board(s, {
        key,
        toolName: grantedToolName,
        preview(state, task, call) {
          const tool = directoryFor(task).list(state, task).find((t) => t.name === call.name)
          if (tool?.kind !== 'mcp' || sign(state, task, tool, call) !== call.signature)
            throw Error('需要重新授权。')
          return previewTool(view(state, task), task, call, { env })
        },
      }),
  })
  return {
    request,
    openWork,
    close() {
      if (closed) return
      closed = true
      runtime.close()
      if (!providedSessions) sessions?.close()
      if (!providedStore) store.close()
    },
  }
}
