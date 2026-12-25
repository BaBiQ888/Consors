import type { Plugin } from '../../../../../shared/plugins/m55-sdk.mjs'
import type { WorkOrigin } from '../../../../../shared/contracts/handoff.ts'
import type { EmployeeSession } from './session.ts'

export type { WorkOrigin }
export type Engine = 'local' | 'model'
export type Ability = 'build_brief' | 'cite_lines' | 'plan_team' | 'draft_markdown' | 'meeting'
export interface Employee {
  id: string
  name: string
  role: string
  profile: { chat?: boolean; autonomous?: boolean; tools: Ability[]; model: string | null; system: string }
}

interface Capability {
  id: string
  name: string
  about: string
}
export interface McpItem extends Capability {
  type: 'mcp'
  connector: string
  key: string
  tool: string
  schema: string
}
export interface SkillItem extends Capability {
  type: 'skill'
  body: string
}
export type Grant = { id: string; owners: string[] } & (
  | { kind: 'local'; item: Capability & { type: 'local' } }
  | { kind: 'plugin'; item: Plugin }
  | { kind: 'mcp'; item: McpItem }
  | { kind: 'skill'; item: SkillItem }
)

interface SessionRef {
  owner: string
  session: string
}
export interface Experience extends SessionRef { id: string }
export interface Memory extends SessionRef { revision: string }

export interface ToolSchema {
  type: 'object' | 'array' | 'string' | 'number' | 'integer' | 'boolean' | 'null'
  title?: string
  description?: string
  properties?: Record<string, ToolSchema>
  required?: string[]
  additionalProperties?: boolean
  items?: ToolSchema
  minItems?: number
  maxItems?: number
  minLength?: number
  maxLength?: number
  minimum?: number
  maximum?: number
  enum?: unknown[]
  const?: unknown
  default?: unknown
  examples?: unknown
  $schema?: string
}
export type ToolKind = 'team' | 'plugin' | 'skill' | 'mcp' | 'builtin'
export type ToolFamily = ToolKind | 'memory' | 'experience' | 'rework'
export interface ToolContract {
  family: ToolFamily
  version: string
  risk: 'read' | 'guidance' | 'collaboration' | 'external'
  approval: 'none' | 'each'
}
export interface ToolDefinition {
  kind: ToolKind
  name: string
  version?: string
  description: string
  parameters: ToolSchema
  contract?: ToolContract
}
export interface ToolAudit {
  family: ToolFamily | 'unknown'
  version: string
  risk: ToolContract['risk'] | 'unknown'
  approval: ToolContract['approval']
  code: string
  bytes: number
  truncated: boolean
}
export interface ToolCall {
  id: string
  name: string
  args: Record<string, unknown>
  external?: boolean
  signature?: string
}
export interface Usage {
  input: number | null
  output: number | null
}
export type Decision =
  | { action: 'tool'; name: string; args: Record<string, unknown>; usage?: Usage }
  | { action: 'finish'; text: string; usage?: Usage; toolNames?: string[] }
  | { action: 'help'; text: string; usage?: Usage }

export type HistoryType =
  | 'create' | 'finish' | 'help' | 'error' | 'tool' | 'approval' | 'recovery' | 'uncertain'
  | 'stopped' | 'resolved' | 'revoke' | 'wake' | 'received' | 'sent' | 'reply'
  | 'plan' | 'invitation' | 'answer' | 'objection' | 'resolution'
export interface HistoryEntry {
  type: HistoryType
  at: number
  text: string
  call?: string
  name?: string
  args?: Record<string, unknown>
  audit?: ToolAudit
  peer?: string
  part?: string
  outcome?: Phase | 'withheld'
  decision?: string
  batchSize?: number
  version?: number | string
  expires?: number
  eventId?: string
  inputRevision?: number
  delayMs?: number
}
export interface PlanPart {
  sent: HistoryEntry
  reply?: HistoryEntry
  resolution?: HistoryEntry
}
export interface Plan {
  version: number
  call?: string
  parts: Map<string, PlanPart>
  complete: boolean
}

export interface Wake {
  kind: 'reply' | 'approval' | 'evidence'
  version: string
  revision: number
  since: number
  receivedAt?: number
  expires: number
  quiet: boolean
  reason: string
  binding?: string
  eventId?: string
  text?: string
  inputRevision?: number
}
export type Phase =
  | 'queued' | 'thinking' | 'running' | 'waiting' | 'listening' | 'approval'
  | 'uncertain' | 'done' | 'help' | 'stopped'
export interface WorkTask {
  id: string
  root: string
  parent?: string
  owner: string
  team: string[]
  session?: string
  engine: Engine
  goal: string
  source: string
  limit: number
  grants?: Grant[]
  pins?: { owner: string; value: string }[]
  fingerprint?: string
  experience?: Experience[]
  memories?: Memory[]
  memoryIndex?: string[]
  draftRead?: { call: string; text: string }
  deliveryVersion?: string
  origin?: WorkOrigin
  goalBudget?: string
  openVersion?: 1
  outcomeVersion?: 1
  parallelReviews?: boolean
  negotiation?: boolean
  continuedFrom?: string
  continuedBy?: string
  reworkOf?: string
  feedback?: string
  includeDraft?: boolean
  priorDraft?: string
  reworkSeal?: string
  review?:
    | { decision: 'accepted'; at: number; successor?: never }
    | { decision: 'returned'; at: number; successor: string }
  created: number
  updated: number
  phase: Phase
  history: HistoryEntry[]
  result: string
  attempts: number
  usage: { input: number; output: number; unknown: number }
  pending?: ToolCall
  receipts?: string[]
  wake?: Wake
  waitCount?: number
  lastWake?: { kind: Wake['kind']; at: number; delayMs: number }
}

// This copy is passed to the decision port. Permissions, model pins, links to
// other orders and private draft text are deliberately absent. A pending
// invitation withholds the source until the recipient accepts.
export type DecisionTask = Pick<WorkTask,
  | 'id' | 'root' | 'parent' | 'owner' | 'team' | 'session' | 'engine' | 'goal'
  | 'limit' | 'parallelReviews' | 'negotiation' | 'phase' | 'history' | 'result'
  | 'created' | 'updated' | 'attempts' | 'pending' | 'usage' | 'feedback' | 'draftRead'
> & {
  source?: string
  inviteDeadline?: number
  remaining?: number
  outcomeVersion?: 1
  revisedSource?: boolean
}
export type RootTask = WorkTask & Required<Pick<WorkTask, 'pins' | 'grants' | 'fingerprint'>>
export interface WorkState {
  company: string
  employees: Employee[]
  sessions: EmployeeSession[]
  grants?: Grant[]
  tasks: WorkTask[]
  removed?: string[]
}
