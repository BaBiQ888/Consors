import { check, code, text } from '../domain/validation.ts'
import { sessionCapacity, type EmployeeSession } from '../domain/session.ts'
import type { SessionService } from './sessions.ts'

interface SessionReader {
  list(space: string, owners?: string[]): EmployeeSession[]
}

type Input = Record<string, unknown>

// A session-only change never loads work orders or previews another approval.
export function readSessions(
  rows: SessionReader,
  space: string,
  revision: string | undefined,
  command: Input,
) {
  if (command.op === 'sessions') {
    const owners: unknown = command.owners
    check(owners === undefined ||
      (Array.isArray(owners) && owners.length <= sessionCapacity && owners.every(code)))
    return { sessions: rows.list(space, owners && [...new Set(owners)]), revision }
  }
  if (command.op !== 'read' || !revision) return
  const previous = command.ifRevision
  if (previous === revision) return { unchanged: true, revision }
  if (
    command.sessionChanges === true &&
    typeof previous === 'string' &&
    previous.length < 192 &&
    previous.slice(0, previous.lastIndexOf('.')) === revision.slice(0, revision.lastIndexOf('.'))
  ) return { sessionsOnly: true, sessions: rows.list(space), revision }
}

export async function recordReply(
  sessions: Pick<SessionService, 'record'> | undefined,
  space: string,
  command: Input,
) {
  const { kind, owner, id } = command
  check(sessions && kind === 'reply' && code(owner) && text(id, 256))
  return { session: await sessions.record({ space, owner, kind, id }) }
}

export function changePreference(
  sessions: EmployeeSession[],
  command: Input,
  busy: (owner: string) => boolean,
) {
  const session = sessions.find((row) => row.owner === command.owner)
  check(session && session.id === command.session && command.approved === true && text(command.text, 400, true))
  check(!busy(session.owner), '请在本人的所有工作单结束后调整偏好。')
  check((session.preference || '') === command.previous, '偏好已被另一个窗口更改，请刷新。')
  session.preference = command.text.trim()
  session.updated = Math.max(session.updated, Date.now())
  return session
}
