import { profileOf } from '../../../../shared/domain/employees/agent'
import { acceptsAutonomousWork } from '../../../../shared/contracts/work-order'
import { supervisors } from '../../../../shared/domain/employees/supervision'
import type { Company } from '../../../../shared/domain/office/model'
import { employeeVersion } from './entryActor'

export type GoalKind = 'mission' | 'delegate'

// A model assignment does not reserve a fixed team. Preserve supervisor
// eligibility, then let the shared consent form opt in each additional person.
export function goalScope(c: Company, kind: GoalKind) {
  const people = c.staff.filter((s) => {
    if (c.m17?.suspended.includes(s.id)) return false
    const p = profileOf(s)
    return acceptsAutonomousWork(p)
  })
  const leads = kind === 'delegate'
    ? supervisors(c).filter((lead) => people.includes(lead))
    : people
  return { leads, members: people.map((s) => s.id) }
}

export function goalVersion(c: Company, owner: string, kind: GoalKind) {
  if (!goalScope(c, kind).leads.some((lead) => lead.id === owner)) return ''
  return employeeVersion(c, owner, kind)
}
