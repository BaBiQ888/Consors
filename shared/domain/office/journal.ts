import type { Company } from './model'

export const uid = () => Math.random().toString(36).slice(2) + Date.now().toString(36)
export function log(c: Company, text: string) {
  c.events = [{ time: Date.now(), text }, ...c.events].slice(0, 40)
}

// Read-only attribution. Authorization and dispatch only use c.staff.
export function staffRecord(c: Company, id: string) {
  return c.staff.find((s) => s.id === id) ?? c.m17?.departed.find((s) => s.id === id)
}
