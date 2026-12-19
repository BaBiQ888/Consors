import type { HistoryEntry, WorkState } from './types.ts'

export interface MessageRequest {
  to: string
  text: string
  part?: string
}

export type TaskTree = Pick<WorkState, 'company' | 'tasks'>
export type RosterState = Pick<WorkState, 'employees' | 'grants' | 'tasks'>
export interface Invitation extends HistoryEntry {
  call: string
  version: number
  part: string
  peer: string
  expires: number
}
