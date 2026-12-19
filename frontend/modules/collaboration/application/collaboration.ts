import { cloudPost, currentSession } from '../../platform/application/cloud'
import type { Seed } from '../../platform/application/workspace'

export const roles = { owner: '发起人', editor: '协作者', viewer: '只读成员' }
export const states = {
  open: '待分配',
  working: '进行中',
  review: '待验收',
  changes: '待修改',
  done: '已验收',
}
export const activities = {
  create: '新建工作单',
  invite: '发出邀请',
  cancelInvite: '取消邀请',
  join: '加入协作',
  revoke: '移除成员',
  assign: '分配负责人',
  comment: '留言',
  submit: '提交交付',
  return: '退回修改',
  approve: '通过验收',
}
export const example = {
  title: '青禾书店 · 新书沙龙',
  goal: '提炼活动要点、行动和风险，保留原文行号。',
  text: '青禾书店计划周六举办新书沙龙，场地为一层阅读区。\n小周负责周四前提交活动海报，阿遥负责周五前核对报名名单。\n现场座位上限为 40 人。\n嘉宾摄影授权尚未确认，不可对外发布照片。',
}
export type Role = keyof typeof roles
export type Summary = {
  id: string
  title: string
  state: keyof typeof states
  version: number
  updated: number
  revision: number
  creator: string
  assignee: string | null
  role: Role
}
type Member = { username: string; role: Role }
type Invite = { id: string; role: Exclude<Role, 'owner'>; expires: number }
export type Inbox = { items: Summary[]; invitations: (Invite & { creator: string })[] }
export type Order = Summary & {
  goal: string
  text: string
  delivery: string
  members: Member[]
  pending: (Invite & { username: string })[]
  history: {
    username: string
    at: number
    op: keyof typeof activities
    version: number
    note: string
  }[]
  drafts: { username: string; at: number; revision: number; body: string }[]
}
export const canDeliver = (item: Summary, name: string) =>
  item.role === 'editor' &&
  item.assignee === name &&
  (item.state === 'working' || item.state === 'changes')
export const refOf = ({ id, version }: Summary) => ({ id, version })
export function startDraft(seed?: Seed) {
  if (!seed || seed.workspaceRef || seed.name === '消息定位')
    return { title: '', goal: '', text: '' }
  return {
    title: seed.name.replace(/[\t\r\n]+/g, ' '),
    goal: seed.goal?.replace(/[\t\r\n]+/g, ' ') || '提炼资料要点并核对出处。',
    text: seed.text,
  }
}
export function targetOf(seed?: Seed) {
  const id = seed?.workspaceRef?.id || (seed?.name === '消息定位' ? seed.text : '')
  return /^[a-f0-9]{32}$/.test(id) ? id : ''
}
export async function collab<T>(token: string, op: string, params: object, signal: AbortSignal) {
  if (!token || currentSession()?.session !== token) throw Error('登录已变更，请重新打开多人协作。')
  const value = await cloudPost<T>({ ...params, action: 'collab', session: token, op }, signal)
  signal.throwIfAborted()
  if (currentSession()?.session !== token) throw Error('登录已变更，请重新打开多人协作。')
  return value
}
