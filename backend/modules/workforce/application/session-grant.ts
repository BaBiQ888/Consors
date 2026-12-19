import { createHash } from 'node:crypto'
import type { Sessions } from '../ports.ts'

// Old tickets were authorized without a preference. Never add one on replay.
export function preferenceOf(sessions: Sessions | undefined, space: string, owner: string) {
  return sessions?.get(space, owner)?.preference || ''
}
export function preferenceDigest(text?: string) {
  return text ? createHash('sha256').update(text).digest('hex') : null
}
export function verifyPreference(grant: string | null | undefined, text?: string) {
  if ((grant ?? null) !== preferenceDigest(text)) throw Error('员工偏好已更改，请重新授权。')
}
