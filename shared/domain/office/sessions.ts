import type { Company } from './model'
import { uid } from './journal'

const kinds = [
  'private',
  'agent',
  'audit',
  'delegate',
  'mission',
  'reply',
  'article',
  'cover',
  'revision',
] as const
export type EmployeeTurn = (typeof kinds)[number]
export type EmployeeSession = {
  id: string
  owner: string
  turns: number
  created: number
  updated: number
  preference?: string
  lastKind?: EmployeeTurn
}

export function employeeSession(c: Company, owner: string) {
  return c.employeeSessions?.find((s) => s.owner === owner)
}

function ensure(c: Company, owner: string) {
  if (!c.staff.some((p) => p.id === owner) || c.m17?.suspended.includes(owner))
    throw Error('员工已离岗或停用，请重新安排。')
  const prior = employeeSession(c, owner)
  if (prior) return prior
  const now = Date.now()
  const session: EmployeeSession = { id: uid(), owner, turns: 0, created: now, updated: now }
  ;(c.employeeSessions ??= []).push(session)
  return session
}

function validPreference(text: string) {
  return (
    typeof text === 'string' &&
    text.length <= 400 &&
    !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u202a-\u202e\u2066-\u2069\ud800-\udfff]/u.test(text)
  )
}

export function setEmployeePreference(c: Company, owner: string, preference: string) {
  if (!validPreference(preference)) throw Error('偏好最多 400 字，请检查是否有无效字符。')
  const session = ensure(c, owner)
  if (preference.trim()) session.preference = preference.trim()
  else delete session.preference
  session.updated = Math.max(session.updated, Date.now())
}

export function beginEmployeeTurn(c: Company, owner: string, kind: EmployeeTurn) {
  const session = ensure(c, owner)
  if (session.turns === Number.MAX_SAFE_INTEGER) throw Error('员工会话轮次已达上限。')
  session.turns++
  session.lastKind = kind
  session.updated = Math.max(session.updated, Date.now())
}

const fields = new Set(['id', 'owner', 'turns', 'created', 'updated', 'preference', 'lastKind'])

// Workspace reload and portable imports share validation. Only a reload keeps
// the original company identity and its device-local employee sessions.
export function validEmployeeSessions(c: Company) {
  const rows = c.employeeSessions
  if (rows === undefined) return true
  if (!Array.isArray(rows) || rows.length > c.staff.length + (c.m17?.departed.length ?? 0))
    return false
  const members = new Set([...c.staff, ...(c.m17?.departed ?? [])].map((s) => s.id))
  const ids = new Set<string>()
  for (const row of rows) {
    if (
      !row ||
      typeof row.id !== 'string' ||
      !/^[a-zA-Z0-9]{1,64}$/.test(row.id) ||
      ids.has(row.id) ||
      !members.delete(row.owner) ||
      !Number.isSafeInteger(row.turns) ||
      row.turns < 0 ||
      !Number.isSafeInteger(row.created) ||
      !Number.isSafeInteger(row.updated) ||
      row.created < 0 ||
      row.created > row.updated ||
      row.updated > 8640000000000000 ||
      (row.preference !== undefined && !validPreference(row.preference)) ||
      (row.lastKind !== undefined && !kinds.includes(row.lastKind)) ||
      Object.keys(row).some((key) => !fields.has(key))
    )
      return false
    ids.add(row.id)
  }
  return true
}

// Scripted speeches are synchronous company changes. Stage only identifiers on
// hosted drafts so the transport cannot send anything before a successful save.
export type PendingSpeech = { id: string; owner: string }
export const maxPendingSpeeches = 64
const hostedDrafts = new WeakSet<Company>()

export function stageSpeeches(c: Company, change: () => void) {
  hostedDrafts.add(c)
  try {
    change()
  } finally {
    hostedDrafts.delete(c)
  }
}

export function scriptedSpeech(c: Company, owner: string, id: string) {
  if (!hostedDrafts.has(c)) return beginEmployeeTurn(c, owner, 'reply')
  const pending = (c.pendingSpeeches ??= [])
  if (pending.some((row) => row.id === id)) return
  if (pending.length >= maxPendingSpeeches) throw Error('待同步的会议发言已满，请检查员工后台。')
  pending.push({ id, owner })
}

export function validPendingSpeeches(c: Company) {
  const rows = c.pendingSpeeches
  if (rows === undefined) return true
  if (!Array.isArray(rows) || rows.length > maxPendingSpeeches) return false
  const members = new Set([...c.staff, ...(c.m17?.departed ?? [])].map((s) => s.id))
  const ids = new Set<string>()
  for (const row of rows) {
    if (
      !row ||
      Object.keys(row).length !== 2 ||
      typeof row.id !== 'string' ||
      !/^(?:m3-[a-zA-Z0-9]{1,64}|m16-[a-zA-Z0-9]{1,64}-\d{1,3})-\d{1,5}$/.test(row.id) ||
      ids.has(row.id) ||
      !members.has(row.owner)
    )
      return false
    ids.add(row.id)
  }
  return true
}
