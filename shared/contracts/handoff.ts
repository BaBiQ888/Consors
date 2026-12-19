export type RoutineRef = { id: string; version: number }
export type WorkOrigin = {
  kind: 'private' | 'agent' | 'audit' | 'revision' | 'chat' | 'meeting' | 'team' | 'schedule' | 'mission' | 'delegate'
  id: string
  // Optional source revision for direct work. It never grants permission to write.
  version?: string
  topic?: number
}
export type Seed = {
  transfer?: { company: string; origin: WorkOrigin }
  workRoot?: string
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
