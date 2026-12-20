import type { MemoryLayer } from '../../../../../shared/contracts/memory.ts'
import type { RuntimeKernel } from '../../runtime/kernel.ts'
import type { EmployeeSession } from '../domain/session.ts'
import type { BoardView } from './board-view.ts'
import type { workStatusReader } from './work-status.ts'
import type { EmployeeStore } from './employee-store.ts'
import type { BudgetedDecisionInput, DutyPort } from '../model-ports.ts'
import type { AdmissionPolicy } from '../domain/orders.ts'
import type {
  Decision, Employee, HistoryEntry, ToolCall, ToolDefinition, ToolFamily, WorkState, WorkTask,
} from '../domain/types.ts'
import type { SessionService } from './sessions.ts'

export type WorkStore = Pick<EmployeeStore, 'read' | 'write'>
export type EmployeePolicy = Pick<AdmissionPolicy, 'validAgent' | 'validateGrants' | 'route'>
export type Sessions = Pick<SessionService, 'busy' | 'run' | 'withLane' | 'record' | 'close'>
export type EmployeeKernel = Pick<RuntimeKernel<EmployeeSession>, 'begin' | 'turn'>
export interface EmployeeHarnessPort {
  request(command: unknown): Promise<unknown>
}

export interface OpenWorkScope {
  client: string
  company: string
  app: string
  employee: Employee
}
export type OpenWorkCommand = { version: 1; id: string } & (
  | { op: 'status'; ifRevision?: string; approved?: never }
  | ({ approved: true; ifRevision?: never } & (
      | { op: 'submit'; goal: string; source: string; limit: number }
      | { op: 'evidence'; wakeVersion: string; revision: number; eventId: string; text: string }
      | { op: 'cancel' }
      | { op: 'accept'; deliveryVersion: string }
    ))
)

export interface SchedulerPort {
  kick(key: string): void
  stop(key: string, id: string): void
  stopMany(key: string, ids: string[], edit?: (state: WorkState) => void): void
  confirm(key: string, id: string, call: string, allow: boolean): void
  close(): void
}

export interface MemoryObservation {
  titles: string[]
  layers?: MemoryLayer[]
  findText?(keyword: string, slots: number[]): number | undefined
  observations: Map<HistoryEntry, string>
}

// Command payload fields are individually checked by the selected use case.
export type EmployeeCommand = Record<string, unknown> & { client: string; company: string; op: string }
export interface PersonalCommand {
  store: Pick<EmployeeStore, 'read' | 'memory' | 'experience'>
  runtime: Pick<SchedulerPort, 'stopMany'>
  key: string
  space: string
  d: EmployeeCommand
}
export interface CommandServices {
  knowledgeAdmin?: import('../../knowledge/application/operator.ts').Operator
  store: EmployeeStore
  sessions?: Sessions
  runtime: SchedulerPort
  policy: EmployeePolicy
  available(): boolean
  readStatus: ReturnType<typeof workStatusReader>
  restrictSchedules?: DutyPort['restrictSchedules']
  snapshot(state: WorkState, key: string): Promise<BoardView> | BoardView
}
export interface OpenWorkServices extends Pick<CommandServices, 'store' | 'available' | 'runtime' | 'policy'> {
  persist(key: string, state: WorkState, schedule?: boolean): void
}

export interface ToolOptions {
  signal?: AbortSignal
  expected?: ToolDefinition
  approved?: boolean
  onTruncate?(): void
  requestTakeover?(): void
  current?(): WorkState | undefined
  space?: string
  now?: number
}
export type ToolCatalog = (state: WorkState, task: WorkTask) => ToolDefinition[]
type Invoke<T> = (state: WorkState, task: WorkTask, call: ToolCall, options: ToolOptions) => T
export interface ToolProvider {
  family?: ToolFamily
  list: ToolCatalog
  execute?: Invoke<string | Promise<string>>
  interact?: Invoke<string>
}
export interface DecisionService {
  (input: BudgetedDecisionInput): Decision | Promise<Decision>
}
