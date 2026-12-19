import type { Seed } from './workspace'

export const statusLabels = {
  queued: '排队中',
  running: '整理中',
  done: '已交稿',
  failed: '未完成',
  stopped: '已停止',
}
export const choices = [
  [0, '尽快执行'],
  [60, '1 分钟后'],
  [3600, '1 小时后'],
  [86400, '24 小时后'],
] as const
export type WorkspaceRef = { id: string; version: number }
export type Draft = {
  id: string
  title: string
  goal: string
  text: string
  delay: number
  workspaceRef?: WorkspaceRef
}
export type Job = Omit<Draft, 'delay' | 'text'> & {
  status: keyof typeof statusLabels
  created: number
  due: number
  updated: number
  size: number
  body?: string
}
export const active = (job: Job) => job.status === 'queued' || job.status === 'running'
export const jobId = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('')
const goal = '整理要点、行动和风险，标注原文行号。'
export function newDraft(seed?: Seed): Draft {
  const source = seed?.name === '消息定位' ? undefined : seed
  return {
    id: jobId(),
    title: source?.name || '',
    goal: source?.goal || goal,
    text: source?.text || '',
    delay: 0,
    ...(source?.workspaceRef ? { workspaceRef: source.workspaceRef } : {}),
  }
}
export function sample(): Draft {
  return newDraft({
    name: '山雀展厅 · 开放日准备（虚构）',
    goal,
    text: '开放日安排在下周五，地点为山雀展厅。\n林夏负责周三前提交到访名单。\n展台布置尚未确认，存在延期风险。',
  })
}
export function issue(d: Draft) {
  if (!d.title.trim() || d.title.length > 150 || /[\r\n\t]/.test(d.title))
    return '请填写 1 至 150 字的单行标题。'
  if (!d.goal.trim() || d.goal.length > 300 || /[\r\n\t]/.test(d.goal))
    return '请填写 1 至 300 字的单行目标。'
  if (!d.text.trim() || d.text.length > 12000) return '请填写 1 至 12000 字的正文。'
  if (
    /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u202a-\u202e\u2066-\u2069\ud800-\udfff\ufffd]/u.test(
      d.text + d.goal + d.title,
    )
  )
    return '请先移除控制字符或无效文字。'
  if (!choices.some(([n]) => n === d.delay)) return '请选择允许的执行时间。'
  return ''
}

export function download(job: Job) {
  if (!job.body || job.status !== 'done') throw Error('尚无可下载的正文。')
  const a = document.createElement('a')
  const url = URL.createObjectURL(new Blob([job.body], { type: 'text/markdown;charset=utf-8' }))
  a.href = url
  a.download = '云端任务-' + job.id.slice(-8) + '.md'
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
