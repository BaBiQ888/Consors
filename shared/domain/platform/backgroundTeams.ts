// A background order never serializes the whole workspace. Capture just the
// approved roster and source, and pin the candidate ranking at admission.
import type { Company, Staff } from '../office/model'
import { profileOf, validAgent, type Profile } from '../employees/agent'
import { validDelegation, type Delegation } from '../office/people'
import { authorizedLocalTools, localCatalog } from '../tools/skills'
import { collaborate, scope, type Model, type Order, type Run, type Result } from '../collaboration/teamwork'
import { verifyRoutine, type VersionRef } from '../projects/procedures'
import { uid } from '../office/journal'

export type TeamTicket = {
  id: string
  company: string
  delegation: Delegation
  order: Order
  profiles: { id: string; role: string; profile: Profile; tools: string[] }[]
  routine?: VersionRef
}
export type TeamStatus = Pick<
  Run,
  'id' | 'goal' | 'lead' | 'created' | 'steps' | 'source' | 'size' | 'engine' | 'calls'
> & {
  members: string[]
  phase: string
  status: 'running' | 'budget' | 'interrupted'
  message?: string
  confirmation?: string
  cached: number
}
export type TeamDelivery = Result & { routine?: VersionRef }

export function teamTicket(c: Company, order: Order, routine?: VersionRef): TeamTicket {
  if (routine) verifyRoutine(c, routine, order.lead)
  const { manager, workers, delegation } = scope(c, order)
  const useModel = order.engine === 'model'
  // Snapshot nested materials, profiles and routine references as well as the roster.
  return structuredClone<TeamTicket>({
    id: uid(),
    company: c.id,
    delegation,
    routine,
    order: { ...order, allowSkills: useModel && order.allowSkills },
    profiles: [manager, ...workers].map((s, i) => {
      const profile = profileOf(s)
      return {
        id: s.id,
        role: s.role,
        profile: useModel ? profile : { model: null, system: '', tools: profile.tools },
        tools:
          i && useModel && order.allowSkills ? authorizedLocalTools(c, s.id).map((t) => t.id) : [],
      }
    }),
  })
}

function ensure(ok: unknown): asserts ok {
  if (!ok) throw Error('请核对协作编号、成员权限和授权资料。')
}
const key = (v: string) => typeof v === 'string' && /^[A-Za-z0-9]{1,64}$/.test(v)
const shape = (obj: object, fields: string[]) =>
  !!obj &&
  typeof obj === 'object' &&
  !Array.isArray(obj) &&
  Object.keys(obj).length === fields.length &&
  fields.every((k) => Object.hasOwn(obj, k))

export function prepareTeam(ticket: TeamTicket, company: string) {
  const { id, order, delegation, profiles, routine } = ticket
  const fields = ['id', 'company', 'order', 'delegation', 'profiles']
  if (Object.hasOwn(ticket, 'routine')) fields.push('routine')
  ensure(shape(ticket, fields))
  ensure(key(id) && key(company) && ticket.company === company)
  ensure(
    shape(order, ['lead', 'goal', 'pool', 'engine', 'source', 'authorized', 'allowSkills']) &&
      order.authorized === true &&
      typeof order.allowSkills === 'boolean',
  )
  ensure(
    shape(order.source, ['id', 'name', 'text']) &&
      key(order.source.id) &&
      typeof order.source.text === 'string',
  )
  if (routine !== undefined)
    ensure(
      shape(routine, ['id', 'version']) &&
        key(routine.id) &&
        Number.isInteger(routine.version) &&
        routine.version >= 1 &&
        routine.version <= 32,
    )
  ensure(validDelegation(delegation, order.lead) && shape(delegation, ['lead', 'pool']))
  ensure(delegation.pool.every((p) => shape(p, ['member', 'relation', 'scores'])))
  const members = [delegation.lead, ...delegation.pool.map((p) => p.member)]
  ensure(
    Array.isArray(profiles) &&
      profiles.length === members.length &&
      Array.isArray(order.pool) &&
      order.pool.length === delegation.pool.length,
  )
  const staff: Staff[] = members.map((m, i) => {
    const p = profiles[i]
    ensure(
      shape(m, [
        'id',
        'name',
        'dept',
        'persona',
        ...(Object.hasOwn(m, 'method') ? ['method'] : []),
      ]),
    )
    ensure(!m.name.includes('\0') && !m.dept.includes('\0'))
    ensure(
      shape(p, ['id', 'role', 'profile', 'tools']) &&
        p.id === m.id &&
        (!i || order.pool[i - 1] === m.id),
    )
    ensure(
      typeof p.role === 'string' &&
        p.role.trim() &&
        !p.role.includes('\0') &&
        p.role.length <= 20 &&
        validAgent(p.profile),
    )
    ensure(
      (order.engine === 'model' || (p.profile.model === null && p.profile.system === '')) &&
        Array.isArray(p.tools) &&
        new Set(p.tools).size === p.tools.length &&
        p.tools.every(
          (x) =>
            i &&
            order.engine === 'model' &&
            order.allowSkills &&
            x !== 'html' &&
            localCatalog.some((t) => t.id === x),
        ),
    )
    return {
      id: m.id,
      name: m.name,
      dept: m.dept,
      role: p.role,
      persona: m.persona,
      agent: p.profile,
      grade: i ? '专员' : '主管',
      boss: i && delegation.pool[i - 1].relation === 'direct' ? order.lead : '',
      look: 0,
      seat: '',
      ...(m.method ? { memory: { method: m.method, task: id, at: 0 } } : {}),
    }
  })
  const installed = localCatalog
    .map((item) => ({
      item,
      issuer: company,
      owners: profiles.filter((p) => p.tools.includes(item.id)).map((p) => p.id),
    }))
    .filter((x) => x.owners.length)
  // The runner cannot inspect any projects, other employees, task history,
  // credentials or external connector grants.
  const context = {
    id: company,
    staff,
    tasks: [],
    m14: { installed, receipts: [] },
  } as unknown as Company
  scope(context, order)
  return context
}

export async function runTeam(
  ticket: TeamTicket,
  created: number,
  signal: AbortSignal,
  model: Model,
  progress: (steps: Run['steps'], phase: string) => void,
): Promise<TeamDelivery> {
  const ctx = prepareTeam(ticket, ticket.company)
  const result = await collaborate(ctx, ticket.order, signal, model, progress, {
    id: ticket.id,
    created,
    delegation: ticket.delegation,
  })
  return { ...result, routine: ticket.routine }
}
