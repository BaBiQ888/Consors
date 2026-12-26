// Admission limits for one autonomous work order. The browser checks them
// before asking for consent; the server checks them again on admission.
export const orderLimits = Object.freeze({ goal: 1200, source: 12000, grants: 16 })
// Control, bidirectional override and lone surrogate characters are rejected
// in any text an order carries.
export const unsafeText = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u202a-\u202e\u2066-\u2069\ud800-\udfff]/u
export function orderInputIssue({ goal, source, grants }: { goal: string; source: string; grants: number }) {
  if (!goal.trim() || goal.length > orderLimits.goal || unsafeText.test(goal)) return '请填写 1 至 1,200 字的目标。'
  if (source.length > orderLimits.source || unsafeText.test(source)) return '请核对资料，限 12,000 字。'
  if (grants > orderLimits.grants) return '每单最多选择 16 项工具。'
  return ''
}

// Schedules fire at a local wall-clock time written as HH:mm (00:00 to 23:59).
export const validClockTime = (value: unknown): value is string =>
  typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value)

interface AutonomyProfile {
  model?: string | null
  autonomous?: boolean
  tools: readonly string[]
}
// Profiles saved before the switch existed inherit it from the drafting tool.
export const autonomousSwitch = (profile: AutonomyProfile) =>
  profile.autonomous ?? profile.tools.includes('draft_markdown')
// Null forbids model use. An empty or missing model follows the gateway default.
export const acceptsAutonomousWork = (profile: AutonomyProfile) =>
  profile.model !== null && autonomousSwitch(profile)

// One work tree, including every delegated branch, shares at most this many
// model decisions. Orders may ask for fewer, never more.
export const maxWorkTurns = 24

interface Order {
  id: string
  root: string
  phase: string
  source?: string
  parent?: string
  continuedBy?: string
  pending?: unknown
  review?: { decision: string }
  result?: string
}

// The UI checks the visible board. The service repeats both checks with
// the current scope's committed tasks before admitting a new root.
export const orderEnded = (task: Pick<Order, 'phase'>) => ['done', 'stopped', 'help'].includes(task.phase)

export function continuationBlocker(previous: Order | undefined, tasks: readonly Order[]) {
  if (!previous || previous.parent || previous.root !== previous.id || previous.phase !== 'help')
    return '原求助工作单不可用，请刷新员工后台。'
  if (previous.continuedBy) return '原工作单已续办，请返回员工后台查看续办单。'
  if (tasks.some((t) => t.root === previous.id && (!orderEnded(t) || t.pending)))
    return '请先核对原工作单及所有分项的回执。'
  return ''
}

export function materialIssue(previous: Pick<Order, 'source'>, source: unknown) {
  if (typeof source !== 'string' || !source.trim()) return '请填写本次授权的完整资料。'
  const normalize = (s: string) => s.trim().replace(/\r\n?/g, '\n')
  if (normalize(previous.source ?? '') === normalize(source))
    return '资料与原单相同，请补充或修正后再授权。'
  return ''
}

// Build once for a large board. A settled root can still have a child
// awaiting reconciliation of an external receipt.
export function openDeliveryRoots(tasks: readonly Order[]) {
  const roots = new Set<string>()
  for (const task of tasks) if (!orderEnded(task) || task.pending) roots.add(task.root)
  return roots
}

export function delivered(task: Order | undefined): task is Order & {result: string} {
  return !!task && !task.parent && task.root === task.id && task.phase === 'done' &&
    typeof task.result === 'string' && !!task.result.trim()
}

export function deliveryBlocker(previous: Order | undefined, tasks: readonly Order[], openRoots = openDeliveryRoots(tasks)) {
  if (!delivered(previous))
    return '原交稿单不可用，请刷新员工后台。'
  if (previous.review?.decision === 'accepted') return '原交稿已验收，无法退回返工。'
  if (previous.review) return '原交稿已退回返工，请查看返工单。'
  if (openRoots.has(previous.id)) return '请先核对原工作单及所有分项的回执。'
  return ''
}

export function feedbackIssue(feedback: unknown) {
  if (typeof feedback !== 'string' || !feedback.trim()) return '请填写返工反馈。'
  if (feedback.length > 800) return '返工反馈最多 800 字。'
  if (/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u202a-\u202e\u2066-\u2069\ud800-\udfff]/u.test(feedback))
    return '请移除返工反馈中的无效字符。'
  return ''
}
