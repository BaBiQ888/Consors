import { randomBytes } from 'node:crypto'

import {
  type MembershipCommand,
  type MembershipRepository,
  type Permission,
  type Principal,
  type TenantMembership,
  canAssign,
  permissions,
  may,
  auditPermission,
  check,
  name,
  validId,
  denied,
  missingInvite,
  changed,
  hours24,
  validateCommand,
} from '../domain/membership.ts'
const uid = () => randomBytes(16).toString('hex')

export function openMembership(
  store: MembershipRepository,
  clock: () => number,
  onPermissionsChanged: (tenant: string) => void,
) {
  const { member, record, assign, change } = store
  function require(user: string, tenant: unknown, permission: Permission): Principal {
    check(validId(tenant) && typeof user === 'string', denied, 403)
    const row = member(user, tenant)
    check(row && may(row.role, permission), denied, 403)
    return { tenant, user, role: row.role }
  }
  function audit(owner: string, tenant: string, event: string) {
    const permission = auditPermission(event)
    check(permission, '无效的审计事件。')
    require(owner, tenant, permission)
    record(tenant, owner, event)
  }
  function lookup(username: unknown) {
    check(typeof username === 'string' && username.length <= 128)
    const key = username.normalize('NFKC').trim()
    check(/^[\p{L}\p{N}._-]{2,32}$/u.test(key), '请填写正确的同步站账号。')

    const user = store.userByAccount(key.toLowerCase())
    check(user, '找不到该同步站账号，请核对后重试。', 404)
    return user.id
  }
  function summary(row: TenantMembership) {
    return { ...row, permissions: permissions(row.role) }
  }
  function list(user: string) {
    const { tenants, invitations } = store.list(user)
    return { tenants: tenants.map(summary), invitations }
  }
  function details(user: string, value: unknown) {
    const { role, tenant } = require(user, value, 'read')

    const { org, departments, members, pending, events } = store.details(
      tenant,
      may(role, 'manage'),
    )
    return { tenant: { ...summary({ ...org, role }), departments, members, pending, events } }
  }
  function ensureCapacity(user: string) {
    check(store.tenantCount(user) < 32, '每个账号最多加入 32 个组织。', 409)
  }
  function unit(tenant: string, id: unknown) {
    if (id === null || id === undefined) return null
    check(validId(id) && store.hasUnit(tenant, id), '部门不可用，请刷新。', 409)
    return id
  }
  function inviteDecision(owner: string, cmd: MembershipCommand) {
    const { invitation, op } = cmd
    check(validId(invitation), missingInvite, 404)

    const item = store.invitation(invitation, owner)
    check(item, missingInvite, 404)
    const { issuer, tenant, role, department } = item
    const issuerRole = member(issuer, tenant)?.role
    check(may(issuerRole, 'manage') && canAssign(issuerRole, role), missingInvite, 404)

    store.decide(tenant, invitation, owner)
    if (op === 'join') {
      ensureCapacity(owner)
      check(!member(owner, tenant), missingInvite, 404)
      assign(owner, tenant, role, unit(tenant, department))
    }
    record(tenant, owner, op, owner, null, op === 'join' ? role : null)
    change(tenant)
    return op === 'join' ? details(owner, tenant) : { ok: true }
  }
  function department(tenant: string, cmd: MembershipCommand) {
    const { id, op } = cmd

    const units = store.units(tenant)
    function existingId() {
      check(validId(id) && units.some((d) => d.id === id), '部门不存在。', 404)
      return id
    }
    const unitId = op === 'department' ? null : existingId()
    if (op === 'removeDepartment' && unitId !== null) {
      const busy = units.some((d) => d.parent === id) || store.unitOccupied(tenant, unitId)
      check(!busy, '请先转移子部门和成员，并取消关联邀请。', 409)

      store.removeUnit(tenant, unitId)
      return
    }
    const label = name(cmd.name)
    const parent = unit(tenant, cmd.parent)
    check(
      !units.some((d) => d.id !== id && d.name.toLowerCase() === label.toLowerCase()),
      '已有同名部门。',
      409,
    )
    if (unitId === null) {
      check(units.length < 64, '每个组织最多创建 64 个部门。', 409)

      store.createUnit(tenant, uid(), label, parent)
    } else {
      for (let p: string | null | undefined = parent; p; p = units.find((d) => d.id === p)?.parent)
        check(p !== id, '不能把部门移到自身或其下级部门。', 409)

      store.updateUnit(tenant, unitId, label, parent)
    }
  }
  function apply(owner: string, cmd: MembershipCommand) {
    const { op, role } = cmd
    if (op === 'list') return list(owner)
    if (op === 'get') return details(owner, cmd.tenant)
    if (op === 'create') {
      const label = name(cmd.name)
      const current = list(owner).tenants
      ensureCapacity(owner)
      check(
        !current.some((t) => t.role === 'owner' && t.name.toLowerCase() === label.toLowerCase()),
        '你已创建同名组织。',
        409,
      )
      const id = uid()

      store.create(id, label)
      assign(owner, id, 'owner', null)
      record(id, owner, op)
      return details(owner, id)
    }
    if (op === 'join' || op === 'decline') return inviteDecision(owner, cmd)

    const { role: actor, tenant } = require(owner, cmd.tenant, op === 'leave' ? 'read' : 'manage')

    const version = store.version(tenant)
    check(cmd.version === version, changed, 409)

    store.expire(tenant)
    if (op === 'leave') {
      check(actor !== 'owner', '创建者必须保留在组织内。', 403)

      store.cancelIssued(tenant, owner)
      store.removeMember(tenant, owner)
      record(tenant, owner, op, owner, actor)
    } else if (op === 'cancel') {
      check(validId(cmd.invitation))

      const item = store.pending(tenant, cmd.invitation)
      check(item, missingInvite, 404)
      check(canAssign(actor, item.role), denied, 403)

      store.cancel(tenant, cmd.invitation)
      record(tenant, owner, op, item.target, item.role)
    } else if (['invite', 'revoke', 'update'].includes(op)) {
      const target = lookup(cmd.username)
      check(target !== owner, '不可移除或变更自己的权限。', 403)
      const before = member(target, tenant)
      if (op === 'invite') {
        check(canAssign(actor, role), denied, 403)
        check(!before, '该账号已经是组织成员。', 409)
        check(!store.invited(tenant, target), '已邀请该账号，请等待对方处理。', 409)
        check(store.size(tenant) < 128, '每个组织最多 128 个成员及有效邀请。', 409)
        check(store.invitationCount(target) < 64, '对方待处理邀请过多，请稍后再试。', 409)

        store.invite(
          uid(),
          tenant,
          owner,
          target,
          role,
          unit(tenant, cmd.department),
          clock() + hours24,
        )
      } else {
        check(before && canAssign(actor, before.role), denied, 403)
        if (op === 'update') {
          check(canAssign(actor, role), denied, 403)
          const dept = unit(
            tenant,
            cmd.department === undefined ? before.department : cmd.department,
          )
          check(role !== before.role || dept !== before.department, '成员设置没有变化。', 409)

          store.updateMember(tenant, target, role, dept)
        } else store.removeMember(tenant, target)
        if (before.role === 'admin' && role !== 'admin') store.cancelIssued(tenant, target)
      }
      record(tenant, owner, op, target, before?.role, canAssign(actor, role) ? role : null)
    } else {
      department(tenant, cmd)
      record(tenant, owner, op)
    }
    // Invalidate node keys and pending work before a later re-grant could
    // revive an old capability. Failure rolls back the membership change too.
    if (op === 'leave' || op === 'revoke' || op === 'update') onPermissionsChanged(tenant)
    change(tenant)
    return op === 'leave' ? { ok: true } : details(owner, tenant)
  }
  function request(owner: string, cmd: unknown) {
    validateCommand(cmd)
    check(typeof owner === 'string' && store.isUser(owner), '请重新登录。', 401)
    try {
      return store.run(() => apply(owner, cmd), cmd.op === 'list' || cmd.op === 'get')
    } catch (error) {
      if (error instanceof Error && error.name === 'CloudError') throw error
      check(false, '无法保存组织变更，请刷新后重试。', 503)
    }
  }
  return { request, require, audit }
}
