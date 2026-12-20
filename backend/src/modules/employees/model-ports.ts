import type { EmployeeDutyPort as DutyPort } from '../workforce/contracts.ts'
import type { Decision, DecisionTask, Employee, ToolDefinition, WorkState, WorkTask } from './domain/types.ts'
import type { MemoryObservation } from './application/ports.ts'
import type { KnowledgeObservation } from './application/knowledge-tools.ts'
import type { catalog } from './domain/decision.ts'
import type { ToolTransport } from '../tools/registry.ts'
import type { routeFor } from '../../providers/model-routes.ts'

export type { DutyPort }
export type ModelSettings = Parameters<typeof routeFor>[0]
export type Transport = ToolTransport

// Return raw fields to the decision interpreter for validation. No codec can
// mark a decision as authorized or charge a turn by returning an object.
type DecodedDecision = {
  usage?: { input?: unknown; output?: unknown }
} & (
  | { kind?: undefined; truncated?: boolean }
  | { kind: 'text'; content: unknown }
  | { kind: 'call'; name: unknown; arguments: unknown; content?: unknown }
)

// Codecs only see the wire format. The platform selects the route, grants and transport.
export interface DecisionModelAdapter {
  readonly version: 1
  encode(request: {
    model: string
    system: string
    input: string
    tools: ReturnType<typeof catalog>
  }): { model: string }
  decode(data: unknown): DecodedDecision
}

export interface ModelRequest {
  outcomeVersion?: 1
  alias: string
  system: string
  input: string
  tools: ToolDefinition[]
  settings: ModelSettings
  signal: AbortSignal
  transport: Transport
  modelAdapter?: DecisionModelAdapter
}

export interface ChooseInput {
  employee: Employee
  task: DecisionTask
  tools: ToolDefinition[]
  signal?: AbortSignal
  settings?: ModelSettings
  transport?: Transport
  modelAdapter?: DecisionModelAdapter
  experienceText?: string
  memory?: MemoryObservation
  knowledge?: KnowledgeObservation
}

export interface BudgetedDecisionInput {
  key: string
  employee: Employee
  task: DecisionTask
  tools: ToolDefinition[]
  signal: AbortSignal
  verify?(state?: WorkState): boolean
  wakeDeadline?: number
}

export interface DecisionDependencies {
  store: { read(key: string): WorkState | undefined; revision?(key: string): string }
  settings: ModelSettings
  duty?: DutyPort
  transport: Transport
  choose(request: ChooseInput): Decision | Promise<Decision>
  readExperience?(input: { key: string; root: WorkTask; task: DecisionTask }): string | undefined
  readMemory?(input: { key: string; state: WorkState; task: DecisionTask }): {
    input: MemoryObservation
    verify(): void
  } | undefined
  readKnowledge?(input: { key: string; state: WorkState; task: DecisionTask }): {
    input: KnowledgeObservation
    verify(): void
  } | undefined
}
