import type { Company } from './model'
import { log } from './journal'

// Matches the saved-company validation: at most 1,000 departments, each a
// unique non-blank name of up to 24 characters. Creating one that the archive
// would reject must fail here, before the draft is committed.
export const maxDepartments = 1000
export const maxDepartmentName = 24

export function addDepartment(c: Company, name: string) {
  if (!name.trim() || name.length > maxDepartmentName) throw Error('部门名称需为 1 至 24 字。')
  if (c.depts.includes(name)) throw Error('已有同名部门')
  if (c.depts.length >= maxDepartments) throw Error('部门数量已达上限。')
  c.depts.push(name)
  log(c, '成立了' + name)
}
