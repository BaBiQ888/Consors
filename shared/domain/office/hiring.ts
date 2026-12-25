import type { Company } from './model'

export type HiringPolicy = {
  id: string
  supervisor: string
  department: string
  roles: string[]
  seats: number
  calls: number
  settled: number
  expires: number
}
export function validHiring(c: Company) {
  const rows = c.hiring
  if (rows === undefined) return true
  return Array.isArray(rows) && rows.length <= 64 &&
    rows.every(r => r && Object.keys(r).length === 8 &&
      typeof r.id === 'string' && /^[a-zA-Z0-9]{1,64}$/.test(r.id) &&
      c.staff.some(s => s.id === r.supervisor && s.dept === r.department) &&
      Array.isArray(r.roles) && r.roles.length > 0 && r.roles.length <= 8 &&
      new Set(r.roles).size === r.roles.length &&
      r.roles.every(role => typeof role === 'string' && !!role.trim() && role.length <= 20) &&
      Number.isSafeInteger(r.seats) && r.seats >= 0 && r.seats <= 64 &&
      Number.isSafeInteger(r.calls) && r.calls >= 0 && r.calls <= 999 &&
      Number.isSafeInteger(r.settled) && r.settled >= 0 && r.settled <= 999 &&
      Number.isSafeInteger(r.expires) && r.expires > 0 && r.expires <= 8640000000000000) &&
    new Set(rows.map(r => r.supervisor)).size === rows.length &&
    new Set(rows.map(r => r.id)).size === rows.length
}
