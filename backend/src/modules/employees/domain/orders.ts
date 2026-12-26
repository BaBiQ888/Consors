import type { Employee, Engine, Experience, Grant, Memory, RootTask, WorkState } from './types.ts'
import { check, code, text } from './validation.ts'
import { hash as digest, sessionOf, ended, enabled, maxWorkTurns } from './turns.ts'
import { entryBudgetTarget, validWorkOrigin } from '../../../../../shared/contracts/work-status.ts'
import { isMemoryToken } from '../../../../../shared/contracts/memory.ts'
import { orderLimits } from '../../../../../shared/contracts/work-order.ts'
import { exact, object } from './schema.ts'
import { linkDelivery, priorDelivery, reworkFields } from './delivery-review.ts'
import { sameSource, priorHelp, type WorkRequest } from './continuation.ts'

export type AdmissionInput = Record<string, unknown>
export interface AdmissionPolicy {
  validAgent(value: unknown): value is Employee['profile']
  validateGrants(value: unknown, members: Employee[]): asserts value is Grant[]
  route(employee: Employee): {
    publicRoute: { owner: string; alias: string; model: string; destination: string }
    pin: string
  }
  canRecall?(ref: Experience): Experience | undefined
  canReadMemory?(ref: Memory): boolean
  key: string
  openWork?: boolean
}

export const validExperienceRefs = (state: WorkState, team: string[], engine: Engine, refs: unknown): refs is Experience[] =>
  validSessionRefs(state, team, engine, refs, 'id', code)

export const validMemoryRefs = (state: WorkState, team: string[], engine: Engine, refs: unknown): refs is Memory[] =>
  validSessionRefs(state, team, engine, refs, 'revision', isMemoryToken)

function validSessionRefs(
  state: WorkState, team: string[], engine: Engine, refs: unknown,
  field: 'id' | 'revision', valid: (value: unknown) => boolean,
) {
  return (
    engine === 'model' &&
    Array.isArray(team) &&
    Array.isArray(refs) &&
    refs.length > 0 &&
    refs.length <= Math.min(8, team.length) &&
    refs.every(
      (r: unknown) =>
        exact(r, ['owner', 'session', field]) &&
        code(r.owner) &&
        code(r.session) &&
        valid(r[field]) &&
        team.includes(r.owner) &&
        sessionOf(state, r.owner)?.id === r.session,
    ) &&
    new Set(refs.map((r: { owner: string }) => r.owner)).size === refs.length
  )
}
export { check, code, text }
function roster(rows: unknown, engine: Engine, validAgent: AdmissionPolicy['validAgent']): Employee[] {
  check(Array.isArray(rows) && rows.length >= 1 && rows.length <= 8)
  const members = rows.map((e: unknown) => {
    check(object(e) && code(e.id) && text(e.name, 60) && text(e.role, 60) && validAgent(e.profile))
    const member = { id: e.id, name: e.name, role: e.role, profile: e.profile }
    check(enabled(member, engine), '请检查参与人的模型与摘录权限。')
    return member
  })
  check(new Set(members.map((m) => m.id)).size === members.length)
  return members
}
export function admit(s: WorkState, d: AdmissionInput, policy: AdmissionPolicy, removed = false) {
  const { validAgent, route, canRecall, canReadMemory, key } = policy
  const { id, owner, engine, limit, goal, source, grants, employees, routes, preferences } = d
  check(d.approved === true && code(id) && code(owner) && (engine === 'local' || engine === 'model'))
  check(
    text(goal, orderLimits.goal) &&
      text(source, orderLimits.source, engine === 'model') &&
      typeof limit === 'number' && Number.isSafeInteger(limit) &&
      limit >= 1 &&
      limit <= maxWorkTurns,
  )
  const members = roster(employees, engine, validAgent)
  const team = members.map((m) => m.id)
  check(team.includes(owner))
  const parallel = d.parallelReviews === true
  check(d.parallelReviews === undefined || typeof d.parallelReviews === 'boolean')
  const negotiation = d.negotiation === true
  check(d.negotiation === undefined || typeof d.negotiation === 'boolean')
  if (negotiation) {
    check(engine === 'local' && !parallel, '请单独选择本地协商演练，模型模式由员工自主分工。')
    check(team.length === 3, '协商演练需要一位负责人和两位同事。')
    check(limit >= 11, '协商演练需要至少 11 轮，含一次改派与汇总。')
  }
  if (parallel) {
    check(engine === 'local', '模型模式由员工按本单授权选择是否并行复核。')
    check(team.length >= 3 && team.length <= 5, '演练需要一位负责人和两至四位复核人。')
    const required = 4 + 2 * (team.length - 1)
    check(limit >= required, '本次多人演练至少需要 ' + required + ' 轮。')
  }
  const { experience, memories, origin, continuedFrom } = d
  check(d.outcomeVersion === undefined, '交付协议由平台确定。')
  check(d.memoryIndex === undefined && d.memoryLayers === undefined && d.memoryOwners === undefined, '记忆目录由服务提供。')
  if (memories !== undefined)
    check(validMemoryRefs(s, team, engine, memories), '请核对长期记忆授权与员工会话。')
  const rework = reworkFields(d)
  check(d.goalBudget === undefined, '项目预算由原工作单确定。')
  check(d.continuedBy === undefined, '后续工作单编号由服务记录。')
  if (d.op === 'continue')
    check(code(continuedFrom), '请核对原求助工作单。')
  else check(continuedFrom === undefined, '请使用补料续办入口。')
  if (origin !== undefined) {
    check(
      engine === 'model' && validWorkOrigin(origin) &&
        (origin.topic === undefined || origin.version),
      '请核对自主工作来源，并重新授权员工模型。',
    )
    if (origin.kind === 'mission' || origin.kind === 'delegate') {
      check(origin.version && origin.id === owner, '请重新核对目标负责人和来源版本。')
      if (origin.kind === 'delegate')
        check(members.some((p) => p.id === owner && p.profile.tools.includes('plan_team')),
          '请核对主管的建议分工权限。')
    }
  }
  if (experience !== undefined)
    check(validExperienceRefs(s, team, engine, experience), '请核对经验授权和员工会话。')
  const fingerprint = digest([
    id,
    owner,
    engine,
    limit,
    goal,
    source,
    grants,
    members,
    routes,
    preferences,
    // Preserve older fingerprints when optional rehearsals are off.
    ...(parallel ? [{ parallelReviews: true }] : []),
    ...(negotiation ? [{ negotiation: true }] : []),
    ...(experience ? [{ experience }] : []),
    ...(memories ? [{ memories }] : []),
    ...(origin ? [{ origin }] : []),
    ...(continuedFrom ? [{ continuedFrom }] : []),
    ...(rework ? [{ rework }] : []),
  ])
  // The v1 namespace can only be populated by the authenticated adapter.
  check(policy.openWork || !/^ow1_[0-9a-f]{60}$/.test(id), '该编号为外部应用保留。')
  const prev = s.tasks.find((t) => t.id === id)
  if (prev) {
    check(prev.fingerprint === fingerprint, '同编号的任务已改变，请重新核对。')
    return false
  }
  // A removed child must never become a new source for a stale confirmation.
  check(!/^msg_[0-9a-f]{32}$/.test(id), '该编号为协作子任务保留。')
  check(!removed && !s.removed?.includes(id), '该工作单已被清除，请重新创建。')
  // Check an exact replay first, including after the previous order was removed.
  const work: WorkRequest = { owner, goal, source, engine, parallelReviews: parallel, negotiation }
  const prior = continuedFrom && priorHelp(s.tasks, { ...work, continuedFrom })
  const delivery = rework && priorDelivery(s.tasks, key, { ...work, ...rework })
  check(s.tasks.filter((t) => !t.parent).length < 32, '已保留 32 份工作单。请先下载并清除旧单。')
  check(s.tasks.filter((t) => !t.parent && !ended(t)).length < 8, '已有 8 份活跃工作单，稍后再试。')
  if (experience)
    check(
      experience.every((ref) => canRecall?.(ref)),
      '已选经验不可用，请刷新后重新授权。',
    )
  if (memories)
    check(
      memories.every((ref) => canReadMemory?.(ref)),
      '长期记忆已变化，请刷新后重新核对。',
    )
  policy.validateGrants(grants, members)
  check(
    grants.every((g) => g.owners.length > 0) && grants.length <= orderLimits.grants,
    '每单最多选择 16 项能力，请为每项指定员工。',
  )
  check(engine === 'model' || !grants.length, '本地演练只使用内置工具。')
  const pins: RootTask['pins'] = []
  if (engine === 'model') {
    check(
      Array.isArray(routes) && routes.length === members.length,
      '需要先配置员工模型并核对接收地址。',
    )
    for (const e of members) {
      const { publicRoute: r, pin } = route(e),
        confirmed: unknown = routes.find((x: unknown) => object(x) && x.owner === e.id)
      check(
        object(confirmed) && Object.entries(r).every(([k, value]) => value === confirmed[k]),
        '模型或接收地址已变化，请刷新后重新授权。',
      )
      pins.push({ owner: e.id, value: pin })
    }
  }
  if (engine === 'model') check(preferences == null || Array.isArray(preferences))
  for (const e of members) {
    const previous = s.employees.find((p) => p.id === e.id)
    check(
      !previous ||
        digest(previous) === digest(e) ||
        !s.tasks.some((t) => !ended(t) && t.team.includes(e.id)),
      '在执行员工的配置已变化，请先停止旧工作单。',
    )
    if (engine === 'model') {
      const preference: unknown = Array.isArray(preferences)
        ? preferences.find((p: unknown) => object(p) && p.owner === e.id)
        : undefined
      check(
        (sessionOf(s, e.id)?.preference || '') === (object(preference) ? preference.text ?? '' : ''),
        '员工偏好已变化，请重新核对。',
      )
    }
  }
  // A desk follow-up keeps the original goal budget even if the predecessor
  // is removed. An entry follow-up must match every part of its source.
  const previous = prior || delivery
  if (previous) check(sameSource(previous, { origin }), '原入口或工作版本已变化，请重新核对。')
  const goalBudget = previous && !origin ? previous.goalBudget ??
    (previous.origin?.kind === 'team' ? entryBudgetTarget(previous.origin) : undefined) : undefined
  if (prior) prior.continuedBy = id
  s.employees = [...s.employees.filter((e) => !team.includes(e.id)), ...members]
  const now = Date.now()
  const task: RootTask = {
    id,
    root: id,
    ...(policy.openWork ? { openVersion: 1 } : {}),
    // Keep the contract of in-flight orders across upgrades. Only newly
    // admitted versioned entries and their follow-up work opt in here.
    ...(engine === 'model' && (origin?.version || prior || rework) ? { outcomeVersion: 1 } : {}),
    owner,
    goal,
    source,
    team,
    engine,
    limit,
    grants,
    pins,
    ...(parallel ? { parallelReviews: true } : {}),
    ...(negotiation ? { negotiation: true } : {}),
    ...(experience ? { experience } : {}),
    ...(memories ? { memories } : {}),
    ...(origin ? { origin } : {}),
    ...(goalBudget ? { goalBudget } : {}),
    ...(continuedFrom ? { continuedFrom } : {}),
    fingerprint,
    phase: 'queued',
    created: now,
    updated: now,
    history: [
      {
        type: 'create',
        at: now,
        text:
          engine === 'model'
            ? '已授权员工模型自主处理。'
            : negotiation
              ? '已授权本机协商与动态拆解演练，无模型请求。'
              : parallel
                ? '已授权本机多人并行复核演练，无模型请求。'
                : '已授权本机演练，无模型请求。',
      },
    ],
    result: '',
    attempts: 0,
    usage: { input: 0, output: 0, unknown: 0 },
  }
  if (delivery && rework) linkDelivery(key, delivery, task, rework)
  s.tasks.push(task)
  return true
}

// An employee profile contains private instructions. Preserve it only while
// a retained order still references the participant. Sessions live separately.
export function pruneRoster(state: WorkState) {
  if (!state.employees?.length) return
  const used = new Set<string>()
  for (const task of state.tasks) {
    used.add(task.owner)
    for (const id of task.team ?? []) used.add(id)
  }
  state.employees = state.employees.filter((person) => used.has(person.id))
}

// A restriction can remove permissions only. A malformed owner list must
// never authorize an employee through substring matching.
export function restrictedRoots(state: WorkState, { people, permits }: AdmissionInput) {
  check(Array.isArray(people) && Array.isArray(permits))
  const keepsEmployee = (id: string) => {
    const employee = state.employees.find((e) => e.id === id)
    if (!employee) return false
    const fingerprint = digest(employee)
    return people.some((p: unknown) => object(p) && p.id === id && p.hash === fingerprint)
  }
  const keepsGrant = (g: Grant) =>
    permits.some((p: unknown) => {
      if (!object(p) || p.id !== g.id || p.hash !== digest(g.item)) return false
      const owners = p.owners
      return Array.isArray(owners) && g.owners.every((owner) => owners.includes(owner))
    })
  return state.tasks
    .filter(
      (t) =>
        !t.parent && !ended(t) && (!t.team.every(keepsEmployee) || !t.grants?.every(keepsGrant)),
    )
    .map((t) => t.id)
}
