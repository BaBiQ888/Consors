import { CloudError, check, object } from '../domain/cloud.ts'
import type { openSnapshots } from '../application/snapshots.ts'
import type { openSessions } from '../application/sessions.ts'
import type { JobService } from '../application/job-service.ts'
import type { openCollaboration } from '../application/collaboration-service.ts'
import type { enterpriseRequest } from '../application/enterprise-service.ts'

interface Notice {
  id: string
  title: string
  detail: string
  level: string
  at: number
  target?: string
}

interface StationServices {
  ensureOpen(): void
  station: string
  sessions: ReturnType<typeof openSessions>
  snapshots: ReturnType<typeof openSnapshots>
  enterprise: { request: ReturnType<typeof enterpriseRequest> }
  jobs: Pick<JobService, 'health' | 'request' | 'notifications'>
  collaboration: ReturnType<typeof openCollaboration>
}

export function stationController({
  ensureOpen,
  station,
  sessions,
  snapshots,
  enterprise,
  jobs,
  collaboration,
}: StationServices) {
  function inbox(owner: string) {
    function notices(module: 40 | 41, source: { notifications(owner: string): Notice[] }) {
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

  async function request(data: unknown) {
    try {
      ensureOpen()
      check(object(data))
      if (data.action === 'jobsHealth') return jobs.health()
      if (data.action === 'station') return { station }
      if (data.action === 'register' || data.action === 'login')
        return await sessions.authenticate(data)
      const owner = sessions.authorize(data.session)
      // Internal gateway call only, never returned by the public cloud handler.
      if (data.action === 'handoffOwner') return { owner }
      if (data.action === 'enterprise') return await enterprise.request(owner, data)
      if (data.action === 'jobs') return jobs.request(data, owner)
      if (data.action === 'collab') return collaboration.request(data, owner)
      if (data.action === 'inbox') {
        check(Object.keys(data).length === 2)
        return inbox(owner)
      }

      if (
        typeof data.action === 'string' &&
        ['devices', 'disconnect', 'logout'].includes(data.action)
      )
        return sessions.manage(data, owner)
      return snapshots(data, owner)
    } catch (error) {
      if (error instanceof CloudError) throw error
      if (
        object(error) &&
        error.name === 'CloudError' &&
        typeof error.message === 'string' &&
        typeof error.status === 'number' &&
        [400, 401, 403, 404, 409, 413, 429, 502, 503].includes(error.status)
      )
        throw new CloudError(error.status, error.message)
      throw new CloudError(503, '同步服务暂不可用，请稍后重试。')
    }
  }

  return request
}
