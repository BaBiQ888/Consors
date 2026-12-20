import type { WorkTask } from './types.ts'
import type { WorkRequest } from './continuation.ts'
import {
  delivered, deliveryBlocker, feedbackIssue, materialIssue, openDeliveryRoots,
} from '../../../../../shared/contracts/work-order.ts'
import { sameSource, sameWork } from './continuation.ts'
import { check, exact, id } from './schema.ts'
import { hash } from './turns.ts'

interface Rework {
  reworkOf: string
  deliveryVersion: string
  feedback: string
  includeDraft?: boolean
}

const version = (s: unknown): s is string => typeof s === 'string' && /^[0-9a-f]{64}$/.test(s)

// A board revision also changes on unrelated work. Bind confirmation only to
// the delivered content in this scope. Reviewing it leaves this token stable.
export function deliveryVersion(key: string, task: WorkTask | undefined) {
  if (key && delivered(task))
    return hash([key, task.id, task.created, task.fingerprint, task.owner, task.goal, task.result])
}

function match(tasks: WorkTask[], key: string, previous: string, token: unknown) {
  const task = tasks.find((t) => t.id === previous)
  check(task && version(token) && deliveryVersion(key, task) === token, '交稿版本已变化，请刷新并重新核对。')
  return task
}

export function acceptDelivery(tasks: WorkTask[], key: string, d: unknown) {
  check(
    exact(d, ['client', 'company', 'op', 'id', 'deliveryVersion', 'approved']) &&
      id(d.id) && d.approved === true,
    '请确认要验收的交稿。',
  )
  const task = match(tasks, key, d.id, d.deliveryVersion)
  if (task.review?.decision === 'accepted') return false
  const issue = deliveryBlocker(task, tasks)
  check(!issue, issue)
  task.review = { decision: 'accepted', at: Date.now() }
  return true
}

// Canonicalize before testing a replay. Checking the predecessor first would
// incorrectly reject a successful request after removal or a lost response.
export function reworkFields(d: Record<string, unknown>): Rework | undefined {
  const { reworkOf, deliveryVersion, feedback, includeDraft } = d
  check(
    [d.review, d.reworkSeal, d.priorDraft, d.draftRead].every((v) => v === undefined),
    '验收记录和旧稿由服务保管。',
  )
  if (d.op !== 'rework') {
    check([reworkOf, deliveryVersion, feedback, includeDraft].every((v) => v === undefined),
      '请使用退回返工入口。')
    return
  }
  check(
    id(reworkOf) && reworkOf !== d.id && version(deliveryVersion) &&
      (includeDraft === undefined || (includeDraft === true && d.engine === 'model')),
    '请核对返工来源、交稿版本和旧稿授权。',
  )
  const issue = feedbackIssue(feedback)
  check(!issue && typeof feedback === 'string', issue)
  return { reworkOf, deliveryVersion, feedback, ...(includeDraft ? { includeDraft } : {}) }
}

export function priorDelivery(tasks: WorkTask[], key: string, order: WorkRequest & Rework) {
  const previous = match(tasks, key, order.reworkOf, order.deliveryVersion)
  const issue = deliveryBlocker(previous, tasks) ||
    (order.engine === 'local' ? materialIssue(previous, order.source) : '')
  check(!issue, issue)
  check(sameWork(previous, order), '返工须保留原负责人、工作目标和执行方式。')
  if (order.includeDraft) check(validDraft(previous.result), '原交稿无法作为授权旧稿。')
  return previous
}

export const validDraft = (s: unknown) => typeof s === 'string' && s.length <= 30000 && !!s.trim() && !s.includes('\0')

// Detect a damaged snapshot on restart even when its predecessor was cleared.
// This checksum is not a credential and never goes to the browser or model.
const seal = (key: string, t: WorkTask) =>
  hash([key, t.id, t.fingerprint, t.owner, t.goal, t.engine, t.reworkOf, t.feedback, t.includeDraft, t.priorDraft])

export function linkDelivery(key: string, previous: WorkTask, task: WorkTask, fields: Rework) {
  previous.review = { decision: 'returned', successor: task.id, at: task.created }
  task.reworkOf = fields.reworkOf
  task.feedback = fields.feedback
  if (fields.includeDraft) {
    task.includeDraft = true
    task.priorDraft = previous.result
  }
  task.reworkSeal = seal(key, task)
}

const hasRework = (t: WorkTask) => t.reworkOf !== undefined || t.feedback !== undefined ||
  t.includeDraft !== undefined || t.priorDraft !== undefined || t.reworkSeal !== undefined

export function checkDeliveries(tasks: WorkTask[], key: string, wasRemoved?: (id: string) => boolean) {
  if (!tasks.some((t) => t.review !== undefined || hasRework(t))) return
  const positions = new Map(tasks.map((t, i) => [t.id, i]))
  const open = openDeliveryRoots(tasks)
  const returned = new Set<string>()
  for (const [i, task] of tasks.entries()) {
    const { review, reworkOf, includeDraft, priorDraft } = task
    if (review !== undefined) {
      check(delivered(task) && !open.has(task.id) && Number.isSafeInteger(review?.at) && review.at >= 0)
      if (review.decision === 'accepted') check(exact(review, ['decision', 'at']))
      else {
        const next = review.successor
        check(exact(review, ['decision', 'at', 'successor']) && review.decision === 'returned' && id(next))
        const pos = positions.get(next)
        if (pos === undefined) check(!wasRemoved || wasRemoved(next))
        else check(pos > i && tasks[pos]?.reworkOf === task.id && tasks[pos].created === review.at)
      }
    }
    if (!hasRework(task)) continue
    check(!task.parent && task.id === task.root && id(reworkOf) && !returned.has(reworkOf) &&
      (!task.origin || task.origin.version) && task.continuedFrom === undefined && !feedbackIssue(task.feedback))
    returned.add(reworkOf)
    if (includeDraft === undefined) check(priorDraft === undefined)
    else check(includeDraft === true && task.engine === 'model' && validDraft(priorDraft))
    check(version(task.reworkSeal) && (!wasRemoved || task.reworkSeal === seal(key, task)))
    const pos = positions.get(reworkOf)
    if (pos === undefined) check(!wasRemoved || wasRemoved(reworkOf))
    else {
      const previous = tasks[pos]
      check(previous && pos < i && previous.review?.successor === task.id && sameWork(previous, task) && sameSource(previous, task))
      if (includeDraft) check(previous.result === priorDraft)
      if (task.engine === 'local') check(!materialIssue(previous, task.source))
    }
  }
}
