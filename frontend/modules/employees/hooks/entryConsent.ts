import { useEffect, useState } from 'react'
import type { Company } from '../../../../shared/domain/office/model'
import type { WorkOrigin } from '../../../../shared/contracts/handoff'
import type { ExperienceGrant } from './useExperience'
import { gateway } from '../application/pi'
import { callHarness } from '../../platform/application/workspace'
import { activeStaff, importedGrants, orderPerson, type SessionView } from './harnessClient'

// Only selected, still eligible people and explicitly checked tool assignments
// can enter the command. Rebuild on submit because the plugin store is mutable.
export function entryRoster(
  c: Company,
  members: string[] | undefined,
  selected: string[],
  permissions: string[],
  scheduled: boolean,
) {
  const candidates = activeStaff(c).filter((s) => !members || members.includes(s.id))
  const people = candidates.filter((s) => selected.includes(s.id))
  const employees = people.map(orderPerson)
  const routes = people.map((s) => {
    const model = gateway(s, 'autonomous')
    const route = model?.routes.find((r) => r.alias === model.model)
    return {
      owner: s.id,
      alias: route?.alias || '',
      model: route?.model || '',
      destination: route?.destination || '',
    }
  })
  const tools = scheduled
    ? []
    : importedGrants(c).filter((g) => employees.some((e) => g.owners.includes(e.id)))
  const grants = tools.flatMap(({ id, kind, owners, item }) => {
    const chosen = employees.filter(
      (e) => owners.includes(e.id) && permissions.includes(pair(id, e.id)),
    )
    return chosen.length ? [{ id, kind, item, owners: chosen.map((e) => e.id) }] : []
  })
  return { candidates, employees, routes, tools, grants }
}

export type EntryOrder = Pick<ReturnType<typeof entryRoster>, 'employees' | 'routes' | 'grants'> & {
  id: string
  engine: 'model'
  approved: true
  owner: string
  limit: number
  goal: string
  source: string
  preferences: { owner: string; text: string }[]
  origin: WorkOrigin
  experience?: ExperienceGrant[]
  memories?: { owner: string; session: string; revision: string }[]
}

export const pair = (id: string, owner: string) => JSON.stringify([id, owner])
export const toggle = (list: string[], id: string) =>
  list.includes(id) ? list.filter((item) => item !== id) : [...list, id]

type Choice = { scope: string; sessions?: SessionView[]; error?: string }

// Read only the selected employees' existing preferences. A previous roster's
// data cannot authorize a new selection while its request is pending.
export function useEntrySessions(company: string, selected: string[], enabled: boolean) {
  const [attempt, retry] = useState(0)
  const [choice, set] = useState<Choice>()
  const scope = JSON.stringify([company, selected, attempt])
  useEffect(() => {
    set(undefined)
    if (!enabled) return
    const controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(10000)])
    const [, owners] = JSON.parse(scope) as [string, string[]]
    void callHarness(company, { op: 'sessions', owners }, signal)
      .then(({ sessions }: { sessions: SessionView[] }) => {
        if (controller.signal.aborted) return
        signal.throwIfAborted()
        if (
          !Array.isArray(sessions) ||
          new Set(sessions.map((s) => s.owner)).size !== sessions.length ||
          !sessions.every(
            (s) =>
              owners.includes(s.owner) &&
              (s.preference === undefined ||
                (typeof s.preference === 'string' && s.preference.length <= 400)),
          )
        )
          throw Error()
        set({ scope, sessions })
      })
      .catch(() => {
        if (!controller.signal.aborted) set({ scope, error: '员工偏好读取失败，请重新核对。' })
      })
    return () => controller.abort()
  }, [company, scope, enabled])
  return {
    ...(enabled && choice?.scope === scope ? choice : {}),
    refresh: () => retry((n) => n + 1),
  }
}

// Keep only opaque identifiers for unacknowledged writes in this tab. The
// record is never a grant. Reading it can only trigger a status lookup.
const pendingKey = 'consors:entry:pending:v1'
function pending() {
  const raw = sessionStorage.getItem(pendingKey)
  if (raw && raw.length > 12288) throw Error('请先核对员工后台记录。')
  const records = raw ? JSON.parse(raw) : {}
  if (
    !records ||
    Array.isArray(records) ||
    typeof records !== 'object' ||
    Object.keys(records).length > 32 ||
    !Object.values(records).every((id) => typeof id === 'string' && /^[a-z0-9]{1,64}$/.test(id))
  )
    throw Error('请先核对员工后台记录。')
  return records as Record<string, string>
}
export function pendingId(key: string) {
  return pending()[key]
}
export function rememberPending(key: string, id: string) {
  const records = pending()
  if (records[key] && records[key] !== id) throw Error('请先核对上一单的回执。')
  if (!records[key] && Object.keys(records).length >= 32) throw Error('请先核对待确认的工作单。')
  records[key] = id
  sessionStorage.setItem(pendingKey, JSON.stringify(records))
}
export function clearPending(key: string, id: string) {
  const records = pending()
  if (records[key] !== id) return
  delete records[key]
  if (Object.keys(records).length) sessionStorage.setItem(pendingKey, JSON.stringify(records))
  else sessionStorage.removeItem(pendingKey)
}
