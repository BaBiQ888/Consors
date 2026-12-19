import type { Ticket, Checkpoint, Delivery, TeamTicket, TeamStatus } from '../../generated/worker.mjs'
import type { Receipt, Position, Usage, WorkStatus } from './domain/receipt.ts'

export type AuthorizedTicket = Ticket & {
  preferenceDigest?: string | null
  sessionPreference?: undefined
}
export interface DeliveredReceipt extends Receipt {
  result?: Delivery
  written?: Checkpoint
}
export interface RunRow {
  id: string
  space: string
  receipt: string
  checkpoint: string | null
  binding: string | null
  result: string | null
  ticket: string | null
}
export interface PendingRow extends RunRow {
  ticket: string
  binding: string
}
export type ActiveRow = Pick<PendingRow, 'receipt' | 'binding'>
export interface TeamRow {
  id: string
  space: string
  binding: string
  summary: string
  slots: string
  input: string
}
export interface TeamGrant {
  ticket: TeamTicket
  preferences?: Record<string, string | null>
}
export interface Team extends TeamGrant {
  id: string
  space: string
  binding: string
  summary: TeamStatus
  slots: Record<string, { id: string; fingerprint: string; body?: string }>
}
export interface ScheduleRow {
  space: string
  id: string
  plan: string | null
  source: string | null
  next: number | null
}
export interface DueRow extends ScheduleRow {
  rowid: number
  plan: string
  next: number
}

export interface StatusQuery {
  client: string
  company: string
  owner?: string
  limit: number
  before?: Position
}
export interface TurnCharge {
  client: string
  company: string
  root: string
  target?: string
  owner: string
  alias: string
  call: string
  bytes: number
}
export interface EmployeeDutyPort {
  beginTurn(turn: TurnCharge): (usage: Usage | undefined, success: boolean) => void
  restrictSchedules(space: string, people: readonly { id: string; hash: string }[]): void
  workStatusRevision(query: StatusQuery): string
  workStatus(query: StatusQuery): { revision: string; items: WorkStatus[] }
}
