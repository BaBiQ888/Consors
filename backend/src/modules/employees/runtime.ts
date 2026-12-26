import type { WorkState, WorkTask, ToolCall, ToolDefinition, Employee, Grant } from './domain/types.ts'
import { sandboxConnector } from '../../../../shared/contracts/sandbox.ts'
import type { EmployeeKernel, Sessions, ToolProvider } from './application/ports.ts'
import type { Transport, DecisionModelAdapter, ModelSettings, DutyPort } from './model-ports.ts'
import type { EmployeeStore } from './application/employee-store.ts'

// One protected local endpoint for employee work. Models never receive the ledger,
// grant documents, client identifier, or another assignment's transcript.
import { validAgent, type Profile } from '../../generated/worker.js'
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
import { knowledgeProvider, readKnowledge } from './application/knowledge-tools.ts'
import { knowledgeOperator } from '../knowledge/application/operator.ts'
import { knowledgeAdmin, knowledgeReader } from '../knowledge/adapters/sqlite.ts'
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

// Domain rules may not import the generated worker, so they keep their own copy
// of the profile shape. Type checking fails here if the two copies drift apart.
type SameShape<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false
export const profileShapeMatches: SameShape<Profile, Employee['profile']> = true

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

const checkGrants: (items: unknown, members: Employee[]) => asserts items is Grant[] = validateGrants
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
  function eligible(grant: Grant) {
    if (grant.kind !== 'mcp' || grant.item.connector !== sandboxConnector) return true
    try {
      mcpBinding(grant.item, env)
      return true
    } catch {
      return false
    }
  }
  const view = (s: WorkState, t: WorkTask) =>
    ({ ...s, grants: rootOf(s, t)?.grants?.filter(eligible) ?? [] })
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
  const library = env.CONSORS_KNOWLEDGE_DB ? knowledgeReader(env.CONSORS_KNOWLEDGE_DB) : undefined
  const directory = toolDirectory([
    ...(library ? [knowledgeProvider(library)] : []),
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
    return hash([value, mcpBinding(grant.item, env, call.args)])
  }
  const decide = budgetedDecision({
    store,
    settings,
    duty,
    transport,
    choose: (input) => decideTurn({ ...input, modelAdapter }),
    readExperience: (input) => readExperience(store.experience, input),
    readMemory: (input) => readMemory(store.memory, input),
    readKnowledge: library && ((input) => readKnowledge(library, input)),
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
    knowledgeAdmin: env.CONSORS_KNOWLEDGE_DB
      ? knowledgeOperator(knowledgeAdmin(env.CONSORS_KNOWLEDGE_DB), env.CONSORS_KNOWLEDGE_ADMIN_TOKEN)
      : undefined,
    readStatus: workStatusReader(store, duty, correlate),
    restrictSchedules: duty?.restrictSchedules,
    store,
    sessions,
    runtime,
    available: () => !closed && !failed,
    policy: {
      validAgent,
      validateGrants(items: unknown, members: Employee[]): asserts items is Grant[] {
        checkGrants(items, members)
        if (!items.every(eligible)) throw Error('请先由管理员启用员工沙箱并核对工具版本和允许站点。')
      },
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
