import { routeFor } from '../../../providers/model-routes.mjs'
import { hash as digest, rootOf, sessionOf } from '../domain/turns.mjs'

const unsent = (message) => Object.assign(Error(message), { unsent: true })

export function routeBinding(settings, e) {
  if (!settings.model) throw unsent('需要先配置员工模型并核对接收地址。')
  const alias = e.profile.model || settings.model
  const r = routeFor(settings, alias)
  return {
    publicRoute: { owner: e.id, alias, model: r.model, destination: new URL(r.endpoint).origin },
    pin: digest([r.endpoint, r.model, r.key, r.prices]),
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
}) {
  // Release the company snapshot before awaiting the provider. An unchanged
  // indexed version lets transport reuse this check without a second full read.
  function prepare(key, employee, task, verify) {
    const revision = verify && store.revision?.(key)
    const state = store.read(key)
    if (verify && !verify(state)) throw unsent('本单授权已变化，本次请求未发送。')
    const root = rootOf(state, task)
    const preference = sessionOf(state, employee.id)?.preference
    if (preference) employee.profile.system += '\n已确认的跨任务工作偏好\n' + preference
    const grant = root.pins.find((p) => p.owner === employee.id)
    if (!grant || grant.value !== routeBinding(settings, employee).pin)
      throw unsent('模型路由或费用配置已变化，未发送。请重新授权。')
    // An invitation is a separate decision, before material or memory access.
    const memory = task.inviteDeadline ? undefined : checkedMemory(() => readMemory?.({ key, state, task }))
    const experienceText = task.inviteDeadline ? undefined : readExperience?.({ key, root, task })
    // A child decision belongs to the same project/meeting budget as the
    // root. Keep the root order id for deduplication across all its steps.
    const origin = root.origin
    const target = origin?.version && ['chat', 'revision', 'meeting', 'schedule'].includes(origin.kind)
      ? origin.id
      : task.root
    return { revision, pin: grant.value, memory, experienceText, target }
  }
  return async function decide({ key, employee, task, tools, signal, verify, wakeDeadline }) {
    if (task.engine === 'local') return choose({ employee, task, tools, signal })
    const [client, company] = JSON.parse(key)
    let settle, denial, decision
    try {
      const { revision, pin, memory, experienceText, target } = prepare(key, employee, task, verify)
      decision = await choose({
        employee,
        task,
        tools,
        settings,
        experienceText,
        memory: memory?.input,
        signal,
        transport: async (url, options) => {
          signal.throwIfAborted()
          if (settle) throw Error('模型请求已登记。')
          // A codec may take time to prepare a request. Recheck before
          // registering usage or sending any approved title or observation.
          const changed = !revision || revision !== store.revision(key)
          if ((verify && changed && !verify()) || pin !== routeBinding(settings, employee).pin)
            throw unsent('员工授权、工作单或模型配置已变化，本次请求未发送。')
          if (wakeDeadline !== undefined && Date.now() >= wakeDeadline)
            throw unsent('等待事件已超时，未发送本轮请求。')
          if (task.inviteDeadline && Date.now() >= task.inviteDeadline)
            throw unsent('协作邀请已超时。')
          if (memory) checkedMemory(memory.verify)
          try {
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
            denial = e?.name === 'DutyError' ? e.message : '无法登记预算，未发送本次请求。'
            throw unsent(denial)
          }
          try {
            return await transport(url, options)
          } catch {
            throw Error('模型通信中断，待核对。')
          }
        },
      })
    } catch (e) {
      if (!settle)
        throw unsent(denial || (e?.unsent ? e.message : '模型配置或权限无效，未发送本次请求。'))
      // Discard arbitrary errors raised by infrastructure after registration.
      settleOnce(settle, e?.usage, false)
      throw Object.assign(Error('本轮决策未完成。'), { usage: e?.usage })
    }
    settleOnce(settle, decision.usage, true)
    return decision
  }
}
function checkedMemory(read) {
  try {
    return read()
  } catch {
    throw unsent('长期记忆不可用或已变化，本轮未发送。请重新核对授权。')
  }
}
function settleOnce(settle, usage, success) {
  try {
    settle(usage, success)
  } catch {
    throw Error('模型账本写入异常，请核对回执。')
  }
}
