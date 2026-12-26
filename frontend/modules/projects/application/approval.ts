import {
  descendants,
  invalidate,
  latest,
  limits,
  record,
  runningSteps,
  submitVersion,
  type DeliveryProject,
  type Phase,
  type Step,
  type Version,
} from '../../../../shared/domain/projects/deliveryProject'

export const approvalPhases: Record<Phase, string> = {
  pending: '待执行',
  review: '待审批',
  approved: '已批准',
  returned: '已退回',
  stale: '需重跑',
  failed: '执行失败',
  stopped: '已停止',
}

// Empty source lines count, just as in M64. A marker is a pointer, not a factual check.
export function approvalEvidence(source: string, body: string) {
  const lines = source.split(/\r\n?|\n/)
  const cited = new Set<number>(),
    missing = new Set<string>()
  for (const match of body.matchAll(/〔第\s*(\d+)\s*行〕/gu)) {
    const n = Number(match[1])
    if (!Number.isSafeInteger(n) || n < 1 || !lines[n - 1]?.trim()) missing.add(match[1])
    else cited.add(n)
  }
  return { lines, cited: [...cited].sort((a, b) => a - b), missing: [...missing] }
}

// Check the exact upstream versions this draft consumed, including transitive
// dependencies. A newly approved upstream result cannot ratify an older draft.
export function approvalBlockers(p: DeliveryProject, step: Step, v: Version) {
  const blockers = new Set<string>()
  const seen = new Set<string>()
  function inspect(target: Step, version: Version) {
    if (seen.has(target.id)) return
    seen.add(target.id)
    for (const dep of target.deps) {
      const parent = p.steps.find((item) => item.id === dep)
      const used = version.inputs[dep]
      const current = parent && latest(p, dep)
      if (!parent || !current || current.number !== used || p.states[dep].phase !== 'approved') {
        blockers.add(dep)
      } else inspect(parent, current)
    }
  }
  inspect(step, v)
  return [...blockers]
}

export function nextApproval(p: DeliveryProject) {
  return p.steps.find((step) => {
    const v = latest(p, step.id)
    return p.states[step.id].phase === 'review' && v && !approvalBlockers(p, step, v).length
  })
}

export function approvalImpact(p: DeliveryProject, id: string) {
  const linked = new Set(descendants(p, id))
  return p.steps.filter(
    (s) => linked.has(s.id) && ['approved', 'review', 'returned'].includes(p.states[s.id].phase),
  )
}

function target65(
  p: DeliveryProject,
  id: string,
  version: number,
  confirmed: boolean,
  allowed: Phase[],
) {
  if (runningSteps(p).size) throw Error('项目仍在执行，请等待执行完成。')
  if (confirmed !== true) throw Error('请先核对本次操作和版本。')
  const step = p.steps.find((s) => s.id === id)
  const v = step && latest(p, id)
  if (!step || !v || version !== v.number || !allowed.includes(p.states[id].phase))
    throw Error('审批版本或状态已变化，请重新核对。')
  return { step, v, state: p.states[id] }
}

export function approveStep(
  p: DeliveryProject,
  id: string,
  version: number,
  confirmed: boolean,
  at = Date.now(),
) {
  const { step, v, state } = target65(p, id, version, confirmed, ['review'])
  if (approvalBlockers(p, step, v).length) throw Error('请先批准当前依赖版本，并重新执行过期的任务。')
  if (approvalEvidence(p.source, v.body).missing.length) throw Error('存在无法定位的原文引用，请先修订。')
  record(p, { type: 'approve', step: id, version, at })
  state.phase = 'approved'
  state.note = ''
}

export function returnStep(
  p: DeliveryProject,
  id: string,
  version: number,
  note: string,
  confirmed: boolean,
  at = Date.now(),
) {
  const { state } = target65(p, id, version, confirmed, ['review', 'approved'])
  if (
    typeof note !== 'string' ||
    !note.trim() ||
    note.length > limits.note ||
    /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\uFFFD\ud800-\udfff]/u.test(note)
  )
    throw Error('请填写不超过 ' + limits.note + ' 字的有效退回意见。')
  const feedback = note.trim()
  record(p, { type: 'return', step: id, version, note: feedback, at })
  state.phase = 'returned'
  state.note = feedback
  invalidate(p, id, at)
}

export function reviseStep(
  p: DeliveryProject,
  id: string,
  version: number,
  body: string,
  confirmed: boolean,
  at = Date.now(),
) {
  const { v } = target65(p, id, version, confirmed, ['review', 'approved', 'returned'])
  if (typeof body !== 'string' || !body.trim() || body.length > limits.body)
    throw Error('请填写不超过 ' + limits.body + ' 字的新正文。')
  const next = body.replace(/\r\n?/g, '\n').trim()
  if (v.body.trim() === next) throw Error('正文尚未修改。')
  return submitVersion(p, id, next, 'manual', at)
}
