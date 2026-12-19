// One decision lane per employee. The durable task stores that lane's current
// work and observations. An outstanding tool never occupies the decision lane.
import { randomUUID } from 'node:crypto'
import { auditTool } from '../domain/tool-audit.mjs'
import { toolErrorCode } from '../domain/tool-contract.mjs'
import { createKernel } from '../../runtime/kernel.mjs'
import {
  hash,
  find,
  current,
  sessionIssue,
  sessionOf,
  granted,
  signature,
  event,
  uncertain,
  consume,
  stopTree,
  selectReady,
} from '../domain/turns.mjs'
import { spaceOf } from './sessions.mjs'
import { wakeClock, wakeReadiness } from './wake-clock.mjs'
import { automaticWake, bindWake, claimWake, validBinding } from './wake-queue.mjs'
import { trackCalls } from './calls.mjs'
import { loopIssue, remainingTurns } from './loop-state.mjs'
import { planWork } from './plan-work.mjs'
import { pendingInvite } from './invitations.mjs'
import { expireInvitation, invitationDeadlines } from './invitation-deadlines.mjs'
import { unfinishedInvitations } from './invitation-journal.mjs'
import { unfinishedPlan } from './plan-journal.mjs'
import { recallMemory } from './memory-tools.mjs'
import { reworkContext } from './rework-tools.mjs'
const changed = '员工、权限或授权资料已变化，请重新核对。'
const invalid = '工具未授权、已变化或参数无效。请查看当前目录，调整方案或请求帮助。'
const validText = (s) =>
  typeof s === 'string' && !!s.trim() && s.length <= 30000 && !s.includes('\0')

export function create68({
  store,
  sessions,
  kernel = createKernel(sessions),
  decide,
  tools,
  execute,
  interact,
  reply,
  charge,
  validate,
  sign = signature,
  onError = () => {},
}) {
  const wakes = wakeClock(kick)
  const deadlines = invitationDeadlines(kick)
  const scheduled = new Set()
  const waiting = new Map()
  const retry = new Map()
  const calls = trackCalls({
    store,
    kernel,
    kick,
    onError,
    onDenied(key, state, task) {
      complete(state, task, '本次执行的授权、版本或额度已变化，请重新核对。')
      save(key, state)
    },
  })
  const { launch } = calls
  let closed = false

  function kick(key) {
    if (closed || scheduled.has(key)) return
    scheduled.add(key)
    setImmediate(() => {
      scheduled.delete(key)
      if (closed) return
      try {
        drain(key)
      } catch (err) {
        onError(err)
      }
    })
  }
  function save(key, state) {
    store.write(key, state)
    kick(key)
  }
  function complete(state, task, text, success = false, detail) {
    task.phase = success ? 'done' : 'help'
    task.result = text
    delete task.pending
    event(task, success ? 'finish' : 'help', text, detail)
    delete task.wake
    if (task.parent && reply(state, task)) {
      const sender = find(state, task.parent)
      if (sender.phase === 'queued') automaticWake(state, sender, 'reply')
    }
  }
  function observe(task, call, text, tool, code = 'OK', truncated = false) {
    const error = code !== 'OK'
    if (!['waiting', 'listening'].includes(task.phase)) task.phase = 'queued'
    delete task.pending
    const detail = { call: call.id, name: call.name, ...auditTool(tool, code, text, truncated) }
    // The plan and its individual assignments are already durable events.
    if (!error && ![planWork, 'invite_work', 'respond_invite'].includes(call.name))
      detail.args = call.args
    event(task, error ? 'error' : 'tool', text, detail)
  }

  function lookup(state, task, name) {
    try {
      return tools(state, task).find((t) => t.name === name)
    } catch {
      return
    }
  }
  function validArgs(tool, args) {
    try {
      if (
        !args || typeof args !== 'object' || Array.isArray(args) ||
        Buffer.byteLength(JSON.stringify(args)) > 24000
      ) return false
      if (tool.kind !== 'team') validate?.(tool, args)
      return true
    } catch {
      return false
    }
  }
  function offer(state, task, call) {
    const tool = lookup(state, task, call.name)
    if (tool && validArgs(tool, call.args)) return tool
  }
  function stamp(state, task, tool, call) {
    try {
      return sign(state, task, tool, call)
    } catch {
      // Invalid configuration cannot authorize a call, including when two
      // invalid snapshots would otherwise compare equal.
      return null
    }
  }
  function startTool(key, state, task, call, tool) {
    const external = tool.kind === 'mcp'
    const signed = stamp(state, task, tool, call)
    const approved = !external || (signed && task.phase === 'approval' && task.pending?.signature === signed)
    if (!approved) throw Error('工具、授权或参数已变化，无法执行。')
    let truncated = false
    task.phase = 'running'
    task.updated = Math.max(task.updated, Date.now())
    task.pending = external ? { ...call, external: true } : call
    launch(
      key,
      state,
      task,
      (signal, current) => {
        if (external && stamp(state, task, tool, call) !== signed)
          throw Error('连接已变化。')
        return execute(state, task, call, {
          signal,
          expected: tool,
          onTruncate: () => { truncated = true },
          approved: external && approved,
          current: () => current(),
          ...(call.name === recallMemory ? { space: spaceOf(key) } : {}),
        })
      },
      (fresh, liveTask, value, err, valid) => {
        const enabled = valid && offer(fresh, liveTask, call)
        const retained = enabled && signed && stamp(fresh, liveTask, enabled, call) === signed
        if (external && (err || !retained || !validText(value))) uncertain(liveTask)
        else if (!retained) complete(fresh, liveTask, changed)
        else if (err || !validText(value))
          observe(liveTask, call, '工具未返回可用结果。请调整方案或请求帮助。', tool,
            err ? toolErrorCode(err) : 'TOOL_OUTPUT')
        else {
          observe(liveTask, call, value, tool, 'OK', truncated)
          if (external) automaticWake(fresh, liveTask, 'approval')
        }
        save(key, fresh)
      },
      approved,
    )
  }
  function dispatch(key, state, task, catalog, answer) {
    const call = { id: randomUUID(), name: answer.name, args: answer.args }
    const tool = lookup(state, task, call.name)
    const selected = catalog.find((t) => t.name === call.name)
    if (!tool || !selected || hash(selected) !== hash(tool)) {
      observe(task, { id: call.id, name: 'unavailable' }, invalid, undefined, 'TOOL_UNAVAILABLE')
    } else if (!validArgs(tool, call.args)) {
      observe(task, call, '工具参数无效。请核对当前工具的参数说明。', selected, 'TOOL_ARGUMENTS')
    } else if (tool.kind === 'team') {
      // The interaction appends children and sender events only. Stage those
      // writes without cloning every other order, grant and session in the company.
      const parent = { ...task, pending: call, history: task.history.slice() }
      const copy = { ...state, tasks: state.tasks.map((t) => (t === task ? parent : t)) }
      let value
      try {
        // The fourth argument of the M70 interaction port is the clock.
        // Pass the directory snapshot separately so old providers still work.
        value = calls.stage(key, copy, parent, () =>
          interact(copy, parent, call, Date.now(), { expected: tool }),
        )
      } catch (error) {
        observe(task, call, '协作请求未送达。请核对成员、权限及是否存在循环委派。', tool,
          toolErrorCode(error))
        return save(key, state)
      }
      const response = call.name === 'respond_invite' ? parent.history.at(-1) : undefined
      observe(parent, call, value, tool)
      if (parent.wake) bindWake(copy, parent)
      // Publish the answer and its correlated reply in a single store write,
      // only after the platform has committed the staged tool transition.
      if (response?.type === 'answer' && ['decline', 'counter'].includes(response.decision))
        complete(copy, parent, response.text)
      state.tasks = copy.tasks
      return save(key, state)
    } else if (tool.kind === 'mcp') {
      const signed = stamp(state, task, tool, call)
      if (!signed) {
        observe(task, call, '工具连接或授权已变化，本次未发送。请核对配置。', tool, 'TOOL_UNAVAILABLE')
        return save(key, state)
      }
      task.phase = 'approval'
      task.pending = { ...call, signature: signed }
      event(task, 'approval', '等待确认本次 MCP 调用。', {
        name: call.name, call: call.id, ...auditTool(tool, 'APPROVAL_REQUIRED'),
      })
    } else return startTool(key, state, task, call, tool)
    save(key, state)
  }
  function think(key, state, task) {
    if (expireInvitation(state, task, complete)) return save(key, state)
    if (!granted(state, task)) {
      complete(state, task, changed)
      return save(key, state)
    }
    const blocked = loopIssue(task)
    if (blocked) {
      complete(state, task, blocked)
      return save(key, state)
    }
    // Recheck after acquiring the employee. Other work or a scripted speech
    // may have claimed the last session since the order was submitted.
    const issue = sessionIssue(sessionOf(state, task.owner), state.sessions.length)
    if (issue) {
      complete(state, task, issue)
      return save(key, state)
    }
    const wakeDeadline = task.wake?.expires
    if (task.wake) {
      const now = Date.now()
      if (now >= wakeDeadline) {
        complete(state, task, '等待事件已超时，请核对后再继续。')
        return save(key, state)
      }
      claimWake(task, now)
    }
    let catalog
    try {
      catalog = tools(state, task)
    } catch {
      complete(state, task, '无法读取工具目录，请核对授权。')
      return save(key, state)
    }
    if (!consume(state, task)) {
      complete(state, task, '本次任务及其协作任务已用完决策额度。')
      return save(key, state)
    }
    // The decision adapter never receives another task, a company snapshot,
    // or previous conversations. Only this task's authorized context travels.
    const {
      grants,
      pins,
      lastWake,
      waitCount,
      fingerprint,
      receipts,
      experience,
      memories,
      memoryIndex,
      origin,
      continuedFrom,
      continuedBy,
      review,
      deliveryVersion,
      reworkOf,
      reworkSeal,
      feedback,
      includeDraft,
      priorDraft,
      draftRead,
      ...context
    } = task
    if (task.engine === 'model') {
      const request = pendingInvite(task)
      if (request) {
        delete context.source
        context.inviteDeadline = request.expires
      }
      context.remaining = remainingTurns(state, task)
      if (continuedFrom) context.revisedSource = true
      if (reworkOf) Object.assign(context, reworkContext(task))
    }
    const input = structuredClone({ employee: current(state, task), task: context, tools: catalog })
    const paid = task.engine === 'model'
    return launch(
      key,
      state,
      task,
      (signal, current) =>
        decide({ ...input, signal, key, wakeDeadline, verify: (snapshot) => !!current(snapshot) }),
      (fresh, target, answer, err, valid) => {
        if (err?.unsent === true) {
          if (valid && expireInvitation(fresh, target, complete)) return save(key, fresh)
          complete(
            fresh,
            target,
            validText(err.message) ? err.message : '本次请求未发出，请检查授权。',
          )
          return save(key, fresh)
        }
        if (paid) {
          const usage = err ? err.usage : answer?.usage
          charge(target, target.pending.id, usage)
          if ((err || !answer) && !usage) {
            uncertain(target)
            return save(key, fresh)
          }
        }
        if (!valid) complete(fresh, target, changed)
        else if (expireInvitation(fresh, target, complete)) return save(key, fresh)
        else if (err) complete(fresh, target, '本轮决策未完成，请核对请求、回执与可用工具。')
        else if (answer?.action === 'tool') return dispatch(key, fresh, target, catalog, answer)
        else if (['finish', 'help'].includes(answer?.action) && validText(answer.text)) {
          const blocked = answer.action === 'finish' && (
            (pendingInvite(target) && '尚未接受协作邀请，未采用交稿。') ||
            unfinishedInvitations(target) || unfinishedPlan(target)
          )
          if (blocked) complete(fresh, target, blocked)
          else complete(fresh, target, answer.text, answer.action === 'finish')
        } else complete(fresh, target, '本轮未收到可用决策，请核对任务要求。')
        save(key, fresh)
      },
    )
  }

  function drain(key) {
    const state = store.read(key)
    const now = Date.now()
    if (!state) {
      wakes.schedule(key, [], now)
      return deadlines.schedule(key, [], now)
    }
    const expired = new Set()
    for (const task of state.tasks) {
      if (task.wake && (task.wake.expires <= now || !validBinding(state, task))) {
        complete(state, task, task.wake.expires <= now ? '等待事件已超时，请核对后再继续。' : changed)
        expired.add(task.id)
      } else if (task.phase === 'queued' && expireInvitation(state, task, complete, now))
        expired.add(task.id)
    }
    if (expired.size) store.write(key, state)
    const ready = wakes.schedule(key, state.tasks, now)
    // A queued turn can still be waiting behind a different entry. Release
    // the lane request on quiet, expiry or replacement of its subscription.
    for (const [controller, entry] of waiting) {
      if (entry.key !== key) continue
      const task = find(state, entry.id)
      if (expired.has(entry.id) || (task?.wake && (!ready(task) ||
          task.wake.version !== entry.version || task.wake.revision !== entry.revision)))
        controller.abort()
    }
    deadlines.schedule(key, state.tasks, now)
    const occupied = calls.occupied(key)
    for (const entry of waiting.values()) if (entry.key === key) occupied.add(entry.owner)
    for (const { id, owner, root, wake } of selectReady(state, occupied, ready)) {
      const version = wake?.version
      const revision = wake?.revision
      if (closed) return
      function start() {
        if (closed) return
        const fresh = store.read(key)
        const task = fresh && find(fresh, id)
        if (task?.phase === 'queued' && task.owner === owner && task.root === root &&
            task.wake?.version === version && task.wake?.revision === revision &&
            (!task.wake || (wakeReadiness(fresh.tasks, Date.now())(task) &&
              validBinding(fresh, task))))
          return think(key, fresh, task)
      }
      const controller = new AbortController()
      waiting.set(controller, { key, owner, root, id, version, revision })
      const turn = {
        source: 'harness',
        space: spaceOf(key),
        owner,
        id,
        kind: 'harness',
        signal: controller.signal,
      }
      Promise.resolve(kernel.turn(turn, start))
        .catch((error) => {
          if (closed || controller.signal.aborted) return
          if (error.code !== 'LANE_BUSY') return onError(error)
          // Already persisted. Retry fairly without failing unrelated employees.
          if (!retry.has(key))
            retry.set(
              key,
              setTimeout(() => {
                retry.delete(key)
                kick(key)
              }, 150).unref(),
            )
        })
        .finally(() => {
          waiting.delete(controller)
          if (!retry.has(key)) kick(key)
        })
    }
  }
  // Commit revocation, the root and all its children together. Restarting
  // between an authorization change and a stop must never relaunch a task.
  function stopMany(key, ids, edit) {
    if (!ids.length) return
    const state = !closed && store.read(key)
    const roots = new Set(ids.map((id) => state && find(state, id)?.root))
    if ([...roots].some((root) => !root)) throw Error('找不到此任务。')
    edit?.(state)
    stopTree(state, roots, charge)
    try {
      save(key, state)
    } catch (error) {
      // The previous snapshot is still authoritative. Do not keep executing
      // with permissions the operator tried to withdraw.
      close()
      onError(error)
      throw Error('本次变更未能保存，员工后台已暂停。请检查磁盘、回执和授权后再恢复。')
    }
    for (const [controller, entry] of waiting)
      if (entry.key === key && roots.has(entry.root)) controller.abort()
    calls.abort(key, roots)
    return true
  }
  function stop(key, id) {
    return stopMany(key, [id])
  }
  function confirm(key, id, callId, allow) {
    const state = !closed && store.read(key)
    const task = state && find(state, id)
    if (
      task?.phase !== 'approval' ||
      !callId ||
      task.pending?.id !== callId ||
      typeof allow !== 'boolean'
    )
      throw Error('此工具确认已过期，请核对任务和调用编号。')
    const { name, args, signature: signed } = task.pending
    const call = { id: callId, name, args }
    if (!allow) {
      const last = task.history.at(-1)
      const contract = last?.type === 'approval' && last.call === callId ? last.audit : undefined
      complete(state, task, '已拒绝本次 MCP 调用，等待人工处理。', false, {
        name, call: callId, ...auditTool({ contract }, 'TOOL_REJECTED'),
      })
      save(key, state)
      return true
    }
    const tool = granted(state, task) && offer(state, task, call)
    if (tool?.kind !== 'mcp' || !signed || stamp(state, task, tool, call) !== signed)
      throw Error('工具、授权或参数已变化，无法执行。')
    startTool(key, state, task, call, tool)
    return true
  }

  function close() {
    closed = true
    for (const controller of waiting.keys()) controller.abort()
    waiting.clear()
    for (const timer of retry.values()) clearTimeout(timer)
    retry.clear()
    deadlines.close()
    wakes.close()
    calls.close()
  }
  return { kick, confirm, stop, stopMany, close }
}
