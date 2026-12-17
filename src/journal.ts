import type { Company } from './model'

export const uid = () => Math.random().toString(36).slice(2) + Date.now().toString(36)
export function log(c: Company, text: string) {
  c.events = [{ time: Date.now(), text }, ...c.events].slice(0, 40)
}
