import { hash as digest, sessionOf, ended, enabled } from './turns.mjs'
import { validWorkOrigin } from '../../../../shared/contracts/work-status.mjs'
import { isMemoryToken } from '../../../../shared/contracts/memory.mjs'
import { exact } from './schema.mjs'
import { linkDelivery, priorDelivery, reworkFields } from './delivery-review.mjs'
import { priorHelp } from './continuation.mjs'

export const validExperienceRefs = (state, team, engine, refs) =>
  validSessionRefs(state, team, engine, refs, 'id', code)

export const validMemoryRefs = (state, team, engine, refs) =>
  validSessionRefs(state, team, engine, refs, 'revision', isMemoryToken)

function validSessionRefs(state, team, engine, refs, field, valid) {
  return (
    engine === 'model' &&
    Array.isArray(team) &&
    Array.isArray(refs) &&
    refs.length > 0 &&
    refs.length <= Math.min(8, team.length) &&
    refs.every(
      (r) =>
        exact(r, ['owner', 'session', field]) &&
        code(r.owner) &&
        code(r.session) &&
        valid(r[field]) &&
        team.includes(r.owner) &&
        sessionOf(state, r.owner)?.id === r.session,
    ) &&
    new Set(refs.map((r) => r.owner)).size === refs.length
  )
}
export const code = (v) => typeof v === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(v)
export const text = (v, n, optional = false) =>
  typeof v === 'string' &&
  (optional || !!v.trim()) &&
  v.length <= n &&
  !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u202a-\u202e\u2066-\u2069\ud800-\udfff]/u.test(v)
export const check = (ok, msg = '请核对员工、任务及本次授权。') => {
  if (!ok) throw Error(msg)
}
function roster(rows, engine, validAgent) {
  check(Array.isArray(rows) && rows.length >= 1 && rows.length <= 8)
  const members = rows.map((e) => {
    check(code(e?.id) && text(e.name, 60) && text(e.role, 60) && validAgent(e.profile))
    check(enabled(e, engine), '请检查参与人的模型与摘录权限。')
    return { id: e.id, name: e.name, role: e.role, profile: e.profile }
  })
  check(new Set(members.map((m) => m.id)).size === members.length)
  return members
}
export function admit(s, d, policy, removed = false) {
  const { validAgent, validateGrants, route, canRecall, canReadMemory, key } = policy
  const { id, owner, engine, limit, goal, source, grants, employees, routes, preferences } = d
  check(d.approved === true && code(id) && code(owner) && ['local', 'model'].includes(engine))
  check(
    text(goal, 1200) &&
      text(source, 12000, engine === 'model') &&
      Number.isSafeInteger(limit) &&
      limit >= 1 &&
      limit <= 24,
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
  check(d.memoryIndex === undefined && d.memoryOwners === undefined, '记忆目录由服务提供。')
  if (memories !== undefined)
    check(validMemoryRefs(s, team, engine, memories), '请核对长期记忆授权与员工会话。')
  const rework = reworkFields(d)
  check(d.continuedBy === undefined, '后续工作单编号由服务记录。')
  if (d.op === 'continue')
    check(code(continuedFrom) && origin === undefined, '请核对原求助工作单。')
  else check(continuedFrom === undefined, '请使用补料续办入口。')
  if (origin !== undefined) {
    check(
      engine === 'model' && validWorkOrigin(origin) &&
        (origin.topic === undefined || origin.version),
      '请核对自主工作来源，并重新授权员工模型。',
    )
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
  const prior = continuedFrom && priorHelp(s.tasks, d)
  const delivery = rework && priorDelivery(s.tasks, key, d)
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
  validateGrants(grants, members)
  check(
    grants.every((g) => g.owners.length > 0) && grants.length <= 16,
    '每单最多选择 16 项能力，请为每项指定员工。',
  )
  check(engine === 'model' || !grants.length, '本地演练只使用内置工具。')
  const pins = []
  if (engine === 'model') {
    check(
      Array.isArray(routes) && routes.length === members.length,
      '需要先配置员工模型并核对接收地址。',
    )
    for (const e of members) {
      const { publicRoute: r, pin } = route(e),
        confirmed = routes.find((x) => x.owner === e.id)
      check(
        confirmed && Object.keys(r).every((k) => r[k] === confirmed[k]),
        '模型或接收地址已变化，请刷新后重新授权。',
      )
      pins.push({ owner: e.id, value: pin })
    }
  }
  for (const e of members) {
    const previous = s.employees.find((p) => p.id === e.id)
    check(
      !previous ||
        digest(previous) === digest(e) ||
        !s.tasks.some((t) => !ended(t) && t.team.includes(e.id)),
      '在执行员工的配置已变化，请先停止旧工作单。',
    )
    if (engine === 'model')
      check(
        (sessionOf(s, e.id)?.preference || '') ===
          (preferences?.find((p) => p.owner === e.id)?.text ?? ''),
        '员工偏好已变化，请重新核对。',
      )
  }
  if (prior) prior.continuedBy = id
  s.employees = [...s.employees.filter((e) => !team.includes(e.id)), ...members]
  const now = Date.now()
  const task = {
    id,
    root: id,
    ...(policy.openWork ? { openVersion: 1 } : {}),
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
  if (delivery) linkDelivery(key, delivery, task, rework)
  s.tasks.push(task)
  return true
}

// An employee profile contains private instructions. Preserve it only while
// a retained order still references the participant. Sessions live separately.
export function pruneRoster(state) {
  if (!state.employees?.length) return
  const used = new Set()
  for (const task of state.tasks) {
    used.add(task.owner)
    for (const id of task.team ?? []) used.add(id)
  }
  state.employees = state.employees.filter((person) => used.has(person.id))
}

// A restriction can remove permissions only. A malformed owner list must
// never authorize an employee through substring matching.
export function restrictedRoots(state, { people, permits }) {
  check(Array.isArray(people) && Array.isArray(permits))
  const keepsEmployee = (id) => {
    const employee = state.employees.find((e) => e.id === id)
    if (!employee) return false
    const fingerprint = digest(employee)
    return people.some((p) => p?.id === id && p.hash === fingerprint)
  }
  const keepsGrant = (g) =>
    permits.some(
      (p) =>
        p?.id === g.id &&
        p.hash === digest(g.item) &&
        Array.isArray(p.owners) &&
        g.owners.every((owner) => p.owners.includes(owner)),
    )
  return state.tasks
    .filter(
      (t) =>
        !t.parent && !ended(t) && (!t.team.every(keepsEmployee) || !t.grants.every(keepsGrant)),
    )
    .map((t) => t.id)
}
