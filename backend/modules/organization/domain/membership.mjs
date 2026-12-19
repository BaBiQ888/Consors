export const validId = (v) => typeof v === 'string' && /^[0-9a-f]{32}$/.test(v)
export const hours24 = 86400000
const roles = {
  owner: ['read', 'dispatch', 'manage', 'bill'],
  admin: ['read', 'dispatch', 'manage'],
  operator: ['read', 'dispatch'],
  finance: ['read', 'bill'],
  viewer: ['read'],
}
const regular = ['viewer', 'operator']
export const canAssign = (actor, role) =>
  regular.includes(role) || (actor === 'owner' && ['admin', 'finance'].includes(role))
const servicePermissions = new Map([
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

export function check(ok, message = '请核对组织操作和输入内容。', status = 400) {
  if (!ok) throw Object.assign(Error(message), { name: 'CloudError', status })
}
export function name(value) {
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

export const permissions = (role) => (Object.hasOwn(roles, role) ? [...roles[role]] : [])
export const may = (role, permission) =>
  Object.hasOwn(roles, role) && roles[role].includes(permission)
export const auditPermission = (event) => servicePermissions.get(event)
export function validateCommand(cmd) {
  check(
    cmd &&
      typeof cmd === 'object' &&
      !Array.isArray(cmd) &&
      typeof cmd.op === 'string' &&
      Object.hasOwn(operations, cmd.op),
  )
  const allowed = operations[cmd.op]
  check(Object.keys(cmd).every((k) => k === 'op' || allowed.includes(k)))
}
