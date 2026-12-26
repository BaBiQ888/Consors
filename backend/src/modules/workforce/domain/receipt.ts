import type { DutyKind as Kind, DutyPhase as Phase } from '../../../../../shared/contracts/work-status.ts'

// Owner, input and decision belong to the original grant. A receipt contains
// accounting and execution metadata alone, even after delivery is acknowledged.
export interface Cycle {
  id: string
  slot: number
  manual: boolean
  title: string
  prompt: string
  sourceName: string
  sourceSize: number
}

export type { Kind, Phase }
// Receipts still running or waiting for someone sort ahead of finished work in
// the status index. Both database dialects build their index from this list.
export const attentionPhases: readonly Phase[] = Object.freeze([
  'queued', 'running', 'calling', 'designing', 'budget', 'needsInput', 'uncertain',
])
export const sqlList = (values: readonly string[]) => values.map((v) => `'${v}'`).join(',')
export interface Usage {
  input: number | null
  output: number | null
}

export interface Receipt {
  id: string
  target: string
  owner: string
  kind: Kind
  status: Phase
  name: string
  engine: 'extract' | 'model'
  created: number
  updated: number
  started?: number
  message?: string
  cycle?: Cycle
  harness?: true
  teamRun?: string
  team?: string[]
  designer?: string
  sessionId?: string
  sessionTurn?: number
  designerSessionId?: string
  designerSessionTurn?: number
  reserved?: boolean
  called?: number
  usage?: Usage
  reserveUSD?: number | null
  estimate?: number | null
  actual?: number
}

export interface Cancellation {
  id: string
  status: 'cancelled'
  updated: number
}

export interface WorkStatus {
  id: string
  owner: string
  kind: Kind | 'team' | 'schedule'
  status: Phase
  updated: number
  target?: string | null
}
export interface Position {
  active: 0 | 1
  updated: number
  id: string
}
