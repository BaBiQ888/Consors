import type { OrganizationRole } from '../../../../shared/contracts/organization'

export const tenantRoles: Readonly<Record<OrganizationRole, string>> = {
  owner: '创建者',
  admin: '组织管理员',
  operator: '调度员',
  finance: '财务',
  viewer: '只读成员',
}
export type TenantRole = OrganizationRole
export const tenantActions = {
  create: '创建组织',
  invite: '发送邀请',
  cancel: '撤销邀请',
  join: '接受邀请',
  decline: '拒绝邀请',
  revoke: '移除成员',
  update: '调整成员',
  leave: '退出组织',
  department: '新增部门',
  editDepartment: '调整部门',
  removeDepartment: '删除部门',
  'node.register': '注册执行节点',
  'node.revoke': '撤销执行节点',
  'job.submit': '提交任务',
  'job.cancel': '取消任务',
  'job.complete': '完成任务',
  'billing.checkout': '发起结账',
  'billing.cancel': '取消订阅',
  'billing.sync': '同步账单',
  'billing.portal': '打开计费门户',
}
export const tenantPermissions = { read: '查看', dispatch: '派工', manage: '管理', bill: '计费' }
type Permission = keyof typeof tenantPermissions
// Presentation-only. Buttons on the live page use grants from the service.
export const tenantMatrix: Record<TenantRole, Permission[]> = {
  owner: ['read', 'dispatch', 'manage', 'bill'],
  admin: ['read', 'dispatch', 'manage'],
  operator: ['read', 'dispatch'],
  finance: ['read', 'bill'],
  viewer: ['read'],
}
export type TenantSummary = {
  id: string
  name: string
  role: TenantRole
  version: number
  permissions: Permission[]
}
type Invitation = { id: string; role: TenantRole; expires: number }
export type TenantInbox = {
  tenants: TenantSummary[]
  invitations: (Invitation & { name: string; inviter: string })[]
}
type Department = { id: string; name: string; parent: string | null }
export type TenantMember = { username: string; role: TenantRole; department: string | null; joined: number }
type TenantAudit = {
  seq: number
  at: number
  actor: string
  subject: string | null
  action: keyof typeof tenantActions
  beforeRole: TenantRole | null
  afterRole: TenantRole | null
}
export type TenantDetail = TenantSummary & {
  members: TenantMember[]
  departments: Department[]
  pending: (Invitation & { username: string; department: string | null })[]
  events: TenantAudit[]
}
export function allowedTenantRoles(role: TenantRole): TenantRole[] {
  if (role === 'owner') return ['viewer', 'operator', 'finance', 'admin']
  if (role === 'admin') return ['viewer', 'operator']
  return []
}
export function tenantUnits(departments: Department[], omit?: string) {
  const rows: (Department & { depth: number; path: string })[] = []
  function visit(id: string | null, depth: number, prefix: string) {
    for (const d of departments) {
      if (d.parent !== id || d.id === omit) continue
      const path = prefix + d.name
      rows.push({ ...d, path, depth })
      visit(d.id, depth + 1, path + ' / ')
    }
  }
  visit(null, 0, '')
  return rows
}
export function tenantReport(events: TenantAudit[]) {
  const aliases = new Map<string, string>()
  function alias(user: string) {
    if (!aliases.has(user)) aliases.set(user, '账号 ' + (aliases.size + 1))
    return aliases.get(user)
  }
  return {
    version: 1,
    events: events.map(({ seq, at, actor, subject, action, beforeRole, afterRole }) => ({
      seq,
      at,
      actor: alias(actor),
      subject: subject ? alias(subject) : null,
      action,
      beforeRole,
      afterRole,
    })),
  }
}
