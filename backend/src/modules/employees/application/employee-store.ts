import type { EmployeeSession, SessionRepository } from '../domain/session.ts'
import type { Experience, Memory, WorkOrigin, WorkState, WorkTask } from '../domain/types.ts'
import type { EntryCard } from './entry.ts'
import type { MemoryLayer } from '../../../../../shared/contracts/memory.ts'

interface EmployeeSessions extends SessionRepository {
  list(space: string, owners?: string[]): EmployeeSession[]
  updatePreference(space: string, session: EmployeeSession): void
}

export interface ExperienceSave {
  source: string
  root?: string
  text: string
  kind: 'manual' | 'proposal'
}
interface ExperienceEntry extends Experience {
  source: string
  kind: ExperienceSave['kind']
  text: string
  created: number
}
interface ExperienceRepository {
  get(space: string, owner: string, session: string, id: string): ExperienceEntry | undefined
  list(space: string, owner: string, session: string): ExperienceEntry[]
  forgotten(space: string, owner: string, session: string): string[]
  remember(space: string, owner: string, session: string, input: ExperienceSave): ExperienceEntry
  forget(space: string, owner: string, session: string, id: string): boolean
}

export interface MemorySave {
  revision: string
  id?: string
  title: string
  text: string
  source?: string
  replacementSource?: string
  layer?: MemoryLayer
  compress?: true
}
export interface MemoryForget {
  revision: string
  id: string
}
interface MemoryEntry {
  id: string
  title: string
  text: string
  source?: string
  layer?: MemoryLayer
  updated: number
}
interface MemoryPage extends Memory {
  entries: MemoryEntry[]
}
interface MemoryRepository {
  index(space: string, owner: string, session: string): Memory & { titles: string[]; layers?: MemoryLayer[] }
  list(space: string, owner: string, session: string): MemoryPage
  get(space: string, owner: string, session: string, revision: string, slot: number): MemoryEntry
  checkSave(space: string, owner: string, session: string, input: MemorySave): void
  save(space: string, owner: string, session: string, input: MemorySave): MemoryPage
  checkForget(space: string, owner: string, session: string, input: MemoryForget): void
  forget(space: string, owner: string, session: string, input: MemoryForget): MemoryPage
}

export interface StatusFilter {
  attention?: boolean
  owner?: string
  limit: number
  before?: { active: 0 | 1; updated: number; id: string }
}
interface WorkSummary extends Pick<WorkTask, 'id' | 'root' | 'owner' | 'updated' | 'engine' | 'attempts'> {
  kind: 'harness'
  status: string
  waiting: number
  used: number
  limit: number
  origin?: WorkOrigin
  delivery?: string
  rework?: true
}

// A work snapshot and its summary projections have a single owner and commit.
// Personal memories and experience have their own session and revision checks.
export interface EmployeeStore {
  readonly sessionStore: EmployeeSessions
  readonly experience: ExperienceRepository
  readonly memory: MemoryRepository
  keys(): string[]
  read(key: string): WorkState | undefined
  write(key: string, state: WorkState): void
  revision(key: string): string
  workStatusRevision(key: string): string
  workStatus(key: string, query: StatusFilter): { revision: string; items: WorkSummary[] }
  entryPage(key: string, origin: WorkOrigin, order?: string): { items: EntryCard[]; more: boolean }
  hasEntry(key: string, origin: WorkOrigin, order?: string): boolean
  wasRemoved(key: string, id: string): boolean
  remove(key: string): void
  close(): void
}
