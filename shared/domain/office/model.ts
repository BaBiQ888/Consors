import type { Appearance } from './appearance'
import type { EmployeeSession, PendingSpeech } from './sessions'
import type { Portfolio } from '../projects/deliveryProject'
import type { M25Data } from './industries'
import type { M26Data } from '../projects/retrospective'
import type { M27Data } from '../projects/procedures'
import type { M34Data } from '../knowledge/memory'
import type { M46Data } from '../knowledge/learning'
import type { M35Data } from '../employees/scheduling'
import type { M20Data } from './social'
import type { M21Data } from './expansion'
import type { M23Data } from '../collaboration/partnerships'
import type { M24Data } from '../organization/marketplace'
import type { M13Data } from '../collaboration/teamwork'
import type { M14Data } from '../tools/skills'
import type { M15Data } from '../knowledge/library'
import type { M16Data } from '../collaboration/meetings'
import type { M17Data } from './talent'
import type { M18Data } from '../projects/documents'
import type { M19Data } from '../organization/finance'
import type { Layout } from './layout'
import type { Profile } from '../employees/agent'
import type { Memory, Persona, grades } from './people'
import type { Duty } from '../../application/duty'
import type { Preference } from '../projects/review'
import type { GoalProject, Project } from '../collaboration/project'
import type { Work } from '../platform/work'

// This is the public company data contract. Internal consumers of operations
// import their specific rule module rather than loading the snapshot validators.
export { width, depth, fixed, petPads, footprint, allowed, newItem, route } from './layout'
export { uid, log } from './journal'
export { decor, hues, lookNames, makeCompany, firstSave, canManage } from './identity'
export { duration, addTask, progress, advance, transition } from './tasks'
export { storeKey, backup, restore, interrupt } from './snapshot'

export type Point = { x: number; z: number }
export type Staff = {
  // Rotated on rehire, so a stale plugin shelf cannot re-enrol this identity.
  pluginIdentity?: string
  agent?: Profile
  persona?: Persona
  memory?: Memory
  grade?: (typeof grades)[number]
  id: string
  name: string
  role: string
  dept: string
  boss: string
  look: number
  appearance?: Appearance
  seat: string
}
export type Item = Point & {
  id: string
  kind: 'desk' | 'plant' | 'lamp' | 'stool' | 'sofa' | 'shelf'
  rotation?: number
}
export type Task = {
  id: string
  owner: string
  title: string
  created: number
  started: number
  elapsed: number
  state: 'doing' | 'paused' | 'review' | 'done' | 'blocked' | 'failed' | 'stopped'
  work?: Work
  fileVersions?: import('../projects/fileVersions').FileVersion[]
  round: number
}
export type Company = {
  hiring?: import('./hiring').HiringPolicy[]
  employeeSessions?: EmployeeSession[]
  pendingSpeeches?: PendingSpeech[]
  portfolio?: Portfolio
  m34?: M34Data
  m35?: M35Data
  m46?: M46Data
  m25?: M25Data
  m26?: M26Data
  m27?: M27Data
  m20?: M20Data
  m21?: M21Data
  m23?: M23Data
  m24?: M24Data
  m19?: M19Data
  m17?: M17Data
  m13?: M13Data
  m14?: M14Data
  m15?: M15Data
  m16?: M16Data
  m18?: M18Data
  id: string
  name: string
  depts: string[]
  staff: Staff[]
  layout?: Layout
  items: Item[]
  tasks: Task[]
  duty?: Duty
  // Answers the owner gave once for automatic work. See shared/application/autonomy.ts.
  autonomy?: { providers: string[]; free: string[] }
  projects?: Project[]
  goalProjects?: GoalProject[]
  preferences?: Preference[]
  events: { time: number; text: string }[]
}
export type Save = { active: string; companies: Company[] }
