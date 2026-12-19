import type { Checkpoint, Delivery, Output, TeamDelivery, TeamStatus } from '../../generated/worker.mjs'
import type { GenerationRequest } from '../../application/generation-policy.ts'
import type { ModelTarget } from '../../application/model-provider.ts'
import type { RuntimeKernel } from '../runtime/kernel.ts'
import type { EmployeeSession } from '../employees/domain/session.ts'
import type { SessionService } from '../employees/application/sessions.ts'
import type { Cancellation, Phase, Position, Receipt, WorkStatus } from './domain/receipt.ts'
import type { Prices, Limit, Totals } from './domain/budget.ts'
import type {
  ActiveRow, AuthorizedTicket, DeliveredReceipt, DueRow, PendingRow, RunRow,
  ScheduleRow, Team, TeamGrant, TeamRow,
} from './contracts.ts'

interface Route extends ModelTarget {
  alias: string
  local: boolean
  prices: Prices
}
export interface Settings extends ModelTarget {
  models: readonly string[]
  routes?: readonly Route[]
  local: boolean
  prices?: Prices
  extraRates: Record<string, NonNullable<Prices>>
}
export type ResolveRoute = (settings: Settings, name: string) => Route
export type Generate = (
  settings: Settings, request: GenerationRequest, signal: AbortSignal, transport: typeof fetch,
) => Promise<Output>
export type Kernel = Pick<RuntimeKernel<EmployeeSession>, 'turn' | 'begin' | 'recover'>
export type Sessions = Pick<SessionService, 'get' | 'occupied' | 'onRelease'>
export type BudgetCheck = (space: string, r: Receipt) => string | undefined

// Queries and commits run synchronously on one ledger. The application owns
// the order of operations. Only the repository knows the backing database.
export interface Changes {
  generation: string
  revision(space: string): number
  changed(space: string, after: number, current: number, requested: Set<string>, cycles: Set<string>): DeliveredReceipt[] | undefined
}

export interface LedgerReader {
  one(space: string, id: string): RunRow | undefined
  active(space: string, id: string): ActiveRow | undefined
  grant(space: string, id: string): Pick<RunRow, 'receipt' | 'binding' | 'ticket'> | undefined
  receipt(space: string, id: string): Pick<RunRow, 'receipt' | 'result' | 'checkpoint'> | undefined
  workStatusPage(space: string, owner: string | undefined, limit: number, before?: Position): WorkStatus[]
  historyPage(space: string, beforeId: string | undefined, count: number): Pick<RunRow, 'id' | 'receipt'>[] | undefined
  list(space: string): DeliveredReceipt[]
  deliveries(space: string): Set<string>
  limits(space: string): Record<string, Limit>
  limitFor(space: string, target: string): Limit | undefined
  totals(space: string, target?: string): Totals
  observe(): Changes
}

export interface Ledger extends LedgerReader {
  schedules(): ScheduleRepository
  teams(): TeamRepository
  next(excluded: readonly { space: string; owner: string }[]): PendingRow | undefined
  pending(): Iterable<Pick<RunRow, 'space' | 'receipt' | 'binding'> & { checkpoint: number | boolean }>
  interrupted(): Iterable<Pick<RunRow, 'space' | 'receipt'>>
  save(space: string, r: Receipt): void
  finish(space: string, r: Receipt, status: Phase, message?: string, result?: Delivery): void
  store(space: string, r: Receipt, ticket: AuthorizedTicket, binding: string): void
  record(space: string, r: Receipt | Cancellation): void
  update(space: string, r: Receipt): void
  checkpoint(space: string, r: Receipt, written: Checkpoint): void
  limit(space: string, target: string, calls: number, usd: number | null): void
  acknowledge(space: string, id: string): void
  close(): void
}

export interface TeamRepository {
  summaries(space: string): Iterable<TeamStatus>
  delivered(space: string): TeamDelivery[]
  atomic(work: () => void): void
  has(space: string, id: string): boolean
  next(excluded: string[]): TeamRow | undefined
  getTeam(space: string, id: string): TeamRow | undefined
  existingGrant(space: string, id: string): { binding: string | null; input: string | null } | undefined
  active(team: string, space: string, id: string): ActiveRow | undefined
  batch(cursor: number): { rowid: number; space: string; id: string }[]
  stop(space: string, id: string): void
  receive(space: string, id: string): void
  finish(space: string, id: string, result: TeamDelivery): void
  insert(space: string, id: string, input: TeamGrant, summary: TeamStatus, binding: string): void
  persist(team: Team): void
  saveCall(space: string, r: Receipt): void
}

export interface ScheduleRepository {
  due(now: number): Iterable<DueRow>
  transaction(work: () => void): void
  all(space: string): (Pick<ScheduleRow, 'id' | 'next'> & { plan: string })[]
  page(cursor: number): (Omit<ScheduleRow, 'source'> & { rowid: number })[]
  one(space: string, id: string): ScheduleRow | undefined
  watched(space: string, id: string): string | undefined
  checkpoint(space: string, id: string, mark: string): void
  insert(space: string, id: string, plan: string | null, source: string | null, next: number | null): void
  setNext(next: number | null, space: string, id: string): void
  save(plan: string, next: number | null, space: string, id: string): void
  clear(space: string, id: string): void
  revoke(space: string, id: string): void
}
