import type { BillingOptions } from './billing.ts'
import type { Database } from '../../infrastructure/storage/database.ts'
import { openEnterprise } from './enterprise.ts'
import { openCloudJobs } from './jobs.ts'
import { openCollaborationService, assertWorkspaceRef } from './collaboration.ts'
import { randomBytes } from 'node:crypto'
import { openStationDatabase } from './persistence/station.ts'
import { sessionStore } from './persistence/session-store.ts'
import { snapshotStore } from './persistence/snapshot-store.ts'
import { openSessions } from './application/sessions.ts'
import { openSnapshots } from './application/snapshots.ts'
import { stationController } from './controllers/station.ts'
import { check } from './domain/cloud.ts'
export interface StationOptions {
  path?: string
  database?: Database
  invite?: string
  clock?: () => number
  billing?: BillingOptions
}
export function openCloud({
  path,
  database,
  invite = '',
  clock = Date.now,
  billing,
}: StationOptions) {
  check(
    typeof invite === 'string' && invite.length <= 512 && (!invite || invite.trim()),
    400,
    '请检查同步服务注册码配置。',
  )

  const db = openStationDatabase(path, database)
  try {
    return startStation(db, invite, clock, billing)
  } catch (error) {
    db.close()
    throw error
  }
}

function startStation(db: Database, invite: string, clock: () => number, billing?: BillingOptions) {
  let closed = false
  const ensureOpen = () => check(!closed, 503, '同步服务已关闭。')
  const sessions = openSessions(sessionStore(db), clock, invite, ensureOpen)
  const snapshots = openSnapshots(snapshotStore(db), clock, sessions)
  const { authorize } = sessions
  // A short, public code for comparing two connections to this running service.
  // It neither identifies a machine nor grants access to an account.
  const station = randomBytes(6).toString('hex')
  const enterprise = openEnterprise(db, clock, authorize, billing)
  const collaboration = openCollaborationService(db, clock)
  const jobs = openCloudJobs(db, clock, assertWorkspaceRef)
  function pump() {
    if (!closed)
      void jobs.tick().catch(() => {
        if (!closed) console.error('本轮云端任务执行失败，将在下轮重试。')
      })
  }
  pump()
  const jobTimer = setInterval(pump, 1000)
  jobTimer.unref()

  return {
    request: stationController({
      ensureOpen,
      station,
      sessions,
      snapshots,
      enterprise,
      jobs,
      collaboration,
    }),
    worker(command: unknown) {
      ensureOpen()
      return enterprise.worker(command)
    },
    async webhook(raw: unknown, signature: unknown) {
      ensureOpen()
      try {
        return await enterprise.webhook(raw, signature)
      } catch (error) {
        // Closing the station during a remote lookup must not expose database internals.
        ensureOpen()
        throw error
      }
    },
    close() {
      if (closed) return
      closed = true
      clearInterval(jobTimer)
      try {
        jobs.close()
      } finally {
        db.close()
      }
    },
  }
}
