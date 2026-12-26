import { record } from '../../../../../shared/contracts/agent-runtime.ts'
import type { HistoryEntry, ToolCall, ToolDefinition, ToolSchema, WorkState, WorkTask } from '../domain/types.ts'
import type { MessageRequest, RosterState } from '../domain/communication.ts'
// A message belongs to a task tree. It never carries another employee's
// session, model settings, tool grants or unrelated conversation history.
import { childId, invitationGoal, replyText } from './message-links.ts'
import {
  answerInvitation,
  checkInvitation,
  invitationTool,
  inviteRequests,
  inviteWork,
  pendingInvite,
  responseTool,
  respondInvite,
} from './invitations.ts'
import { invitationState, inviteTTL, validInvitationReply } from './invitation-journal.ts'
import { dissentAction, dissentTools } from './dissent.ts'
import { enabled, ended, treeTurnLimit } from '../domain/turns.ts'
import {
  checkRevision,
  nextPlan,
  planRequests,
  planState,
  planTool,
  planWork,
} from './plan-work.ts'

const actions = new Map([
  ['request_review', '请求复核'],
  ['delegate_task', '委派任务'],
  ['send_message', '发起讨论'],
])
const maxText = 1200
const maxHops = 4
const maxChildren = 24
const parallel = 'request_reviews'
const maxReviewers = 4

function canRequestReviews(task: WorkTask) {
  return task.engine === 'model' || (task.engine === 'local' && task.parallelReviews === true)
}

function messageSchema(): ToolSchema {
  return {
    type: 'object',
    properties: {
      to: { type: 'string', description: 'list_employees 中的员工编号' },
      text: {
        type: 'string',
        minLength: 1,
        maxLength: maxText,
        description: '具体问题、待复核内容或交付要求',
      },
    },
    required: ['to', 'text'],
    additionalProperties: false,
  }
}

function remainingWork(task: WorkTask) {
  if (task.phase === 'queued') return pendingInvite(task) ? 2 : 1
  if (task.phase === 'thinking') return pendingInvite(task) ? 1 : 0
  return ['waiting', 'listening', 'running', 'approval'].includes(task.phase) ? 1 : 0
}

// Before a decision the scheduler has not charged the sender's turn yet.
// On dispatch the same turn is already included in attempts.
function batchCapacity(state: RosterState, task: WorkTask, inviting = false) {
  const tree = state.tasks.filter((t) => t.root === task.root)
  const used = tree.reduce((sum, t) => sum + t.attempts, 0)
  const sender = task.phase === 'queued' ? 1 : 0
  // Invitations need a response and a separate decision. Leave room for
  // outstanding siblings and every waiting sender on the way back up.
  const other = inviting
    ? tree.reduce((sum, t) => sum + (t.id === task.id ? 0 : remainingWork(t)), 0)
    : 0
  return Math.min(
    Math.min(task.limit, maxChildren + 1) - tree.length,
    Math.floor((treeTurnLimit(task.limit) - used - sender - 1 - other) / (inviting ? 2 : 1)),
  )
}

export function messageTools(state?: RosterState, task?: WorkTask): ToolDefinition[] {
  const pending = task && pendingInvite(task)
  if (task && pending)
    return state &&
      task.engine === 'model' &&
      ['queued', 'thinking'].includes(task.phase) &&
      enabled(
        state.employees.find((p) => p.id === task.owner),
        task.engine,
      )
      ? [responseTool(pending)]
      : []
  const tools: ToolDefinition[] = [
    {
      name: 'list_employees',
      kind: 'team',
      description: '查看本单获准成员的编号、姓名、岗位和能力。只能联系 available 为真的同事。',
      parameters: { type: 'object', properties: {}, additionalProperties: false },
    },
    ...Array.from(actions, ([name, title]): ToolDefinition => ({
      name,
      kind: 'team',
      description:
        title + '。向本单同事发送请求并等待回复。同事可读本单原文，只在 text 中补充必要信息。',
      parameters: messageSchema(),
    })),
  ]
  if (
    !state ||
    !task ||
    task.team.length < 2 ||
    !['queued', 'thinking'].includes(task.phase) ||
    !enabled(
      state.employees.find((p) => p.id === task.owner),
      task.engine,
    )
  )
    return tools
  tools.push(...dissentTools(task))
  const plan = nextPlan(task)
  if (!plan && !canRequestReviews(task)) return tools
  const available = contactRoster(state, task).filter((p) => p.available).length
  if (available && batchCapacity(state, task, true) >= 1) {
    const invite = invitationTool(task, messageSchema())
    if (invite) tools.push(invite)
  }
  if (task.team.length < 3) return tools
  const capacity = Math.min(available, batchCapacity(state, task))
  if (canRequestReviews(task) && capacity >= 2) {
    tools.push({
      name: parallel,
      kind: 'team',
      description:
        '向 2 至 4 位不同的可联系同事同时请求独立复核。每人仅收到自己的问题与本单原文。收齐全部回复后再汇总，至少需要每人一轮及汇总一轮。',
      parameters: {
        type: 'object',
        properties: {
          requests: { type: 'array', minItems: 2, maxItems: maxReviewers, items: messageSchema() },
        },
        required: ['requests'],
        additionalProperties: false,
      },
    })
  }
  if (plan && capacity >= (plan.version ? 1 : 2))
    tools.push(planTool(plan.version, messageSchema()))
  return tools
}

function check(ok: unknown, reason = '员工通信参数无效，请核对工具和请求内容。'): asserts ok {
  if (!ok) throw Error(reason)
}

function validText(s: unknown, limit: number): s is string {
  return (
    typeof s === 'string' &&
    s.length <= limit &&
    !!s.trim() &&
    s.isWellFormed() &&
    !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u202a-\u202e\u2066-\u2069\ufffd]/.test(s)
  )
}

function sameScope(parent: WorkTask | undefined, child: WorkTask): parent is WorkTask {
  return (
    !!parent &&
    parent.phase === 'waiting' &&
    parent.root === child.root &&
    parent.engine === child.engine &&
    parent.limit === child.limit &&
    parent.source === child.source &&
    child.team.length === parent.team.length &&
    child.team.every((id, i) => id === parent.team[i])
  )
}

// Detect both duplicate workers and malformed task ancestry, even after restore.
function ancestors(state: RosterState, task: WorkTask): Set<string> {
  const seen = new Set<string>()
  let current = task
  while (true) {
    check(
      task.team.includes(current.owner) && !seen.has(current.owner) && seen.size <= maxHops,
      '协作链存在循环或层数超限。',
    )
    seen.add(current.owner)
    if (!current.parent) {
      check(current.id === task.root, '协作原单不存在。')
      return seen
    }
    const parent = state.tasks.find((item) => item.id === current.parent)
    check(sameScope(parent, current), '上级任务已变化，请重新核对。')
    current = parent
  }
}

// In-flight tools do not make a colleague unavailable. The scheduler serializes
// that employee's next decision, even if different roots ask for help at once.
function roster(state: RosterState, task: WorkTask, seen: Set<string>) {
  // Preserve this order's participant order when other assignments update the roster.
  return task.team
    .map((id) => state.employees.find((person) => person.id === id))
    .filter((person) => person !== undefined)
    .map((person) => {
      const { id, name, role } = person
      const grants = (state.grants ?? [])
        .filter((g) => g.owners.includes(id))
        .map((g) => g.item.name)
      const available = !seen.has(id) && seen.size <= maxHops && enabled(person, task.engine)
      return {
        id,
        name,
        role,
        capabilities: [...new Set([...person.profile.tools, ...grants])],
        available,
      }
    })
}

export { childId as planChildId, replyText }

export function contactRoster(state: RosterState, task: WorkTask) {
  return roster(state, task, ancestors(state, task))
}

function parseRequests(name: string, args: Record<string, unknown>): MessageRequest[] {
  if (name === planWork) return planRequests(args)
  if (name === 'list_employees') {
    check(!Object.keys(args).length)
    return []
  }
  const batch = name === parallel
  check(batch || actions.has(name))
  if (batch) check(Object.keys(args).length === 1 && Object.hasOwn(args, 'requests'))
  const requests = batch ? args.requests : [args]
  check(Array.isArray(requests) && (!batch || (requests.length >= 2 && requests.length <= maxReviewers)))
  const validated: MessageRequest[] = []
  const peers = new Set<string>()
  const entries: unknown[] = requests
  for (const item of entries) {
    check(
      record(item) &&
        Object.keys(item).length === 2 &&
        Object.hasOwn(item, 'to') &&
        Object.hasOwn(item, 'text') &&
        validText(item.to, 64) &&
        validText(item.text, maxText),
    )
    check(!peers.has(item.to), '每位同事在一次并行复核中只能收到一个问题。')
    peers.add(item.to)
    validated.push({ to: item.to, text: item.text })
  }
  return validated
}

export function sendMessage(state: WorkState, task: WorkTask, call: ToolCall, now = Date.now()) {
  check(
    state.tasks.find((item) => item.id === task?.id) === task && task,
    '任务已变更，请重新读取。',
  )
  const { id, name, args } = call ?? {}
  check(validText(id, 256) && args && typeof args === 'object' && !Array.isArray(args))
  const sender = state.employees.find((s) => s.id === task.owner)
  check(sender && enabled(sender, task.engine), '发起人已离岗或无本单执行权限。')
  const seen = ancestors(state, task)
  if (name === respondInvite) return answerInvitation(state, task, call, now)
  check(!pendingInvite(task), '请先回应收到的邀请。')
  if (name === 'raise_objection' || name === 'resolve_objection')
    return dissentAction(state, task, call, now)
  const inviting = name === inviteWork
  const requests = inviting ? inviteRequests(task, args) : parseRequests(name, args)
  const members = roster(state, task, seen)
  const planning = name === planWork
  const versioned = planning || inviting
  if (versioned) check(typeof args.base === 'number' && typeof args.reason === 'string')
  const version = versioned && typeof args.base === 'number' ? args.base + 1 : undefined
  const batch = versioned || name === parallel
  const action = inviting
    ? '协作邀请'
    : planning
      ? '安排分项工作'
      : batch
        ? '请求并行复核'
        : actions.get(name)
  const delivered = action + '已送达，等待同事回复。'
  const previous = task.history.filter((e) => e.type === 'sent' && e.call === id)
  if (previous.length) {
    const type = inviting ? 'invitation' : 'plan'
    const plan = versioned ? task.history.find((e) => e.type === type && e.call === id) : undefined
    check(
      previous.length === requests.length &&
        (!versioned ||
          (plan?.name === name && plan.version === version && plan.text === args.reason)) &&
        previous.every(
          (e, i) =>
            e.name === name &&
            e.peer === requests[i]?.to &&
            e.text === requests[i]?.text &&
            (!versioned || (e.part === requests[i]?.part && e.version === version)),
        ),
      '该消息编号已用于其他请求。',
    )
    return delivered
  }
  check(
    ['queued', 'thinking'].includes(task.phase) && (!task.pending || task.pending.id === id),
    '任务当前不能发起协作。',
  )
  if (name === 'list_employees') return JSON.stringify(members)
  check(seen.size <= maxHops, '已达到协作层数上限，请直接回复。')
  if (batch) {
    if (inviting) {
      checkInvitation(task, args.base, requests)
      if (!requests.length) return '本次请求与已完成分项重复，已沿用原回信，未另发邀请。'
    } else if (planning) checkRevision(task, args)
    else check(canRequestReviews(task), '本次演练未开启并行复核。')
    check(
      batchCapacity(state, task, inviting) >= requests.length,
      '当前无法继续拆分，请根据已有结果汇总或请求协助。',
    )
  } else {
    const tree = state.tasks.filter((q) => q.root === task.root)
    check(tree.length - 1 < maxChildren && tree.length < task.limit, '已达到本单协作数量上限。')
  }
  // Validate and prepare the entire group before publishing any task or event.
  const at = Math.max(task.updated, now)
  const children = requests.map<WorkTask>(({ to, text, part }) => {
    check(!seen.has(to), '不能向自己或正在等待本次回复的上级员工重复派单。')
    check(
      members.some((m) => m.id === to && m.available),
      '收件人不在本单授权范围或无执行权限。',
    )
    const next = childId(state, task, id, batch ? to : undefined)
    check(!state.tasks.some((q) => q.id === next), '协作任务编号冲突。')
    const received: HistoryEntry = { type: 'received', name, call: id, peer: task.owner, text, at }
    if (versioned) Object.assign(received, { part, version })
    if (inviting) received.expires = at + inviteTTL
    const subject = planning ? action + '「' + part + '」' : action
    return {
      id: next,
      root: task.root,
      parent: task.id,
      owner: to,
      goal: inviting && part
        ? invitationGoal(task.owner, part, text)
        : sender.name + '向你' + subject + '。请结合本单原文回复。\n' + text,
      source: task.source,
      team: [...task.team],
      engine: task.engine,
      limit: task.limit,
      phase: 'queued',
      created: at,
      updated: at,
      history: [received],
      result: '',
      attempts: 0,
      usage: { input: 0, output: 0, unknown: 0 },
    }
  })
  state.tasks.push(...children)
  if (versioned && typeof args.reason === 'string')
    task.history.push({
      type: inviting ? 'invitation' : 'plan',
      name,
      call: id,
      version,
      text: args.reason,
      at,
    })
  for (const { to, text, part } of requests) {
    const sent: HistoryEntry = { type: 'sent', name, call: id, peer: to, text, at }
    if (versioned) Object.assign(sent, { part, version })
    if (inviting) sent.expires = at + inviteTTL
    if (batch) sent.batchSize = requests.length
    task.history.push(sent)
  }
  task.phase = 'waiting'
  task.updated = at
  return delivered
}

// Match each receipt to its original request. A partial reply is committed
// without waking the parent. Rebuild the join from the journal after restart.
export function deliverReply(state: WorkState, task: WorkTask, now = Date.now()) {
  if (!task?.parent || !ended(task) || state.tasks.find((t) => t.id === task.id) !== task)
    return false
  const parent = state.tasks.find((item) => item.id === task.parent)
  if (!sameScope(parent, task)) return false
  const last = parent.history.findLast((e) => e.type === 'sent')
  const planning = last?.name === planWork
  const inviting = last?.name === inviteWork
  const batch = planning || inviting || last?.name === parallel
  if (!last?.name || !last.call || (!batch && !actions.has(last.name))) return false
  const { call, name } = last
  if (planning && planState(parent)?.call !== call) return false
  if (inviting && (invitationState(parent)?.call !== call || !validInvitationReply(task)))
    return false
  const sent = parent.history.filter((e) => e.type === 'sent' && e.call === call)
  const replies = parent.history.filter((e) => e.type === 'reply' && e.call === call)
  const received = new Set(replies.map((e) => e.peer))
  const peers = new Set(sent.map((e) => e.peer))
  if (
    (!planning &&
      !inviting &&
      (batch ? sent.length < 2 || sent.length > maxReviewers : sent.length !== 1)) ||
    peers.size !== sent.length ||
    !peers.has(task.owner) ||
    received.has(task.owner) ||
    received.size !== replies.length ||
    replies.some((e) => e.name !== name || !peers.has(e.peer))
  )
    return false
  for (const request of sent) {
    const id = childId(state, parent, call, batch ? request.peer : undefined)
    const child = state.tasks.find((t) => t.id === id)
    const first = child?.history[0]
    if (
      request.name !== name ||
      (batch && request.batchSize !== sent.length) ||
      !child ||
      child.owner !== request.peer ||
      child.parent !== parent.id ||
      (request.peer === task.owner && child !== task) ||
      !sameScope(parent, child) ||
      (received.has(request.peer) && !ended(child)) ||
      first?.type !== 'received' ||
      first.peer !== parent.owner ||
      first.name !== name ||
      first.text !== request.text ||
      ((planning || inviting) &&
        (first.part !== request.part || first.version !== request.version)) ||
      (inviting && (first.at !== request.at || first.expires !== request.expires)) ||
      first.call !== call
    )
      return false
  }
  const at = Math.max(now, parent.updated, task.updated)
  const active = [task.owner, parent.owner].every(
    (id) =>
      parent.team.includes(id) &&
      state.employees.some((person) => person.id === id && enabled(person, task.engine)),
  )
  const text = replyText(task, active)
  const reply: HistoryEntry = { type: 'reply', name, call, peer: task.owner, text, at }
  if (batch) reply.outcome = active ? task.phase : 'withheld'
  if (planning || inviting) {
    reply.part = task.history[0]?.part
    reply.version = task.history[0]?.version
  }
  if (inviting && active) {
    const answer = task.history.find((e) => e.type === 'answer')
    if (answer) reply.decision = task.history.some((e) => e.type === 'objection') ? 'object' : answer.decision
  }
  parent.history.push(reply)
  if (received.size + 1 === sent.length) parent.phase = 'queued'
  parent.updated = at
  return true
}

export { messageTools as tools70, sendMessage as interact70, deliverReply as reply70 }
