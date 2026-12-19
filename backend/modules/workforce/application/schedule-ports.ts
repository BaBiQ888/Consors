import type { ScheduleRepository, Settings, Sessions, ResolveRoute } from '../ports.ts'
import type { Ticket } from '../../../generated/worker.mjs'
import type { Cycle, Receipt } from '../domain/receipt.ts'

export interface RecurringOptions {
  repository: ScheduleRepository
  settings: Settings
  routeFor: ResolveRoute
  sessions?: Sessions
  isClosed(): boolean
  clock(): number
}

export interface ScheduleOptions extends Omit<RecurringOptions, 'clock'> {
  clock?: () => number
  enqueue(space: string, company: string, ticket: Ticket, cycle: Cycle): void
  list(space: string): readonly Receipt[]
  cancel(space: string, id: string): void
}

export interface ScheduleCommand {
  client: string
  company: string
  id?: unknown
  operation?: unknown
  input?: unknown
  run?: unknown
}

export function check(condition: unknown, message = '请检查周期任务、执行时间和授权范围'): asserts condition {
  if (!condition) throw Object.assign(Error(message), { name: 'DutyError' })
}
