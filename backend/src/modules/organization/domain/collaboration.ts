import { integer, object } from './cloud.ts'
export const validId = (v: unknown): v is string =>
  typeof v === 'string' && /^[a-f0-9]{32}$/.test(v)
export const validVersion = (v: unknown): v is number => integer(v) && v > 0
export const lifetime = 24 * 60 * 60 * 1000
export function check(ok: unknown, message = '请核对协作操作和字段。', status = 400): asserts ok {
  if (!ok) throw Object.assign(Error(message), { name: 'CloudError', status })
}
export const missing = '找不到这份工作单或访问权限已撤销。'
export const changed = '工作单已有更新，请刷新并检查变更后再操作。'
export const denied = '当前成员无权执行这项操作。'
export function field(s: unknown, n: number, multiline = false) {
  check(
    typeof s === 'string' &&
      s.length <= n &&
      s.trim() &&
      s.isWellFormed() &&
      !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u202a-\u202e\u2066-\u2069\ufffd]/u.test(s) &&
      (multiline || !/[\n\t\r]/.test(s)),
    '请检查内容。限 ' + n + ' 字，不可留空或含无效字符。',
  )
  return multiline ? s.replace(/\r\n?/g, '\n') : s.trim()
}

export function writable(row: Order, actor: string, version: unknown) {
  check(row.role === 'editor' && row.assignee === actor, denied, 403)
  check(row.version === version, changed, 409)
  check(['working', 'changes'].includes(row.state), '当前阶段不能交稿。', 409)
}

export const commands = {
  create: ['title', 'goal', 'text'],
  list: [],
  get: ['id'],
  join: ['id'],
  decline: ['id'],
  invite: ['id', 'version', 'username', 'role'],
  cancelInvite: ['id', 'version', 'invitation'],
  assign: ['id', 'version', 'username'],
  revoke: ['id', 'version', 'username'],
  submit: ['id', 'version', 'text'],
  comment: ['id', 'version', 'text'],
  return: ['id', 'version', 'text'],
  approve: ['id', 'version'],
  delete: ['id', 'version'],
}
export const noticeNames = {
  join: '新成员已加入',
  assign: '负责人已更新',
  comment: '有新讨论',
  submit: '协作稿已提交',
  return: '协作稿已退回',
  approve: '协作稿已验收',
  revoke: '成员权限已更新',
}

export type WorkOp = keyof typeof commands
export type WorkRole = 'owner' | 'editor' | 'viewer'
type InviteRole = Exclude<WorkRole, 'owner'>
export interface WorkSummary {
  id: string
  title: string
  state: 'open' | 'working' | 'changes' | 'review' | 'done'
  version: number
  updated: number
  revision: number
  role: WorkRole
  creator: string
  assignee: string | null
}
export interface Order extends WorkSummary {
  goal: string
  material: string
}
export interface WorkInvitation {
  id: string
  role: InviteRole
  expires: number
  creator: string
}
export interface OrderDetails {
  members: { username: string; role: WorkRole }[]
  pending: { id: string; username: string; expires: number; role: InviteRole }[]
  history: { username: string; version: number; at: number; op: WorkOp; note: string }[]
  drafts: { username: string; at: number; revision: number; body: string }[]
}
export interface NoticeEvent extends Pick<WorkSummary, 'role' | 'assignee' | 'state' | 'version'> {
  work: string
  at: number
  op: keyof typeof noticeNames
  latest: number | boolean
}
export interface CollaborationRepository {
  run<T>(work: () => T, readOnly: boolean): T
  current(actor: string, id: string): Order | undefined
  inbox(actor: string, now: number): WorkInvitation[]
  items(actor: string): WorkSummary[]
  summary(actor: string, id: string): WorkSummary
  members(id: string): OrderDetails['members']
  pending(id: string, now: number): OrderDetails['pending']
  history(id: string): OrderDetails['history']
  drafts(id: string): OrderDetails['drafts']
  events(actor: string): NoticeEvent[]
  record(id: string, version: number, actor: string, op: WorkOp, note: string, at: number): void
  participations(actor: string): number
  user(key: string): { id: string; display: string } | undefined
  expire(now: number): void
  created(actor: string): number
  create(
    code: string,
    actor: string,
    title: string,
    goal: string,
    material: string,
    now: number,
  ): void
  invitation(id: string, actor: string, now: number): { work: string; role: InviteRole } | undefined
  decide(id: string): void
  status(id: string): Pick<WorkSummary, 'version' | 'state'> | undefined
  join(id: string, actor: string, role: InviteRole, version: number, now: number): void
  remove(id: string): void
  member(id: string, target: string): { role: WorkRole } | undefined
  invited(id: string, target: string): boolean
  size(id: string): number
  invitationCount(target: string): number
  invite(invitation: string, id: string, target: string, role: InviteRole, expires: number): void
  cancel(id: string, invitation: string): boolean
  revoke(id: string, member: string): void
  submit(id: string, revision: number, now: number, actor: string, body: string): void
  clearInvites(id: string): void
  save(row: Order, now: number): boolean
}

export function operation(op: unknown): op is WorkOp {
  return typeof op === 'string' && Object.hasOwn(commands, op)
}

export function validateRef(ref: unknown): asserts ref is { id: string; version: number } {
  check(
    object(ref) && Object.keys(ref).length === 2 && validId(ref.id) && validVersion(ref.version),
  )
}
