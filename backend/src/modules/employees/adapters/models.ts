import { record } from '../../../../../shared/contracts/agent-runtime.ts'
import type { Decision, DecisionTask, Employee, Usage } from '../domain/types.ts'
import type {
  BudgetedDecisionInput, DecisionDependencies, DutyPort, ModelSettings,
} from '../model-ports.ts'
import { routeFor } from '../../../providers/model-routes.ts'
import { connectionIssue } from '../../../providers/response.ts'
import { hash as digest, rootOf, sessionOf } from '../domain/turns.ts'

type Settle = ReturnType<DutyPort['beginTurn']>
const unsent = (message: string) => Object.assign(Error(message), { unsent: true })

export function routeBinding(settings: ModelSettings, e: Employee) {
  if (!settings.model) throw unsent('需要先配置员工模型并核对接收地址。')
  const alias = e.profile.model || settings.model
  const r = routeFor(settings, alias)
  return {
    publicRoute: { owner: e.id, alias, model: r.model, destination: new URL(r.endpoint).origin },
    pin: digest([r.endpoint, r.model, r.key, r.prices, ...(r.protocol ? [r.protocol] : [])]),
  }
}

// The budget entry is created on the last local boundary before transport.
// Once registered, only the local ledger determines whether a request was
// sent. Never propagate an upstream "unsent" flag or call settlement twice.
export function budgetedDecision({
  store,
  settings,
  duty,
  transport,
  choose,
  readExperience,
  readMemory,
  readKnowledge,
}: DecisionDependencies) {
  // Release the company snapshot before awaiting the provider. An unchanged
  // indexed version lets transport reuse this check without a second full read.
  function prepare(
    key: string, employee: Employee, task: DecisionTask, verify: BudgetedDecisionInput['verify'],
  ) {
    const revision = verify && store.revision?.(key)
    const state = store.read(key)
    if (!state || (verify && !verify(state))) throw unsent('本单授权已变化，本次请求未发送。')
    const root = rootOf(state, task)
    const preference = sessionOf(state, employee.id)?.preference
    if (preference) employee.profile.system += '\n已确认的跨任务工作偏好\n' + preference
    if (!root) throw unsent('本单授权已变化，本次请求未发送。')
    const grant = root.pins?.find((p) => p.owner === employee.id)
    if (!grant || grant.value !== routeBinding(settings, employee).pin)
      throw unsent('模型路由或费用配置已变化，未发送。请重新授权。')
    // An invitation is a separate decision, before material or memory access.
    const memory = task.inviteDeadline
      ? undefined
      : checkedMemory(() => readMemory?.({ key, state, task }))
    const experienceText = task.inviteDeadline ? undefined : readExperience?.({ key, root, task })
    // A child decision belongs to the same project/meeting budget as the
    // root. Keep the root order id for deduplication across all its steps.
    const origin = root.origin
    const target = origin?.version && ['chat', 'revision', 'meeting', 'schedule'].includes(origin.kind)
      ? origin.id
      : task.root
    const knowledge = task.inviteDeadline ? undefined : readKnowledge?.({ key, state, task })
    return { revision, pin: grant.value, memory, knowledge, experienceText, target }
  }
  return async function decide({
    key, employee, task, tools, signal, verify, wakeDeadline,
  }: BudgetedDecisionInput) {
    if (task.engine === 'local') return choose({ employee, task, tools, signal })
    const scope: unknown = JSON.parse(key)
    if (!Array.isArray(scope) || typeof scope[0] !== 'string' || typeof scope[1] !== 'string')
      throw unsent('员工授权或公司无效，本次请求未发送。')
    const client: string = scope[0]
    const company: string = scope[1]
    let settle: Settle | undefined
    let denial: string | undefined
    let connection: ReturnType<typeof connectionIssue>
    let decision: Decision
    try {
      const { revision, pin, memory, knowledge, experienceText, target } = prepare(key, employee, task, verify)
      decision = await choose({
        employee,
        task,
        tools,
        settings,
        experienceText,
        memory: memory?.input,
        knowledge: knowledge?.input,
        signal,
        transport: async (url, options) => {
          signal.throwIfAborted()
          if (settle) throw Error('模型请求已登记。')
          // A codec may take time to prepare a request. Recheck before
          // registering usage or sending any approved title or observation.
          const changed = !revision || revision !== store.revision?.(key)
          if ((verify && changed && !verify()) || pin !== routeBinding(settings, employee).pin)
            throw unsent('员工授权、工作单或模型配置已变化，本次请求未发送。')
          if (wakeDeadline !== undefined && Date.now() >= wakeDeadline)
            throw unsent('等待事件已超时，未发送本轮请求。')
          if (task.inviteDeadline && Date.now() >= task.inviteDeadline)
            throw unsent('协作邀请已超时。')
          if (memory) checkedMemory(memory.verify)
          try {
            knowledge?.verify()
          } catch {
            throw unsent('知识库或授权已变化，本轮未发送。请重新核对出处。')
          }
          try {
            if (!duty || !task.pending || typeof options.body !== 'string') throw Error()
            const register = duty.beginTurn({
              client,
              company,
              root: task.root,
              target,
              owner: task.owner,
              call: task.pending.id,
              alias: employee.profile.model || settings.model,
              bytes: Buffer.byteLength(options.body),
            })
            if (typeof register !== 'function') throw Error()
            settle = register
          } catch (e) {
            denial = record(e) && e.name === 'DutyError' && typeof e.message === 'string'
              ? e.message
              : '无法登记预算，未发送本次请求。'
            throw unsent(denial)
          }
          try {
            return await transport(url, options)
          } catch (error) {
            connection = connectionIssue(error)
            throw Error('模型通信中断，待核对。')
          }
        },
      })
      // An in-flight request cannot be recalled. Do not dispatch its
      // dependent decision after a simultaneous document revocation.
      try {
        knowledge?.verify()
      } catch {
        throw Object.assign(Error('知识授权已变化。'), { usage: decision.usage })
      }
    } catch (e) {
      if (!settle) {
        const message = record(e) && e.unsent && typeof e.message === 'string'
          ? e.message
          : '模型配置或权限无效，未发送本次请求。'
        throw unsent(denial || message)
      }
      // Discard arbitrary errors raised by infrastructure after registration.
      const usage = record(e) && metered(e.usage) ? e.usage : undefined
      settleOnce(settle, usage, false)
      throw Object.assign(Error('本轮决策未完成。'), { usage, connection })
    }
    settleOnce(settle, decision.usage, true)
    return decision
  }
}
function metered(value: unknown): value is Usage {
  return record(value) &&
    (value.input === null || typeof value.input === 'number') &&
    (value.output === null || typeof value.output === 'number')
}
function checkedMemory<T>(read: () => T) {
  try {
    return read()
  } catch {
    throw unsent('长期记忆不可用或已变化，本轮未发送。请重新核对授权。')
  }
}
function settleOnce(settle: Settle | undefined, usage: Usage | undefined, success: boolean) {
  try {
    if (!settle) throw Error()
    settle(usage, success)
  } catch {
    throw Error('模型账本写入异常，请核对回执。')
  }
}
