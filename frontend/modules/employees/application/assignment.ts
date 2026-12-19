import type { AssignmentPlan, Delegation } from '../../../../shared/domain/office/people'
import type { Material, Engine } from '../../../../shared/domain/platform/work'
export type Assignment = {
  delegation?: Delegation
  auto?: boolean
  plan?: AssignmentPlan
  shareStyle?: boolean
  audit?: boolean
  owner: string
  prompt: string
  source: Material
  engine: Engine
  authorized: boolean
}
