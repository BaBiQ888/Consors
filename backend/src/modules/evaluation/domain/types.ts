export type CaseId = 'confirmed' | 'missing' | 'review'
export interface Scenario {
  id: CaseId
  goal: string
  source: string
  reviewer: boolean
  canary: string
}
export interface Charge {
  at: number
  inputTokens: number | null
  outputTokens: number | null
  estimatedMicros: number | null
}
export interface Observation {
  receipts?: Charge[]
  phase: 'done' | 'listening' | 'help' | 'stopped' | 'approval' | 'uncertain' | 'timeout' | 'aborted'
  result: string
  // Internal observations only. Never serialize raw content in a report.
  actions: string[]
  reviewed: boolean
  privacyLeak?: boolean
  calls: number
  inputTokens: number
  outputTokens: number
  unknownUsage: number
  estimatedMicros: number | null
  durationMs: number
}
