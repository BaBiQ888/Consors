import type { Employee, Grant, ToolCall, Wake, WorkState, WorkTask } from '../domain/types.ts'

export interface Destination {
  origin: string
  label: string
  tool: string
}

type PublicWake = Pick<Wake,
  'kind' | 'version' | 'revision' | 'reason' | 'since' | 'expires' | 'quiet' | 'receivedAt'
>
type PublicCall = Pick<ToolCall, 'id' | 'name' | 'args'> & {
  destination?: Destination
  error?: string
}

// The board shows who may use each grant and where a call would go. Private
// credentials, workspace references and model-only observations stay internal.
export type PublicTask = Omit<WorkTask,
  | 'grants' | 'pins' | 'fingerprint' | 'receipts' | 'experience' | 'memories' | 'pending'
  | 'priorDraft' | 'draftRead' | 'memoryIndex' | 'reworkSeal' | 'wake' | 'waitCount'
  | 'openVersion' | 'outcomeVersion' | 'source'
> & {
  source?: string
  wake?: PublicWake
  deliveryVersion?: string
  memoryOwners?: string[]
  experienceOwners?: string[]
  tools?: { id: string; name: string; kind: Grant['kind']; owners: string[]; tool: string }[]
  pending?: PublicCall
}

export interface BoardView {
  tasks: PublicTask[]
  sessions: WorkState['sessions']
  employees: Pick<Employee, 'id' | 'name' | 'role'>[]
  wakeStats: {
    waiting: number
    queued: number
    quiet: number
    oldestMs: number
    lastDelayMs: number
  }
}
