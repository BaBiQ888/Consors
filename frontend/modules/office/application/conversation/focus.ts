import type { Direction } from '../showroom/performance'

export type Focus = {
  company: string
  room?: string
  person?: string
  listeners: string[]
  hearing: boolean
  level: number
  thinking: boolean
  reply?: { sample: () => NonNullable<Direction['mouth']>; caption: () => string }
  stop: () => void
}
let current: Focus | undefined
export function focus() {
  return current
}
export function takeFloor(next: Focus) {
  current?.stop()
  current = next
}
export function releaseFloor(owner: Focus) {
  if (current === owner) current = undefined
}
export function directionFor(company: string, id: string): Direction | undefined {
  const f = current
  if (!f || company !== f.company || !f.listeners.includes(id)) return
  if (f.person === id && f.reply?.caption()) return { mouth: f.reply.sample(), aligned: true }
  if (f.hearing || f.person === id)
    return { hearing: f.hearing ? Math.max(0.14, f.level) : 0, thinking: f.thinking }
}
