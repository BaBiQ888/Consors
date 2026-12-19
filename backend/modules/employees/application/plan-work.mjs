import { check, exact, id, text } from '../domain/schema.mjs'

export const planWork = 'plan_work'
const maxParts = 4
const lastVersion = 3
const minimum = (base) => (base === 0 ? 2 : 1)
const field = (s, n) => text(s, n) && !s.includes('\ufffd')
const title = (s) => field(s, 48) && s === s.trim() && !/[\r\n\u0085\u2028\u2029]/u.test(s)
const outcomes = new Set(['done', 'help', 'stopped', 'withheld'])

const canPlan = (task) =>
  !task.parent &&
  task.root === task.id &&
  (task.engine === 'model' || (task.engine === 'local' && task.negotiation === true))

export function planTool(base, message) {
  return {
    name: planWork,
    kind: 'team',
    description:
      '拆分或调整本单工作。首版分给不同同事，后续只发新增或需要调整的分项，沿用同名 part 替换旧结果。最多 4 项、3 版。每人只收到自己的分项、要求和本单原文。',
    parameters: {
      type: 'object',
      properties: {
        base: { type: 'integer', enum: [base], description: '本次调整前的版本号' },
        reason: { type: 'string', minLength: 1, maxLength: 400, description: '分工依据或调整原因' },
        requests: {
          type: 'array',
          minItems: minimum(base),
          maxItems: maxParts,
          items: {
            ...message,
            properties: {
              part: {
                type: 'string',
                minLength: 1,
                maxLength: 48,
                description: '稳定的单行分项名',
              },
              ...message.properties,
            },
            required: ['part', 'to', 'text'],
          },
        },
      },
      required: ['base', 'reason', 'requests'],
      additionalProperties: false,
    },
  }
}

// Validate the wire shape even on replay. A reused call ID must match the
// original revision before the current-version check for new calls.
export function planRequests(args) {
  const { base, reason, requests } = args
  check(
    exact(args, ['base', 'reason', 'requests']) &&
      Number.isInteger(base) &&
      base >= 0 &&
      base < lastVersion &&
      field(reason, 400) &&
      Array.isArray(requests) &&
      requests.length >= minimum(base) &&
      requests.length <= maxParts,
    '请核对分工版本、依据和分项数量。',
  )
  const peers = new Set()
  const parts = new Set()
  for (const item of requests) {
    check(
      exact(item, ['part', 'to', 'text']) &&
        title(item.part) &&
        id(item.to) &&
        field(item.text, 1200),
      '请核对分项名、同事和工作要求。',
    )
    check(!parts.has(item.part) && !peers.has(item.to), '同一版分项和收件人不得重复。')
    parts.add(item.part)
    peers.add(item.to)
  }
  return requests
}

// Only the root journal is authoritative. Validate each group in order,
// retaining at most four live assignments, including unrevised earlier ones.
export function planState(task) {
  if (!Array.isArray(task?.history)) return null
  const parts = new Map()
  const calls = new Set()
  const peers = new Set()
  let version = 0,
    call,
    size = 0,
    replies = 0
  for (const e of task.history) {
    if (!e || typeof e !== 'object') return null
    if (e.type === 'plan') {
      if (
        e.name !== planWork ||
        !canPlan(task) ||
        !Array.isArray(task.team) ||
        !task.team.includes(task.owner) ||
        e.version !== version + 1 ||
        e.version > lastVersion ||
        !field(e.call, 256) ||
        calls.has(e.call) ||
        !field(e.text, 400) ||
        (version && (!size || replies !== size))
      )
        return null
      version = e.version
      call = e.call
      calls.add(call)
      peers.clear()
      size = replies = 0
      continue
    }
    if (e.name !== planWork || !['sent', 'reply'].includes(e.type)) continue
    if (!version || e.call !== call || e.version !== version || !title(e.part)) return null
    const current = parts.get(e.part)
    if (e.type === 'sent') {
      if (
        replies ||
        current?.sent.version === version ||
        peers.has(e.peer) ||
        !id(e.peer) ||
        e.peer === task.owner ||
        !task.team.includes(e.peer) ||
        !field(e.text, 1200) ||
        !Number.isInteger(e.batchSize) ||
        e.batchSize < minimum(version - 1) ||
        e.batchSize > maxParts ||
        (size && size !== e.batchSize) ||
        peers.size >= e.batchSize
      )
        return null
      size = e.batchSize
      peers.add(e.peer)
      parts.set(e.part, { sent: e })
      if (parts.size > maxParts) return null
    } else {
      if (
        !size ||
        peers.size !== size ||
        current?.sent.call !== call ||
        current.sent.peer !== e.peer ||
        current.reply ||
        !outcomes.has(e.outcome) ||
        typeof e.text !== 'string' ||
        !e.text.trim()
      )
        return null
      current.reply = e
      replies++
    }
  }
  if (version && (!size || peers.size !== size)) return null
  return { version, call, parts, complete: replies === size }
}

export function nextPlan(task) {
  if (!canPlan(task)) return
  const plan = planState(task)
  if (plan?.complete && plan.version < lastVersion) return plan
}

export function checkRevision(task, args) {
  const plan = nextPlan(task)
  check(plan && plan.version === args.base, '分工版本已变化、回信尚未收齐或已达上限。')
  const parts = new Set(plan.parts.keys())
  for (const item of args.requests) parts.add(item.part)
  check(parts.size <= maxParts, '本单最多保留四项分工。')
}
