import type { Seed } from './workspace'
import { uid } from '../../../../shared/domain/office/journal'

export type DispatchKind = 'seats' | 'summary'
export const dispatchModes = { seats: '两厅预约核算', summary: '按目标摘录原句' }
export const dispatchStatus = {
  queued: '排队中',
  running: '执行中',
  done: '已交付',
  failed: '未完成',
  cancelled: '已取消',
}
export type DispatchJob = {
  id: string
  name: string
  status: keyof typeof dispatchStatus
  kind: DispatchKind
  created: number
  updated: number
  attempts: number
  node: string | null
  until: number | null
  reason: string | null
  text: string
}
export type DispatchNode = { id: string; name: string; seen: number | null; revoked: boolean }
export type DispatchQueue = {
  jobs: DispatchJob[]
  nodes: DispatchNode[]
  now: number
  next: string | null
  dispatch: boolean
  manage: boolean
}
export type DispatchDraft = { name: string; text: string; goal: string; kind: DispatchKind; requestId: string }
export function dispatchDraft(seed?: Seed): DispatchDraft {
  const text = seed?.text ?? ''
  return {
    name: seed?.name ?? '',
    text,
    goal: seed?.goal ?? '',
    kind: /东厅\s*可预约/u.test(text) && /西厅\s*可预约/u.test(text) ? 'seats' : 'summary',
    requestId: uid(),
  }
}
export const dispatchPending = (j: DispatchJob) => j.status === 'queued' || j.status === 'running'
export function dispatchProblem({ name, text, goal }: DispatchDraft) {
  if (!name.trim() || name.length > 160 || /[\n\r\t]/.test(name))
    return '请填写单行资料名，最多 160 字。'
  if (!goal.trim() || goal.length > 500) return '请填写任务目标，最多 500 字。'
  if (!text.trim() || text.length > 12000) return '请提供任务原文，最多 12,000 字。'
  return ''
}
