import { uid } from '../office/journal'
import type { Company } from '../office/model'
export const kinds = {
  facts: '事实摘录',
  actions: '行动清单',
  risks: '风险核查',
  summary: '汇总简报',
} as const
export type Kind = keyof typeof kinds
export type Step = {
  id: string
  title: string
  owner: string
  kind: Kind
  prompt: string
  minutes: number
  deps: string[]
}
export type Plan = {
  title: string
  goal: string
  source: string
  due: number
  steps: Step[]
}
export type Version = {
  number: number
  body: string
  at: number
  engine: 'local' | 'model' | 'manual'
  inputs: Record<string, number>
}
export type Phase = 'pending' | 'review' | 'approved' | 'returned' | 'stale' | 'failed' | 'stopped'
export type StepState = {
  phase: Phase
  versions: Version[]
  note: string
}
export type EventType =
  | 'create'
  | 'plan'
  | 'start'
  | 'submit'
  | 'fail'
  | 'stop'
  | 'edit'
  | 'approve'
  | 'return'
  | 'invalidate'
  | 'export'
export type ProjectEvent = {
  type: EventType
  at: number
  step?: string
  version?: number
  note?: string
  engine?: Version['engine']
}
export type DeliveryProject = Plan & {
  id: string
  rev: number
  created: number
  updated: number
  names: Record<string, string>
  states: Record<string, StepState>
  events: ProjectEvent[]
}
export type Portfolio = { projects: DeliveryProject[]; active: string }
export const limits = {
  projects: 8,
  steps: 10,
  title: 60,
  goal: 400,
  source: 12000,
  prompt: 300,
  minutes: 1440,
  versions: 12,
  body: 8000,
  note: 400,
  events: 500,
}

const validId = (id: unknown): id is string =>
  typeof id === 'string' &&
  /^[a-zA-Z0-9_-]{1,64}$/.test(id) &&
  !Object.hasOwn(Object.prototype, id) &&
  id !== 'prototype'
const validTime = (n: number) => Number.isSafeInteger(n) && n >= 0 && n <= 8640000000000000
const positive = (n: number) => Number.isSafeInteger(n) && n >= 1
const text = (s: unknown, max: number, optional = false): s is string =>
  typeof s === 'string' &&
  s.length <= max &&
  (optional || !!s.trim()) &&
  !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u202a-\u202e\u2066-\u2069\ufeff\ufffe\uffff\ufffd\ud800-\udfff]/u.test(
    s,
  )
export const validVersionBody = (body: unknown): body is string => text(body, limits.body)
const line = (s: unknown, max: number) => text(s, max) && !/[\t\r\n]/.test(s)
function fields(o: unknown, required: string[], optional: string[] = []) {
  return (
    !!o &&
    typeof o === 'object' &&
    !Array.isArray(o) &&
    required.every((k) => Object.hasOwn(o, k)) &&
    Object.keys(o).every((k) => required.includes(k) || optional.includes(k))
  )
}
function check(ok: unknown, why = '项目记录不完整，请检查原始存档。'): asserts ok {
  if (!ok) throw Error(why)
}
export function activeProject(c: Company): DeliveryProject | undefined {
  return c.portfolio?.projects.find((p) => p.id === c.portfolio?.active)
}
export function latest(p: DeliveryProject, id: string): Version | undefined {
  return Object.hasOwn(p.states, id) ? p.states[id].versions.at(-1) : undefined
}
export function approved(p: DeliveryProject): boolean {
  return (
    p.steps.length > 0 &&
    p.steps.every((s) => {
      const v = latest(p, s.id)
      return (
        !!v &&
        p.states[s.id].phase === 'approved' &&
        s.deps.every((d) => v.inputs[d] === latest(p, d)?.number)
      )
    })
  )
}
export function descendants(p: Plan, id: string): string[] {
  const affected = new Set([id])
  for (const parent of affected)
    for (const s of p.steps) if (s.deps.includes(parent)) affected.add(s.id)
  affected.delete(id)
  return [...affected]
}
function checkPlan(plan: Plan) {
  check(line(plan.title, limits.title), '请填写 1 至 60 字的项目名称。')
  check(text(plan.goal, limits.goal), '请填写 1 至 400 字的项目目标。')
  check(text(plan.source, limits.source), '请填写项目资料，最多 12,000 字。')
  check(validTime(plan.due), '请检查截止时间。')
  check(
    Array.isArray(plan.steps) && plan.steps.length && plan.steps.length <= limits.steps,
    '请安排 1 至 10 项任务。',
  )
  const ids = new Set<string>()
  for (const step of plan.steps) {
    check(fields(step, ['id', 'title', 'owner', 'kind', 'prompt', 'minutes', 'deps']))
    check(validId(step.id) && !ids.has(step.id), '请检查重复或无效的任务编号。')
    ids.add(step.id)
    check(line(step.title, limits.title) && validId(step.owner), '请填写任务标题并选择执行人。')
    check(typeof step.kind === 'string' && Object.hasOwn(kinds, step.kind), '请检查任务类型。')
    check(text(step.prompt, limits.prompt), '请填写每项任务的要求，最多 300 字。')
    check(positive(step.minutes) && step.minutes <= limits.minutes, '请检查预计耗时。')
    check(
      Array.isArray(step.deps) &&
        step.deps.length < plan.steps.length &&
        new Set(step.deps).size === step.deps.length,
      '请检查前置任务，不能重复或依赖自己。',
    )
  }
  const done = new Set<string>()
  while (done.size < ids.size) {
    const eligible = plan.steps.find((s) => !done.has(s.id) && s.deps.every((d) => done.has(d)))
    check(eligible, '前置任务缺失或存在循环依赖。')
    done.add(eligible.id)
  }
}
export function validatePlan(c: Company, plan: Plan): void {
  checkPlan(plan)
  for (const s of plan.steps)
    check(
      c.staff.some((o) => o.id === s.owner) && !c.m17?.suspended.includes(s.owner),
      '执行人已离岗或停用，请重新安排。',
    )
}
function current(c: Company, expected: DeliveryProject) {
  const p = activeProject(c)
  check(p && p.id === expected.id && p.rev === expected.rev, '项目或版本已变化，请重新核对。')
  return p
}
export function savePlan(
  c: Company,
  plan: Plan,
  expected?: DeliveryProject,
  now = Date.now(),
): DeliveryProject {
  validatePlan(c, plan)
  const previous = expected ? current(c, expected) : undefined
  if (previous)
    check(
      previous.events.every((e) => e.type === 'create' || e.type === 'plan'),
      '已启动的项目请复制后重新排期。',
    )
  const list = c.portfolio?.projects ?? []
  check(previous || list.length < limits.projects, '最多保留 8 个项目。请先备份并清理旧项目。')
  const { title, goal, source, due } = plan
  const steps = structuredClone(plan.steps)
  const p: DeliveryProject = {
    title,
    goal,
    source,
    due,
    steps,
    id: previous?.id ?? uid(),
    rev: (previous?.rev ?? 0) + 1,
    created: previous?.created ?? now,
    updated: previous?.updated ?? now,
    names: Object.fromEntries(
      steps.map((s) => [s.owner, c.staff.find((x) => x.id === s.owner)!.name]),
    ),
    states: Object.fromEntries(
      steps.map((s) => [s.id, { phase: 'pending', versions: [], note: '' }]),
    ),
    events: previous ? [...previous.events] : [],
  }
  record(p, { type: previous ? 'plan' : 'create', at: now })
  checkProject(p)
  c.portfolio = {
    active: p.id,
    projects: previous ? list.map((x) => (x === previous ? p : x)) : [p, ...list],
  }
  return p
}
// A callback edits a private draft. Never publish a partially invalidated graph.
export function editProject(
  c: Company,
  expected: DeliveryProject,
  fn: (draft: DeliveryProject) => void,
): DeliveryProject {
  const previous = current(c, expected)
  const next = structuredClone(previous)
  fn(next)
  check(
    next.id === previous.id &&
      next.rev === previous.rev &&
      next.events.length > previous.events.length,
    '操作未写入项目，请重新核对。',
  )
  next.rev++
  checkProject(next)
  const portfolio = c.portfolio!
  portfolio.projects = portfolio.projects.map((p) => (p === previous ? next : p))
  return next
}
export function runningSteps(p: DeliveryProject) {
  const running = new Map<string, Version['engine'] | undefined>()
  for (const e of p.events)
    if (e.step) {
      if (e.type === 'start') running.set(e.step, e.engine)
      else if (['submit', 'fail', 'stop'].includes(e.type)) running.delete(e.step)
    }
  return running
}
export function record(p: DeliveryProject, event: ProjectEvent): void {
  const at = Math.max(event.at, p.updated)
  check(validTime(at), '请检查项目时间。')
  // Always reserve room to close every open attempt, even at the event limit.
  const open =
    runningSteps(p).size +
    (event.type === 'start' ? 1 : ['submit', 'fail', 'stop'].includes(event.type) ? -1 : 0)
  check(p.events.length + 1 + Math.max(open, 0) <= limits.events, '项目记录已满，请复制为新项目。')
  p.events.push({ ...event, at })
  p.updated = at
}
export function invalidate(p: DeliveryProject, id: string, at = Date.now()): void {
  for (const child of descendants(p, id)) {
    const state = p.states[child]
    if (!['review', 'approved', 'returned'].includes(state.phase)) continue
    record(p, { type: 'invalidate', at, step: child, version: state.versions.length })
    state.phase = 'stale'
    state.note = '前置成果已变化，请重新执行。'
  }
}
export function submitVersion(
  p: DeliveryProject,
  id: string,
  body: string,
  engine: Version['engine'],
  at = Date.now(),
): Version {
  const task = p.steps.find((s) => s.id === id)
  check(task, '找不到此任务。')
  check(validVersionBody(body), '成果为空、超过 8,000 字或含无效字符。')
  const state = p.states[id]
  check(state.versions.length < limits.versions, '已达 12 个版本，请复制项目后继续。')
  const inputs = Object.fromEntries(
    task.deps.map((d) => {
      const v = latest(p, d)
      check(
        v && ['review', 'approved'].includes(p.states[d].phase),
        '前置成果缺失或已退回，请先重新执行。',
      )
      return [d, v.number]
    }),
  )
  const number = state.versions.length + 1
  record(p, {
    type: engine === 'manual' ? 'edit' : 'submit',
    at,
    step: id,
    version: number,
    engine,
  })
  const v = { number, body, engine, at: p.updated, inputs }
  state.versions.push(v)
  state.phase = 'review'
  state.note = ''
  invalidate(p, id, at)
  return v
}
export function interruptProjectsInProgress(c: Company) {
  for (const p of c.portfolio?.projects ?? []) {
    const running = runningSteps(p)
    if (!running.size) continue
    for (const [step, engine] of running) {
      const note = '页面中断，请核对已发生的请求后再授权。'
      record(p, { type: 'stop', at: Date.now(), step, note, ...(engine ? { engine } : {}) })
      Object.assign(p.states[step], { phase: 'stopped', note })
    }
    p.rev++
  }
}

// Reconstruct the version and approval state from history. An imported “approved”
// flag is not sufficient to enable a package based on outdated dependencies.
const engines = ['local', 'model', 'manual']
function checkProject(p: DeliveryProject) {
  check(
    fields(p, [
      'title',
      'goal',
      'source',
      'due',
      'steps',
      'id',
      'rev',
      'created',
      'updated',
      'names',
      'states',
      'events',
    ]),
  )
  checkPlan(p)
  check(validId(p.id) && positive(p.rev) && validTime(p.created) && validTime(p.updated))
  check(
    fields(
      p.names,
      p.steps.map((s) => s.owner),
    ) && Object.values(p.names).every((n) => line(n, 64)),
  )
  check(
    fields(
      p.states,
      p.steps.map((s) => s.id),
    ),
  )
  check(
    Array.isArray(p.events) &&
      p.events.length &&
      p.events.length <= limits.events &&
      p.events[0].type === 'create' &&
      p.events[0].at === p.created,
  )
  for (const s of p.steps) {
    const state = p.states[s.id]
    check(fields(state, ['phase', 'versions', 'note']) && text(state.note, limits.note, true))
    check(Array.isArray(state.versions) && state.versions.length <= limits.versions)
    for (const [i, v] of state.versions.entries()) {
      check(
        fields(v, ['number', 'body', 'at', 'engine', 'inputs']) &&
          v.number === i + 1 &&
          validVersionBody(v.body) &&
          engines.includes(v.engine),
      )
      check(fields(v.inputs, s.deps))
    }
  }
  let at = p.created,
    locked = false
  const active = new Set<string>()
  const phases = new Map<string, Phase>(p.steps.map((s) => [s.id, 'pending']))
  const numbers = new Map<string, number>(p.steps.map((s) => [s.id, 0]))
  for (const [index, e] of p.events.entries()) {
    check(
      fields(e, ['type', 'at'], ['step', 'version', 'note', 'engine']) &&
        validTime(e.at) &&
        e.at >= at,
    )
    at = e.at
    check(e.engine === undefined || engines.includes(e.engine))
    check(e.note === undefined || text(e.note, limits.note, true))
    if (e.type === 'create' || e.type === 'plan' || e.type === 'export') {
      check(
        e.step === undefined &&
          e.version === undefined &&
          (e.type === 'create'
            ? index === 0
            : e.type === 'plan'
              ? !locked
              : p.steps.every((s) => phases.get(s.id) === 'approved')),
      )
      continue
    }
    locked = true
    const id = e.step
    const s = p.steps.find((x) => x.id === id)
    check(id && s)
    const number = numbers.get(id)!
    const phase = phases.get(id)!
    const currentVersion = p.states[id].versions[number - 1]
    if (e.type === 'start') {
      check(!active.has(id) && !['approved', 'review'].includes(phase))
      active.add(id)
    } else if (e.type === 'stop' || e.type === 'fail') {
      check(active.delete(id))
      phases.set(id, e.type === 'stop' ? 'stopped' : 'failed')
    } else if (e.type === 'submit' || e.type === 'edit') {
      const next = p.states[id].versions[number]
      check(next && next.at === at && next.engine === e.engine && next.number === e.version)
      check((e.type === 'edit') === (next.engine === 'manual'))
      check(
        s.deps.every(
          (d) =>
            next.inputs[d] === numbers.get(d) && ['approved', 'review'].includes(phases.get(d)!),
        ),
      )
      active.delete(id)
      numbers.set(id, next.number)
      phases.set(id, 'review')
    } else {
      check(currentVersion && e.version === number && !active.has(id))
      if (e.type === 'approve') {
        check(
          phase === 'review' &&
            s.deps.every(
              (d) => phases.get(d) === 'approved' && currentVersion.inputs[d] === numbers.get(d),
            ),
        )
        phases.set(id, 'approved')
      } else if (e.type === 'return') {
        check((phase === 'review' || phase === 'approved') && e.note?.trim())
        phases.set(id, 'returned')
      } else {
        check(e.type === 'invalidate')
        phases.set(id, 'stale')
      }
    }
  }
  check(p.updated === at && p.events.length + active.size <= limits.events)
  for (const s of p.steps) {
    const state = p.states[s.id]
    check(state.versions.length === numbers.get(s.id) && state.phase === phases.get(s.id))
    if (state.phase === 'review' || state.phase === 'approved') {
      const v = latest(p, s.id)!
      for (const d of s.deps)
        check(
          v.inputs[d] === numbers.get(d) &&
            (p.states[d].phase === 'approved' ||
              (state.phase === 'review' && p.states[d].phase === 'review')),
        )
    }
  }
}
export function validPortfolio(value: unknown): boolean {
  try {
    const data = value as Portfolio
    if (
      !fields(data, ['projects', 'active']) ||
      !Array.isArray(data.projects) ||
      data.projects.length > limits.projects ||
      new Set(data.projects.map((x) => x.id)).size !== data.projects.length
    )
      return false
    for (const p of data.projects) checkProject(p)
    return data.active === '' || data.projects.some((x) => x.id === data.active)
  } catch {
    return false
  }
}
