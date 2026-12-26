import type { Database } from '../../infrastructure/storage/database.ts'
import type { WorkspaceRef } from './domain/jobs.ts'
import { execute } from '../../generated/worker.js'
import { jobStore } from './persistence/job-store.ts'
import { JobService } from './application/job-service.ts'

export function openCloudJobs(
  db: Database,
  clock = Date.now,
  assertWorkspaceRef?: (db: Database, owner: string, ref: WorkspaceRef) => void,
) {
  const service = new JobService(
    jobStore(db),
    clock,
    execute,
    assertWorkspaceRef && ((owner, ref) => assertWorkspaceRef(db, owner, ref)),
  )
  return {
    request: service.request.bind(service),
    tick: service.tick.bind(service),
    notifications: service.notifications.bind(service),
    close: service.close.bind(service),
    health: service.health.bind(service),
  }
}
