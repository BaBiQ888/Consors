// One protected local endpoint for employee work. Models never receive the ledger,
// grant documents, client identifier, or another assignment's transcript.
import { validAgent } from '../../generated/worker.mjs'
import { createSessions } from './application/sessions.mjs'
import { create68 } from './application/scheduler.mjs'
import {
  execute69,
  tools69,
  validateArgs69,
  validateGrants69,
  preview69,
  toolName69,
} from './application/tools.mjs'
import { interact70, reply70, tools70 } from './application/messages.mjs'
import { wakeTools, startWait } from './application/wake-tools.mjs'
import { pendingInvite } from './application/invitations.mjs'
import { discoveryTools, inspectTeam } from './application/team-discovery.mjs'
import { experienceScope, readExperience } from './application/experience-commands.mjs'
import { experienceTools, executeExperience } from './application/experience-tools.mjs'
import { executeRework, reworkTools } from './application/rework-tools.mjs'
import { executeMemory, memoryTools, readMemory } from './application/memory-tools.mjs'
import { toolDirectory } from './application/tool-directory.mjs'
import { decide71 } from './application/planner.mjs'
import { open72, charge72 } from './application/recovery.mjs'

import { hash, rootOf, signature } from './domain/turns.mjs'
import { mcpBinding } from './adapters/mcp.mjs'
import { workStatusReader } from './application/work-status.mjs'
import { employeeCommands } from './application/commands.mjs'
import { board } from './adapters/board.mjs'
import { budgetedDecision, routeBinding } from './adapters/models.mjs'

const view = (s, t) => ({ ...s, grants: rootOf(s, t)?.grants ?? [] })
export function openHarness({
  path,
  settings,
  duty,
  transport = fetch,
  env = process.env,
  modelAdapter,
  openStore = open72,
  store: providedStore,
  sessions: providedSessions,
  kernel,
}) {
  const store = providedStore ?? openStore(path)
  const sessions = providedSessions ?? (store.sessionStore && createSessions(store.sessionStore))
  let closed = false,
    failed = false
  const messages = {
    list: (s, t) => tools70(view(s, t), t),
    interact: (s, t, call, { now }) => interact70(view(s, t), t, call, now),
  }
  // Before acceptance even registration must not open memory, employee
  // experience, other assignments or extension definitions.
  const incoming = toolDirectory([messages])
  const directory = toolDirectory([
    {
      list: (s, t) => tools69(view(s, t), t),
      execute: (s, t, call, opts) =>
        execute69(view(s, t), t, call, {
          ...opts,
          env,
          transport,
          current: () => {
            const fresh = opts.current()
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
  const directoryFor = (task) => pendingInvite(task) ? incoming : directory
  // The connector's credential binding belongs only in the server-side
  // approval signature. It must never reach a model, board or audit record.
  function sign(state, task, tool, call) {
    const value = signature(state, task, tool, call)
    if (tool.kind !== 'mcp') return value
    const grant = rootOf(state, task)?.grants.find(
      (g) => g.kind === 'mcp' && g.owners.includes(task.owner) && toolName69(g) === tool.name,
    )
    if (!grant) throw Error('授权已失效。')
    return hash([value, mcpBinding(grant.item, env)])
  }
  const decide = budgetedDecision({
    store,
    settings,
    duty,
    transport,
    choose: (input) => decide71({ ...input, modelAdapter }),
    readExperience: (input) => readExperience(store.experience, input),
    readMemory: (input) => readMemory(store.memory, input),
  })
  const runtime = create68({
    store,
    sessions,
    kernel,
    decide,
    tools: (s, t) => directoryFor(t).list(s, t),
    sign,
    validate: validateArgs69,
    reply: reply70,
    charge: charge72,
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
    readStatus: workStatusReader(store, duty),
    restrictSchedules: duty?.restrictSchedules,
    store,
    sessions,
    runtime,
    available: () => !closed && !failed,
    policy: {
      validAgent,
      validateGrants: validateGrants69,
      route: (e) => routeBinding(settings, e),
    },
    snapshot: (s, key) =>
      board(s, {
        key,
        toolName: toolName69,
        preview(state, task, call) {
          const tool = directoryFor(task).list(state, task).find((t) => t.name === call.name)
          if (tool?.kind !== 'mcp' || sign(state, task, tool, call) !== call.signature)
            throw Error('需要重新授权。')
          return preview69(view(state, task), task, call, { env })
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
