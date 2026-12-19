import { dissentStatus } from '../domain/dissent-status.ts'
import type { ToolCall, ToolDefinition, WorkState, WorkTask } from '../domain/types.ts'
import { check, exact, id, text } from '../domain/schema.ts'
import { enabled, find, rootOf, withheldBranches } from '../domain/turns.ts'
import { contactRoster } from './messages.ts'
import { acceptedInvite, inviteWork } from './invitations.ts'
import { validInvitations } from './invitation-journal.ts'
import { validPlans } from './plan-journal.ts'

const name = 'inspect_team'
const unavailable = '本单协作范围或工作状态已变化，请重新核对。'
const unaccepted = (task: WorkTask) =>
  task.history[0]?.type === 'received' &&
  task.history[0].name === inviteWork &&
  !acceptedInvite(task)

// As with dispatch, bind to the live task and its entire chain. Recheck
// the roster at execution even if the model saw this tool a moment ago.
function members(state: WorkState | undefined, task: WorkTask) {
  if (
    task?.engine !== 'model' ||
    !['queued', 'thinking'].includes(task.phase) ||
    !Array.isArray(task.team) ||
    task.team.length < 2 ||
    task.team.length > 8 ||
    !task.team.every(id) ||
    new Set(task.team).size !== task.team.length ||
    !state ||
    find(state, task.id) !== task ||
    unaccepted(task)
  )
    return
  const root = rootOf(state, task)
  if (!root || root.parent || root.root !== root.id) return
  const employees = state.employees.filter(
    (p) => task.team.includes(p.id) && enabled(p, task.engine),
  )
  if (employees.length !== task.team.length) return
  // Only this root's extension names are eligible, even for shared employees.
  const roster = contactRoster({ tasks: state.tasks, employees, grants: root.grants ?? [] }, task)
  if (roster.length === task.team.length) return roster
}

export function discoveryTools(state: WorkState | undefined, task: WorkTask): ToolDefinition[] {
  if (!members(state, task)) return []
  return [
    {
      name,
      kind: 'team',
      description:
        '按需查看本单成员、部分能力和当前工作数。active 执行中，waiting 等待中，done 已完成，blocked 需处理，stopped 已停止，resolved 为已取舍的异议（有才返回，不计交付）。available 为真表示允许联系，仍可能正在工作。',
      parameters: { type: 'object', properties: {}, additionalProperties: false },
    },
  ]
}

function phaseOf(task: WorkTask) {
  switch (task.phase) {
    case 'done':
    case 'stopped':
      return task.phase
    case 'waiting':
    case 'listening':
    case 'approval':
      return 'waiting'
    case 'queued':
    case 'thinking':
      if (task.wake?.quiet || unaccepted(task)) return 'waiting'
      return 'active'
    case 'running':
      return 'active'
    default:
      return 'blocked'
  }
}

// Input is already narrowed to one order. Keep hidden branches out of both
// the employee's observation and the source UI, including their descendants.
export function visibleWork(company: string, tasks: WorkTask[], superseded?: ReadonlySet<string>) {
  if (!tasks[0]) return []
  const root = tasks[0].root
  check(
    tasks.every((t) => t.root === root),
    unavailable,
  )
  const tree = { company, tasks }
  const hidden = withheldBranches(tasks) ?? new Set()
  // Use the same assignment versions as recovery and the work status view.
  // A persisted entry projection runs after validation in the same write.
  // Reuse that revision set without mutating it or skipping withheld parents.
  if (!superseded) check(validInvitations(tree, hidden) && validPlans(tree, hidden), unavailable)
  const byId = new Map(tasks.map((t) => [t.id, t]))
  return tasks.filter((item) => {
    let node: WorkTask | undefined = item
    for (let i = 0; node && i < tasks.length; i++, node = node.parent ? byId.get(node.parent) : undefined) {
      if (hidden.has(node.id) || superseded?.has(node.id)) return false
      if (node.id === root) return !node.parent
    }
    return false
  })
}

function counts(state: WorkState, task: WorkTask, roster: ReturnType<typeof contactRoster>) {
  const group = state.tasks.filter((t) => t.root === task.root)
  const tasks = visibleWork(state.company, group)
  check(tasks.includes(task), unavailable)
  const work = new Map<string, Record<ReturnType<typeof phaseOf>, number> & { resolved?: number }>()
  for (const { id } of roster)
    work.set(id, { active: 0, waiting: 0, done: 0, blocked: 0, stopped: 0 })
  const dispositions = dissentStatus(tasks)
  for (const t of tasks) {
    const count = work.get(t.owner)
    if (!count) continue
    const decision = dispositions.get(t.id)
    if (decision === 'adopt' || decision === 'overrule') {
      count.resolved = (count.resolved ?? 0) + 1
    } else count[phaseOf(t)]++
  }
  return work
}

export function inspectTeam(state: WorkState, task: WorkTask, call: ToolCall) {
  check(
    exact(call, ['id', 'name', 'args']) &&
      text(call.id, 256) &&
      call.name === name &&
      exact(call.args, []) &&
      (!task?.pending || (task.pending.id === call.id && task.pending.name === name)),
    '请使用当前调用编号查看本单成员，不要传入查询条件。',
  )
  const roster = members(state, task)
  check(roster, unavailable)
  const work = counts(state, task, roster)
  return JSON.stringify(
    roster.map(({ id, name, role, capabilities, available }) => {
      check(text(name, 60) && text(role, 60), unavailable)
      const shown = []
      let size = 0
      for (const label of capabilities) {
        if (!text(label, 100) || shown.length === 8) break
        size += JSON.stringify(label).length
        if (size > 480) break
        shown.push(label)
      }
      return {
        id,
        name,
        role,
        capabilities: shown,
        available,
        work: work.get(id),
        ...(shown.length < capabilities.length ? { moreCapabilities: true } : {}),
      }
    }),
  )
}
