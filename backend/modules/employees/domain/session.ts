// One long-lived projection per employee. It carries no task payload or transcript.
export interface EmployeeSession {
  id: string
  owner: string
  turns: number
  created: number
  updated: number
  preference?: string
  lastKind?: string
}

export interface SessionRepository {
  get(space: string, owner: string): EmployeeSession | undefined
  advance(space: string, owner: string, kind: string, event?: string): EmployeeSession
}

// Match the maximum valid M17 company snapshot, including former employees.
export const sessionCapacity = 64 + 512
export function sessionIssue(session: Pick<EmployeeSession, 'turns'> | undefined, size: number) {
  if (!session && size >= sessionCapacity) return '公司员工会话数已达上限，无法建立新会话。'
  if (session?.turns === Number.MAX_SAFE_INTEGER) return '员工会话轮次已达上限。'
}
