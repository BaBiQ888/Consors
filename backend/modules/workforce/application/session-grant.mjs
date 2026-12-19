import { createHash } from 'node:crypto'

// Old tickets were authorized without a preference. Never add one on replay.
export function preferenceOf(sessions, space, owner) {
  return sessions?.get(space, owner)?.preference || ''
}
export function preferenceDigest(text) {
  return text ? createHash('sha256').update(text).digest('hex') : null
}
export function verifyPreference(grant, text) {
  if ((grant ?? null) !== preferenceDigest(text)) throw Error('员工偏好已更改，请重新授权。')
}
export function withSession(sessions, request, work) {
  request.signal.throwIfAborted()
  return sessions ? sessions.run(request, work) : work()
}
