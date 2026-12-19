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
import { pendingInvite } from './application/invitations.mjs'
import { discoveryTools, inspectTeam } from './application/team-discovery.mjs'
import { experienceScope, readExperience } from './application/experience-commands.mjs'
import { experienceTools, executeExperience } from './application/experience-tools.mjs'
import { executeRework, reworkTools } from './application/rework-tools.mjs'
import { executeMemory, memoryTools, readMemory } from './application/memory-tools.mjs'
import { toolDirectory } from './application/tool-directory.mjs'
import { decide71 } from './application/planner.mjs'
import { open72, charge72 } from './application/recovery.mjs'

import { rootOf } from './domain/turns.mjs'
import { workStatusReader } from './application/work-status.mjs'
import { workOrders } from './application/commands.mjs'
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
    { list: (s, t) => tools70(view(s, t), t) },
    { list: (s, t) => discoveryTools(view(s, t), t) },
    { list: reworkTools, execute: executeRework },
    {
      list: memoryTools,
      execute: (s, t, call, { space }) => executeMemory(s, t, call, store.memory, space),
    },
    {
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
    tools: (s, t) =>
      pendingInvite(t)
        ? tools70(view(s, t), t).filter((tool) => tool.name === 'respond_invite')
        : directory.list(s, t),
    validate: validateArgs69,
    reply: reply70,
    charge: charge72,
    interact: (s, t, call) =>
      call.name === 'inspect_team'
        ? inspectTeam(view(s, t), t, call)
        : interact70(view(s, t), t, call),
    execute: directory.execute,
    onError: () => {
      console.error('员工后台写入失败，请先检查磁盘和服务状态。')
      failed = true
      runtime.close()
    },
  })
  for (const key of store.keys()) runtime.kick(key)

  const request = workOrders({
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
        preview: (state, task, call) => preview69(view(state, task), task, call, { env }),
      }),
  })
  return {
    request,
    close() {
      if (closed) return
      closed = true
      runtime.close()
      if (!providedSessions) sessions?.close()
      if (!providedStore) store.close()
    },
  }
}
