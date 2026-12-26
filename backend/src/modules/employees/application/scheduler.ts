import { withinArgumentBudget } from '../domain/schema.ts'
import type {
  Decision, DecisionTask, HistoryEntry, ToolCall, ToolDefinition, Usage, WorkState, WorkTask,
} from '../domain/types.ts'
import type {
  DecisionService, EmployeeKernel, SchedulerPort, Sessions, ToolCatalog, ToolOptions, ToolProvider, WorkStore,
} from './ports.ts'
import { record, type Turn } from '../../../../../shared/contracts/agent-runtime.ts'
// One decision lane per employee. The durable task stores that lane's current
// work and observations. An outstanding tool never occupies the decision lane.
import { randomUUID } from 'node:crypto'
import { connectionHint } from '../../../application/model-provider.ts'
import { auditTool } from '../domain/tool-audit.ts'
import { deliveryIssue } from '../domain/decision.ts'
import { toolErrorCode } from '../domain/tool-contract.ts'
import { createKernel } from '../../runtime/kernel.ts'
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
} from '../domain/turns.ts'
import { spaceOf } from './sessions.ts'
import { wakeClock, wakeReadiness } from './wake-clock.ts'
import { automaticWake, bindWake, claimWake, validBinding } from './wake-queue.ts'
import { trackCalls } from './calls.ts'
import { loopIssue, remainingTurns } from './loop-state.ts'
import { planWork } from './plan-work.ts'
import { pendingInvite } from './invitations.ts'
import { expireInvitation, invitationDeadlines } from './invitation-deadlines.ts'
import { unfinishedInvitations } from './invitation-journal.ts'
import { unfinishedPlan } from './plan-journal.ts'
import { recallMemory } from './memory-tools.ts'
import { reworkContext } from './rework-tools.ts'

const changed = '员工、权限或授权资料已变化，请重新核对。'
const invalid = '工具未授权、已变化或参数无效。请查看当前目录，调整方案或请求帮助。'
const validText = (s: unknown): s is string =>
  typeof s === 'string' && !!s.trim() && s.length <= 30000 && !s.includes('\0')

interface SchedulerServices {
  store: WorkStore
  sessions?: Sessions
  kernel?: EmployeeKernel
  decide: DecisionService
  tools: ToolCatalog
  execute: NonNullable<ToolProvider['execute']>
  interact(state: WorkState, task: WorkTask, call: ToolCall, now: number, options: ToolOptions): string
  reply(state: WorkState, task: WorkTask): boolean | undefined
  charge(task: WorkTask, receipt: string, usage?: Usage): void
  validate?(tool: ToolDefinition, args: unknown): void
  sign?: typeof signature
  onError?(error: unknown): void
}

type WaitingTurn = Pick<WorkTask, 'id' | 'owner' | 'root'> & {
  key: string
  version?: string
  revision?: number
}
type RetryBatch = {
  ids: Set<string>
  delay: number
  timer?: NodeJS.Timeout
}
type Detail = Omit<HistoryEntry, 'type' | 'at' | 'text'>

// An adapter may report only one side of a failed request. Preserve the
// known charge and let the receipt ledger account for the missing side.
function failureUsage(error: unknown): Usage | undefined {
  if (!record(error) || !record(error.usage)) return
  const { input, output } = error.usage
  return {
    input: typeof input === 'number' ? input : null,
    output: typeof output === 'number' ? output : null,
  }
}

export class EmployeeScheduler implements SchedulerPort {
  readonly #scheduled = new Set<string>()
  readonly #waiting = new Map<AbortController, WaitingTurn>()
  readonly #retry = new Map<string, RetryBatch>()
  readonly #kernel: EmployeeKernel
  readonly #calls: ReturnType<typeof trackCalls>
  readonly #wakes: ReturnType<typeof wakeClock>
  readonly #deadlines: ReturnType<typeof invitationDeadlines>
  readonly #onError: (error: unknown) => void
  #closed = false
  readonly #services: SchedulerServices

  constructor(services: SchedulerServices) {
    this.#services = services
    const { store, sessions, kernel = createKernel(sessions), onError = () => {} } = services
    this.#kernel = kernel
    this.#onError = onError
    this.#wakes = wakeClock(this.kick)
    this.#deadlines = invitationDeadlines(this.kick)
    this.#calls = trackCalls({
      store, kernel, kick: this.kick, onError,
      onDenied: (key, state, task) => {
        this.#complete(state, task, '本次执行的授权、版本或额度已变化，请重新核对。')
        this.#save(key, state)
      },
    })
  }

  readonly kick = (key: string) => {
    if (this.#closed || this.#scheduled.has(key)) return
    this.#scheduled.add(key)
    setImmediate(() => {
      this.#scheduled.delete(key)
      if (this.#closed) return
      try {
        this.#drain(key)
      } catch (err) {
        this.#onError(err)
      }
    })
  }
  #save(key: string, state: WorkState) {
    this.#services.store.write(key, state)
    this.kick(key)
  }
  readonly #complete = (
    state: WorkState, task: WorkTask, text: string, success = false, detail?: Detail,
  ) => {
    task.phase = success ? 'done' : 'help'
    task.result = text
    delete task.pending
    event(task, success ? 'finish' : 'help', text, detail)
    delete task.wake
    if (task.parent && this.#services.reply(state, task)) {
      const sender = find(state, task.parent)
      if (sender?.phase === 'queued') automaticWake(state, sender, 'reply')
    }
  }
  #observe(
    task: WorkTask, call: Pick<ToolCall, 'id' | 'name'> & Partial<Pick<ToolCall, 'args'>>,
    text: string, tool: ToolDefinition | undefined, code = 'OK', truncated = false,
  ) {
    const error = code !== 'OK'
    if (!['waiting', 'listening'].includes(task.phase)) task.phase = 'queued'
    delete task.pending
    const detail: Detail = { call: call.id, name: call.name, ...auditTool(tool, code, text, truncated) }
    // The plan and its individual assignments are already durable events.
    if (!error && ![planWork, 'invite_work', 'respond_invite', 'raise_objection', 'resolve_objection'].includes(call.name))
      detail.args = call.args
    event(task, error ? 'error' : 'tool', text, detail)
  }

  #lookup(state: WorkState, task: WorkTask, name: string) {
    try {
      return this.#services.tools(state, task).find((t) => t.name === name)
    } catch {
      return
    }
  }
  #checkDelivery(state: WorkState, task: WorkTask, names?: string[]) {
    if (!names) return
    try {
      return deliveryIssue(names, task.history, this.#services.tools(state, task))
    } catch {
      return '无法核对交稿所需的工具授权，请检查本单的工具记录。'
    }
  }
  #validArgs(tool: ToolDefinition, args: unknown) {
    try {
      if (
        !args || typeof args !== 'object' || Array.isArray(args) ||
        !withinArgumentBudget(args)
      ) return false
      if (tool.kind !== 'team') this.#services.validate?.(tool, args)
      return true
    } catch {
      return false
    }
  }
  #offer(state: WorkState, task: WorkTask, call: ToolCall) {
    const tool = this.#lookup(state, task, call.name)
    if (tool && this.#validArgs(tool, call.args)) return tool
  }
  #stamp(state: WorkState, task: WorkTask, tool: ToolDefinition, call: ToolCall) {
    try {
      return (this.#services.sign ?? signature)(state, task, tool, call)
    } catch {
      // Invalid configuration cannot authorize a call, including when two
      // invalid snapshots would otherwise compare equal.
      return null
    }
  }
  #startTool(key: string, state: WorkState, task: WorkTask, call: ToolCall, tool: ToolDefinition) {
    const external = tool.kind === 'mcp'
    const signed = this.#stamp(state, task, tool, call)
    const approved = !external || (signed && task.phase === 'approval' && task.pending?.signature === signed)
    if (!approved) throw Error('工具、授权或参数已变化，无法执行。')
    let truncated = false
    let takeover = false
    task.phase = 'running'
    task.updated = Math.max(task.updated, Date.now())
    task.pending = external ? { ...call, external: true } : call
    this.#calls.launch(
      key,
      state,
      task,
      (signal, current) => {
        if (external && this.#stamp(state, task, tool, call) !== signed)
          throw Error('连接已变化。')
        return this.#services.execute(state, task, call, {
          signal,
          expected: tool,
          onTruncate: () => { truncated = true },
          approved: external && approved,
          current: () => current(),
          ...(external ? { requestTakeover: () => { takeover = true } } : {}),
          ...(external || call.name === recallMemory || call.name === 'search_knowledge'
            ? { space: spaceOf(key) } : {}),
        })
      },
      (fresh, liveTask, value, err, valid) => {
        const enabled = valid && this.#offer(fresh, liveTask, call)
        const retained = enabled && signed && this.#stamp(fresh, liveTask, enabled, call) === signed
        if (external && (err || !retained || !validText(value))) uncertain(liveTask)
        else if (!retained) this.#complete(fresh, liveTask, changed)
        else if (err || !validText(value))
          this.#observe(liveTask, call, '工具未返回可用结果。请调整方案或请求帮助。', tool,
            err ? toolErrorCode(err) : 'TOOL_OUTPUT')
        else {
          this.#observe(liveTask, call, value, tool, 'OK', truncated)
          if (takeover) this.#complete(fresh, liveTask,
            '已关闭匿名浏览器。请本人在动态浏览器的专用窗口完成敏感步骤，仅将核对后的非敏感资料用于续办。')
          else if (external) automaticWake(fresh, liveTask, 'approval')
        }
        this.#save(key, fresh)
      },
      approved,
    )
  }
  #dispatch(
    key: string, state: WorkState, task: WorkTask, catalog: ToolDefinition[],
    answer: Extract<Decision, { action: 'tool' }>,
  ) {
    const call = { id: randomUUID(), name: answer.name, args: answer.args }
    const tool = this.#lookup(state, task, call.name)
    const selected = catalog.find((t) => t.name === call.name)
    if (!tool || !selected || hash(selected) !== hash(tool)) {
      this.#observe(task, { id: call.id, name: 'unavailable' }, invalid, undefined, 'TOOL_UNAVAILABLE')
    } else if (!this.#validArgs(tool, call.args)) {
      this.#observe(task, call, '工具参数无效。请核对当前工具的参数说明。', selected, 'TOOL_ARGUMENTS')
    } else if (tool.kind === 'team') {
      // The interaction appends children and sender events only. Stage those
      // writes without cloning every other order, grant and session in the company.
      const parent = { ...task, pending: call, history: task.history.slice() }
      const copy = { ...state, tasks: state.tasks.map((t) => (t === task ? parent : t)) }
      let value: string
      try {
        // The fourth argument of the M70 interaction port is the clock.
        // Pass the directory snapshot separately so old providers still work.
        value = this.#calls.stage(key, copy, parent, () =>
          this.#services.interact(copy, parent, call, Date.now(), { expected: tool }),
        )
      } catch (error) {
        this.#observe(task, call, '协作请求未送达。请核对成员、权限及是否存在循环委派。', tool,
          toolErrorCode(error))
        return this.#save(key, state)
      }
      const response = parent.history.at(-1)
      this.#observe(parent, call, value, tool)
      if (parent.wake) bindWake(copy, parent)
      // Publish the answer and its correlated reply in a single store write,
      // only after the platform has committed the staged tool transition.
      if ((call.name === 'raise_objection' && response?.type === 'objection') ||
          (call.name === 'respond_invite' && response?.type === 'answer' &&
            (response.decision === 'decline' || response.decision === 'counter')))
        this.#complete(copy, parent, response.text)
      state.tasks = copy.tasks
      return this.#save(key, state)
    } else if (tool.kind === 'mcp') {
      const signed = this.#stamp(state, task, tool, call)
      if (!signed) {
        this.#observe(task, call, '工具连接或授权已变化，本次未发送。请核对配置。', tool, 'TOOL_UNAVAILABLE')
        return this.#save(key, state)
      }
      task.phase = 'approval'
      task.pending = { ...call, signature: signed }
      event(task, 'approval', '等待确认本次 MCP 调用。', {
        name: call.name, call: call.id, ...auditTool(tool, 'APPROVAL_REQUIRED'),
      })
    } else return this.#startTool(key, state, task, call, tool)
    this.#save(key, state)
  }
  #think(key: string, state: WorkState, task: WorkTask, markFailed?: () => void) {
    if (expireInvitation(state, task, this.#complete)) return this.#save(key, state)
    const employee = current(state, task)
    if (!employee || !granted(state, task)) {
      this.#complete(state, task, changed)
      return this.#save(key, state)
    }
    const blocked = loopIssue(task)
    if (blocked) {
      this.#complete(state, task, blocked)
      return this.#save(key, state)
    }
    // Recheck after acquiring the employee. Other work or a scripted speech
    // may have claimed the last session since the order was submitted.
    const issue = sessionIssue(sessionOf(state, task.owner), state.sessions.length)
    if (issue) {
      this.#complete(state, task, issue)
      return this.#save(key, state)
    }
    const wakeDeadline = task.wake?.expires
    if (task.wake) {
      const now = Date.now()
      if (now >= task.wake.expires) {
        this.#complete(state, task, '等待事件已超时，请核对后再继续。')
        return this.#save(key, state)
      }
      claimWake(task, now)
    }
    let catalog: ToolDefinition[]
    try {
      catalog = this.#services.tools(state, task)
    } catch {
      this.#complete(state, task, '无法读取工具目录，请核对授权。')
      return this.#save(key, state)
    }
    if (!consume(state, task)) {
      this.#complete(state, task, '任务尚未完成，已暂停自动推进。请检查现有结果并决定是否继续。')
      return this.#save(key, state)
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
      ...visible
    } = task
    const context: DecisionTask = visible
    if (task.engine === 'model') {
      if (find(state, task.root)?.outcomeVersion === 1) context.outcomeVersion = 1
      const request = pendingInvite(task)
      if (request) {
        delete context.source
        context.inviteDeadline = request.expires
      }
      context.remaining = remainingTurns(state, task)
      if (continuedFrom) context.revisedSource = true
      if (reworkOf) Object.assign(context, reworkContext(task))
    }
    const input = structuredClone({ employee, task: context, tools: catalog })
    const paid = task.engine === 'model'
    return this.#calls.launch(
      key,
      state,
      task,
      (signal, current) =>
        this.#services.decide({ ...input, signal, key, wakeDeadline, verify: (snapshot) => !!current(snapshot) }),
      (fresh, target, answer, err, valid) => {
        if (err || !answer || !valid) markFailed?.()
        if (record(err) && err.unsent === true) {
          if (valid && expireInvitation(fresh, target, this.#complete)) return this.#save(key, fresh)
          this.#complete(
            fresh,
            target,
            validText(err.message) ? err.message : '本次请求未发出，请检查授权。',
          )
          return this.#save(key, fresh)
        }
        if (paid) {
          const usage = err ? failureUsage(err) : answer?.usage
          this.#services.charge(target, target.pending.id, usage)
          if ((err || !answer) && !usage) {
            uncertain(target, record(err) ? connectionHint(err.connection) : undefined)
            return this.#save(key, fresh)
          }
        }
        if (!valid) this.#complete(fresh, target, changed)
        else if (expireInvitation(fresh, target, this.#complete)) return this.#save(key, fresh)
        else if (err) this.#complete(fresh, target, '本轮决策未完成，请核对请求、回执与可用工具。')
        else if (answer?.action === 'tool') return this.#dispatch(key, fresh, target, catalog, answer)
        else if ((answer?.action === 'finish' || answer?.action === 'help') && validText(answer.text)) {
          const blocked = answer.action === 'finish' && (
            (pendingInvite(target) && '尚未接受协作邀请，未采用交稿。') ||
            unfinishedInvitations(target) || unfinishedPlan(target) ||
            this.#checkDelivery(fresh, target, answer.toolNames)
          )
          if (blocked) this.#complete(fresh, target, blocked)
          // Distinguish a deliberate request for help from a platform stop
          // (budget, invalid response, missing permission) in the same phase.
          else this.#complete(fresh, target, answer.text, answer.action === 'finish',
            answer.action === 'help' ? { name: 'help' } : undefined)
        } else this.#complete(fresh, target, '本轮未收到可用决策，请核对任务要求。')
        this.#save(key, fresh)
      },
    )
  }

  // Only a rejected, unclaimed lane request can be retried. Keep identifiers
  // rather than the task graph, and coalesce admissions in the same space.
  #defer(key: string, id: string, previous: number) {
    const pending = this.#retry.get(key)
    if (pending) {
      pending.ids.add(id)
      return
    }
    const delay = Math.min(2400, previous ? previous * 2 : 150)
    const batch: RetryBatch = { ids: new Set([id]), delay }
    batch.timer = setTimeout(() => {
      if (this.#retry.get(key) !== batch) return
      delete batch.timer
      this.kick(key)
    }, delay).unref()
    this.#retry.set(key, batch)
  }

  #withdraw(controller: AbortController) {
    this.#waiting.delete(controller)
    controller.abort()
  }

  async #request(entry: WaitingTurn, previous: number) {
    const { key, owner, root, id, version, revision } = entry
    const controller = new AbortController()
    const { signal } = controller
    this.#waiting.set(controller, entry)
    try {
      const turn: Turn = { source: 'harness', space: spaceOf(key), owner, id, kind: 'harness', signal }
      await this.#kernel.turn(turn, (_session, markFailed) => {
        // Consume the lease before reading or mutating durable work. A late
        // callback cannot borrow the replacement's lane, even for the same id.
        if (this.#closed || signal.aborted || !this.#waiting.delete(controller)) return
        const fresh = this.#services.store.read(key)
        const task = fresh && find(fresh, id)
        if (fresh && task?.phase === 'queued' && task.owner === owner && task.root === root &&
            task.wake?.version === version && task.wake?.revision === revision &&
            (!task.wake || (wakeReadiness(fresh.tasks, Date.now())(task) &&
              validBinding(fresh, task))))
          return this.#think(key, fresh, task, markFailed)
      })
    } catch (error) {
      if (this.#closed || signal.aborted) return
      if (!this.#waiting.has(controller) || !record(error) || error.code !== 'LANE_BUSY')
        return this.#onError(error)
      this.#withdraw(controller)
      this.#defer(key, id, previous)
      return
    } finally {
      this.#waiting.delete(controller)
    }
    this.kick(key)
  }

  #drain(key: string) {
    const state = this.#services.store.read(key)
    const now = Date.now()
    const retry = this.#retry.get(key)
    if (!state) {
      for (const [controller, entry] of this.#waiting)
        if (entry.key === key) this.#withdraw(controller)
      clearTimeout(retry?.timer)
      this.#retry.delete(key)
      this.#wakes.schedule(key, [], now)
      return this.#deadlines.schedule(key, [], now)
    }
    let expired = false
    for (const task of state.tasks) {
      if (task.wake && (task.wake.expires <= now || !validBinding(state, task))) {
        this.#complete(state, task, task.wake.expires <= now ? '等待事件已超时，请核对后再继续。' : changed)
        expired = true
      } else if (task.phase === 'queued' && expireInvitation(state, task, this.#complete, now))
        expired = true
    }
    if (expired) this.#services.store.write(key, state)
    const ready = this.#wakes.schedule(key, state.tasks, now)
    // A queued turn can still be waiting behind a different entry. Release
    // the lane request on quiet, expiry or replacement of its subscription.
    for (const [controller, entry] of this.#waiting) {
      if (entry.key !== key) continue
      const task = find(state, entry.id)
      if (!task || !ready(task) || task.owner !== entry.owner || task.root !== entry.root ||
          task.wake?.version !== entry.version || task.wake?.revision !== entry.revision)
        this.#withdraw(controller)
    }
    this.#deadlines.schedule(key, state.tasks, now)
    if (retry) {
      const eligible = new Set(state.tasks.filter(ready).map((task) => task.id))
      for (const id of retry.ids) if (!eligible.has(id)) retry.ids.delete(id)
      if (!retry.timer || !retry.ids.size) {
        clearTimeout(retry.timer)
        this.#retry.delete(key)
      }
    }
    const occupied = this.#calls.occupied(key)
    for (const entry of this.#waiting.values()) if (entry.key === key) occupied.add(entry.owner)
    for (const { id, owner, root, wake } of selectReady(state, occupied, ready)) {
      if (this.#closed) return
      const deferred = retry?.ids.has(id) ? retry : undefined
      if (deferred?.timer) continue
      void this.#request({ key, owner, root, id, version: wake?.version, revision: wake?.revision },
        deferred?.delay ?? 0)
    }
  }
  // Commit revocation, the root and all its children together. Restarting
  // between an authorization change and a stop must never relaunch a task.
  readonly stopMany = (key: string, ids: string[], edit?: (state: WorkState) => void) => {
    if (!ids.length) return
    const state = this.#closed ? undefined : this.#services.store.read(key)
    if (!state) throw Error('找不到此任务。')
    const roots = new Set<string>()
    for (const id of ids) {
      const root = find(state, id)?.root
      if (!root) throw Error('找不到此任务。')
      roots.add(root)
    }
    edit?.(state)
    stopTree(state, roots, this.#services.charge)
    try {
      this.#save(key, state)
    } catch (error) {
      // The previous snapshot is still authoritative. Do not keep executing
      // with permissions the operator tried to withdraw.
      this.close()
      this.#onError(error)
      throw Error('本次变更未能保存，员工后台已暂停。请检查磁盘、回执和授权后再恢复。')
    }
    for (const [controller, entry] of this.#waiting)
      if (entry.key === key && roots.has(entry.root)) this.#withdraw(controller)
    this.#calls.abort(key, roots)
    return true
  }
  readonly stop = (key: string, id: string) => {
    return this.stopMany(key, [id])
  }
  readonly confirm = (key: string, id: string, callId: string, allow: boolean) => {
    const state = this.#closed ? undefined : this.#services.store.read(key)
    const task = state && find(state, id)
    if (
      !state || task?.phase !== 'approval' ||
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
      this.#complete(state, task, '已拒绝本次 MCP 调用，等待人工处理。', false, {
        name, call: callId, ...auditTool({ contract }, 'TOOL_REJECTED'),
      })
      this.#save(key, state)
      return true
    }
    const tool = granted(state, task) && this.#offer(state, task, call)
    if (!tool || tool.kind !== 'mcp' || !signed || this.#stamp(state, task, tool, call) !== signed)
      throw Error('工具、授权或参数已变化，无法执行。')
    this.#startTool(key, state, task, call, tool)
    return true
  }

  readonly close = () => {
    this.#closed = true
    for (const controller of this.#waiting.keys()) controller.abort()
    this.#waiting.clear()
    for (const { timer } of this.#retry.values()) clearTimeout(timer)
    this.#retry.clear()
    this.#deadlines.close()
    this.#wakes.close()
    this.#calls.close()
  }
}

export function createEmployeeScheduler(services: SchedulerServices) {
  return new EmployeeScheduler(services)
}

export { createEmployeeScheduler as create68 }
