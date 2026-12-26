import { object } from './cloud.ts'
import type { OrganizationRole as Role, AssignableRole } from '../../../../../shared/contracts/organization.ts'
export type { Role, AssignableRole }
export type Permission = 'manage' | 'read' | 'dispatch' | 'bill'
export interface Principal {
  tenant: string
  user: string
  role: Role
}
export const validId = (v: unknown): v is string =>
  typeof v === 'string' && /^[0-9a-f]{32}$/.test(v)
export const hours24 = 86400000
const roles: Record<Role, Permission[]> = {
  owner: ['read', 'dispatch', 'manage', 'bill'],
  admin: ['read', 'dispatch', 'manage'],
  operator: ['read', 'dispatch'],
  finance: ['read', 'bill'],
  viewer: ['read'],
}
const regular = ['viewer', 'operator']
export const canAssign = (actor: Role | undefined, role: unknown): role is AssignableRole =>
  typeof role === 'string' &&
  (regular.includes(role) || (actor === 'owner' && ['admin', 'finance'].includes(role)))
const servicePermissions = new Map<string, Permission>([
  ['node.register', 'manage'],
  ['node.revoke', 'manage'],
  ['job.submit', 'dispatch'],
  ['job.cancel', 'dispatch'],
  ['job.complete', 'dispatch'],
  ['billing.checkout', 'bill'],
  ['billing.cancel', 'bill'],
  ['billing.sync', 'bill'],
  ['billing.portal', 'bill'],
])
const operations = {
  create: ['name'],
  list: [],
  get: ['tenant'],
  join: ['invitation'],
  decline: ['invitation'],
  invite: ['tenant', 'version', 'username', 'role', 'department'],
  cancel: ['tenant', 'version', 'invitation'],
  revoke: ['tenant', 'version', 'username'],
  update: ['tenant', 'version', 'username', 'role', 'department'],
  leave: ['tenant', 'version'],
  department: ['tenant', 'version', 'name', 'parent'],
  editDepartment: ['tenant', 'version', 'id', 'name', 'parent'],
  removeDepartment: ['tenant', 'version', 'id'],
}

export function check(
  ok: unknown,
  message = '请核对组织操作和输入内容。',
  status = 400,
): asserts ok {
  if (!ok) throw Object.assign(Error(message), { name: 'CloudError', status })
}
export function name(value: unknown) {
  check(typeof value === 'string' && value.length <= 128)
  const clean = value.normalize('NFKC').trim()
  check(
    clean &&
      clean.length <= 48 &&
      clean.isWellFormed() &&
      !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\ufffd]/u.test(clean),
    '名称限 1 至 48 个字符，须为单行可见文字。',
  )
  return clean
}
export const denied = '已离开该组织，或没有本次操作权限。'
export const missingInvite = '邀请已失效或不属于当前账号。'
export const changed = '组织已更新，请刷新并核对新版本后再操作。'

export const permissions = (role: Role) => (Object.hasOwn(roles, role) ? [...roles[role]] : [])
export const may = (role: Role | undefined, permission: Permission) =>
  role !== undefined && Object.hasOwn(roles, role) && roles[role].includes(permission)
export const auditPermission = (event: string) => servicePermissions.get(event)
const known = (op: unknown): op is keyof typeof operations =>
  typeof op === 'string' && Object.hasOwn(operations, op)
export interface MembershipCommand {
  op: keyof typeof operations
  id?: unknown
  name?: unknown
  tenant?: unknown
  invitation?: unknown
  username?: unknown
  version?: unknown
  role?: unknown
  department?: unknown
  parent?: unknown
}
export function validateCommand(cmd: unknown): asserts cmd is MembershipCommand {
  check(object(cmd) && known(cmd.op))
  const allowed: string[] = operations[cmd.op]
  check(Object.keys(cmd).every((k) => k === 'op' || allowed.includes(k)))
}

export interface Tenant {
  id: string
  name: string
  version: number
}
export interface TenantMembership extends Tenant {
  role: Role
}
export interface Member {
  role: Role
  department: string | null
}
export interface Unit {
  id: string
  name: string
  parent: string | null
}
export interface Invitation {
  tenant: string
  issuer: string
  role: AssignableRole
  department: string | null
}
export interface MembershipList {
  tenants: TenantMembership[]
  invitations: {
    id: string
    name: string
    role: AssignableRole
    expires: number
    inviter: string
  }[]
}
export interface TenantDetails {
  org: Tenant
  departments: Unit[]
  members: (Member & { username: string; joined: number })[]
  pending: (Member & { id: string; username: string; expires: number })[]
  events: {
    seq: number
    at: number
    actor: string
    action: string
    subject: string | null
    beforeRole: Role | null
    afterRole: Role | null
  }[]
}
export interface MembershipRepository {
  run<T>(work: () => T, read: boolean): T
  member(user: string, tenant: string): Member | undefined
  record(
    tenant: string,
    actor: string,
    action: string,
    subject?: string | null,
    from?: Role | null,
    to?: Role | null,
  ): void
  assign(user: string, tenant: string, role: Role, department: string | null): void
  change(tenant: string): void
  list(user: string): MembershipList
  details(tenant: string, manage: boolean): TenantDetails
  userByAccount(key: string): { id: string } | undefined
  isUser(id: string): boolean
  tenantCount(user: string): number
  hasUnit(tenant: string, id: string): boolean
  units(tenant: string): Unit[]
  unitOccupied(tenant: string, id: string): boolean
  removeUnit(tenant: string, id: string): void
  createUnit(tenant: string, id: string, label: string, parent: string | null): void
  updateUnit(tenant: string, id: string, label: string, parent: string | null): void
  invitation(invitation: string, owner: string): Invitation | undefined
  decide(tenant: string, invitation: string, owner: string): void
  create(id: string, label: string): void
  version(tenant: string): number
  expire(tenant: string): void
  cancelIssued(tenant: string, user: string): void
  removeMember(tenant: string, user: string): void
  pending(tenant: string, invitation: string): { role: AssignableRole; target: string } | undefined
  cancel(tenant: string, invitation: string): void
  invited(tenant: string, target: string): boolean
  size(tenant: string): number
  invitationCount(target: string): number
  invite(
    id: string,
    tenant: string,
    owner: string,
    target: string,
    role: AssignableRole,
    department: string | null,
    expires: number,
  ): void
  updateMember(
    tenant: string,
    target: string,
    role: AssignableRole,
    department: string | null,
  ): void
}
