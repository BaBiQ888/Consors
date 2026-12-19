import { openEnterprise } from './enterprise.mjs'
import { openM40 } from './jobs.mjs'
import { openM41, assertWorkspaceRef } from './collaboration.mjs'
import { randomBytes } from 'node:crypto'
import { openStationDatabase } from '../persistence/station.mjs'
import { sessionStore } from '../persistence/session-store.mjs'
import { snapshotStore } from '../persistence/snapshot-store.mjs'
import { openSessions } from './sessions.mjs'
import { openSnapshots } from './snapshots.mjs'
import { CloudError, check, object } from '../domain/cloud.mjs'
export function openCloud({ path, database, invite = '', clock = Date.now, billing }) {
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

function startStation(db, invite, clock, billing) {
  let closed = false
  const ensureOpen = () => check(!closed, 503, '同步服务已关闭。')
  const sessions = openSessions(sessionStore(db), clock, invite, ensureOpen)
  const snapshots = openSnapshots(snapshotStore(db), clock, sessions)
  const { authenticate, authorize } = sessions
  // A short, public code for comparing two connections to this running service.
  // It neither identifies a machine nor grants access to an account.
  const station = randomBytes(6).toString('hex')
  const enterprise = openEnterprise(db, clock, authorize, billing)
  const collaboration = openM41(db, clock)
  const jobs = openM40(db, clock, assertWorkspaceRef)
  function pump() {
    if (!closed)
      void jobs.tick().catch(() => {
        if (!closed) console.error('本轮云端任务执行失败，将在下轮重试。')
      })
  }
  pump()
  const jobTimer = setInterval(pump, 1000)
  jobTimer.unref()

  function inbox(owner) {
    function notices(module, source) {
      return source.notifications(owner).map(({ id, title, detail, level, at, target }) => ({
        id: module + ':' + id,
        module,
        title,
        detail,
        level,
        at,
        ...(target ? { target } : {}),
      }))
    }
    return {
      items: [...notices(40, jobs), ...notices(41, collaboration)]
        .sort((a, b) => b.at - a.at)
        .slice(0, 200),
    }
  }

  async function request(data) {
    try {
      ensureOpen()
      check(object(data))
      if (data.action === 'jobsHealth') return jobs.health()
      if (data.action === 'station') return { station }
      if (data.action === 'register' || data.action === 'login') return await authenticate(data)
      const owner = authorize(data.session)
      if (data.action === 'enterprise') return await enterprise.request(owner, data)
      if (data.action === 'jobs') return jobs.request(data, owner)
      if (data.action === 'collab') return collaboration.request(data, owner)
      if (data.action === 'inbox') {
        check(Object.keys(data).length === 2)
        return inbox(owner)
      }

      if (['devices', 'disconnect', 'logout'].includes(data.action))
        return sessions.manage(data, owner)
      return snapshots(data, owner)
    } catch (error) {
      if (error instanceof CloudError) throw error
      if (
        error?.name === 'CloudError' &&
        [400, 401, 403, 404, 409, 413, 429, 502, 503].includes(error.status)
      )
        throw new CloudError(error.status, error.message)
      throw new CloudError(503, '同步服务暂不可用，请稍后重试。')
    }
  }

  return {
    request,
    worker(command) {
      ensureOpen()
      return enterprise.worker(command)
    },
    async webhook(raw, signature) {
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
