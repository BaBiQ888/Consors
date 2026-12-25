import type { Profile } from '../../domain/employees/agent'
import type { Delegation, AssignmentPlan, Style } from '../../domain/office/people'
import type { Engine, Material, Output, Scope } from '../../domain/platform/work'
import type { Decision } from '../../domain/collaboration/project'
import type { Opening, Feedback } from '../../domain/projects/review'

export type Ticket = {
  profile?: Profile
  omitPreference?: true
  staffing?: true
  chatOnly?: true
  id: string
  target: string
  scope: Scope
  role: string
  prompt: string
  source: Material
  name: string
  engine: Engine
} & (
  | { kind: 'agent' | 'private' | 'audit' | 'reply' | 'cover'; style?: Style }
  | { kind: 'delegate'; delegation: Delegation }
  | { kind: 'mission'; plan: AssignmentPlan }
  | { kind: 'revision'; feedback: Feedback }
  | { kind: 'article'; title: string; decision: Decision; style?: Opening; designer: Scope }
)
export type Checkpoint = Output & { at: number }
export type Delivery = { output: Output; written?: Checkpoint }

export type Ref = Pick<Ticket, 'id' | 'kind' | 'target'>
