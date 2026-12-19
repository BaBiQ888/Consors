export interface WorkspaceRef {
  id: string
  version: number
}
export type CheckWorkspace = (owner: string, ref: WorkspaceRef) => void

export interface Job {
  id: string
  title: string
  goal: string
  size: number
  created: number
  due: number
  updated: number
  status: 'queued' | 'running' | 'done' | 'failed' | 'stopped'
  work: string | null
  revision: number | null
  body?: string | null
}
export interface JobInput {
  id: string
  owner: string
  title: string
  goal: string
  input: string
}
export interface JobSubmission extends JobInput {
  signature: string
  ref?: WorkspaceRef
  created: number
  due: number
}
export interface JobRepository {
  write<T>(work: () => T): T
  detail(owner: string, id: string): Job | undefined
  list(owner: string): Job[]
  prior(owner: string, id: string): { signature: string | null } | undefined
  quota(owner: string, since: number): { pending: number; kept: number; daily: number }
  add(submission: JobSubmission): void
  stop(owner: string, id: string, now: number): boolean
  remove(owner: string, id: string, now: number): boolean
  purge(through: number): void
  claim(lease: string, until: number, now: number): JobInput | undefined
  finish(owner: string, id: string, lease: string, body: string | null, now: number): void
  unclaim(owner: string, id: string, lease: string): void
  notifications(owner: string): Pick<Job, 'id' | 'status' | 'updated'>[]
}
