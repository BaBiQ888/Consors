import type { Company } from './model'

export const uid = () => Math.random().toString(36).slice(2) + Date.now().toString(36)
export function log(c: Company, text: string) {
  c.events = [{ time: Date.now(), text }, ...c.events].slice(0, 40)
}

// Staff who may take work. Suspended people stay in c.staff for history and
// attribution but cannot be offered new assignments.
export const activeStaff = (c: Company) => c.staff.filter((s) => !c.m17?.suspended.includes(s.id))

// Read-only attribution. Authorization and dispatch only use c.staff.
export function staffRecord(c: Company, id: string) {
  return c.staff.find((s) => s.id === id) ?? c.m17?.departed.find((s) => s.id === id)
}
