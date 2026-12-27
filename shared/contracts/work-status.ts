import type { WorkOrigin } from './handoff.ts'
// Public read model v1. Source IDs are operator-supplied navigation context,
// never proof of ownership or permission to fetch another document.
export const workStates = Object.freeze([
  'queued',
  'running',
  'waiting',
  'approval',
  'budget',
  'uncertain',
  'done',
  'history',
  'help',
  'failed',
  'stopped',
])
// Optional on older v1 servers. Only a completed root can carry a delivery decision.
export type WorkDelivery = 'pending' | 'accepted' | 'returned' | 'none'

// A desk displays one current step and the latest eligible root delivery.
// This is a read-only excerpt, never a version token for an approval.
export interface DeskRow {
  owner: string
  root: string
  label: string
  step: string
  updated: number
  excerpt?: string
}
export const deskExcerptLimit = 1200
export const deskHistoryLimit = 12
export const deskReadingLimit = 16000

// Persisted duty receipt values. The ledger, the work-status index and the
// browser panels read the same lists so a new value cannot reach one of them alone.
export const dutyKinds = Object.freeze([
  'private',
  'agent',
  'mission',
  'delegate',
  'audit',
  'reply',
  'article',
  'cover',
  'revision',
] as const)
export type DutyKind = (typeof dutyKinds)[number]
export const dutyPhases = Object.freeze([
  'queued',
  'running',
  'calling',
  'designing',
  'budget',
  'done',
  'needsInput',
  'failed',
  'uncertain',
  'cancelled',
] as const)
export type DutyPhase = (typeof dutyPhases)[number]

// One wording per state. Queued, budget, uncertain, failed and stopped read the
// same for duty receipts and autonomous work orders on every page.
const sharedPhaseLabels = {
  queued: '排队中',
  budget: '等待额度',
  uncertain: '待核对回执',
  failed: '执行失败',
  stopped: '已停止',
} as const
export const dutyPhaseLabels: Readonly<Record<DutyPhase, string>> = Object.freeze({
  queued: sharedPhaseLabels.queued,
  running: '执行中',
  calling: '模型响应中',
  designing: '封面排版中',
  budget: sharedPhaseLabels.budget,
  done: '已交付',
  needsInput: '待补资料',
  failed: sharedPhaseLabels.failed,
  uncertain: sharedPhaseLabels.uncertain,
  cancelled: sharedPhaseLabels.stopped,
})
export const orderPhaseLabels = Object.freeze({
  queued: sharedPhaseLabels.queued,
  thinking: '选择下一步',
  running: '执行工具中',
  waiting: '等待协作',
  listening: '等待新证据',
  approval: '等待工具确认',
  uncertain: sharedPhaseLabels.uncertain,
  help: '已求助',
  done: '已交稿',
  stopped: sharedPhaseLabels.stopped,
})
export const workOrigins = Object.freeze({
  private: '私聊',
  agent: '智能处理',
  audit: '资料核查',
  revision: '项目返工',
  chat: '项目群聊',
  meeting: '智能会议',
  team: '团队协作',
  mission: '目标派工',
  delegate: '主管托管',
  schedule: '周期任务',
})
const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value)

export function goalProjectId(value: unknown): value is string {
  return typeof value === 'string' && /^goal-[a-zA-Z0-9]{1,59}$/.test(value)
}

// Generic teams have no common project budget. Only a versioned goal
// project or an existing project/meeting/plan can group multiple orders.
export function entryBudgetTarget(origin?: WorkOrigin) {
  if (!origin?.version) return
  if (origin.kind === 'team') return goalProjectId(origin.id) ? origin.id : undefined
  if (['chat', 'revision', 'meeting', 'schedule'].includes(origin.kind)) return origin.id
}

export function validWorkOrigin(input: unknown): input is WorkOrigin {
  if (!record(input)) return false
  const value = input
  return (
    Object.keys(value).every((k) => ['kind', 'id', 'version', 'topic'].includes(k)) &&
    (!Object.hasOwn(value, 'version') ||
      (typeof value.version === 'string' && /^[a-f0-9]{64}$/.test(value.version))) &&
    (!Object.hasOwn(value, 'topic') ||
      (value.kind === 'meeting' && typeof value.topic === 'number' && Number.isInteger(value.topic) && value.topic >= 0 && value.topic <= 3)) &&
    Object.hasOwn(value, 'kind') &&
    Object.hasOwn(value, 'id') &&
    typeof value.kind === 'string' &&
    Object.hasOwn(workOrigins, value.kind) &&
    typeof value.id === 'string' &&
    /^[A-Za-z0-9_-]{1,64}$/.test(value.id)
  )
}
