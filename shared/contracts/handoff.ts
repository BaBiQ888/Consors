export type RoutineRef = { id: string; version: number }
export type Seed = {
  name: string
  text: string
  goal?: string
  lead?: string
  routine?: RoutineRef
  workspaceRef?: { id: string; version: number }
  parentRun?: string
  // Review material travels with the explicit transfer, never in a trace.
  reference?: string
  authorId?: string
}
