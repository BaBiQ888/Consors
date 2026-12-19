import type { WorkOrigin } from '../../../../shared/contracts/handoff'
import { profileOf } from '../../../../shared/domain/employees/agent'
import type { Company } from '../../../../shared/domain/office/model'

// A draft is disposable. Adopting a previous delivery must still require the
// same company, employee, role and permissions after reopening the page.
export function employeeVersion(c: Company, owner: string, kind: WorkOrigin['kind']) {
  const person = c.staff.find((s) => s.id === owner)
  if (!person || c.m17?.suspended.includes(owner)) return ''
  return JSON.stringify([
    c.id,
    kind,
    owner,
    person.name,
    person.role,
    person.dept,
    profileOf(person),
  ])
}
