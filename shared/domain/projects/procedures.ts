import type { Company, Task } from '../office/model'
import { log, uid } from '../office/journal'
import { infer } from '../employees/plan'
import { skills } from '../office/people'
import { supervisors, candidates } from '../employees/supervision'
import { validateSource } from '../platform/work'

export type VersionRef = { id: string; version: number }
export type Revision = { name: string; steps: string[]; at: number }
export type Routine = { id: string; dept: string; versions: Revision[]; disabled: boolean }
export type Checklist = VersionRef & { task: string; checked: number[] }
export type M27Data = { routines: Routine[]; links: Checklist[] }
type Draft = { dept: string; name: string; text: string }
type Order = { name: string; text: string; goal: string; lead: string }

export const exampleRoutine = {
  name: '协作交付检查',
  text: '逐项核实要点与原文行号\n检查每个行动的负责人和截止时间\n列出待确认风险，不代替客户作出承诺',
}
export const exampleMaterial = {
  name: '开放日筹备记录.md',
  text: '团队决定周五举办开放日，主题是办公自动化。\n阿言负责在周三前交付邀请函，阿禾负责周四完成展板。\n活动照片的使用授权尚未确认，存在对外发布风险。',
}

const maxRoutines = 64
const maxVersions = 32
const idOK = (v: unknown) => typeof v === 'string' && /^[A-Za-z0-9]{1,64}$/.test(v)
const lineOK = (v: unknown, max: number) =>
  typeof v === 'string' &&
  v.length > 0 &&
  v.length <= max &&
  v === v.trim() &&
  !/[\u0000-\u001f\u007f\u2028\u2029\ufffd]/u.test(v)
const exact = (value: unknown, fields: string[]) =>
  !!value &&
  typeof value === 'object' &&
  !Array.isArray(value) &&
  Object.keys(value).length === fields.length &&
  fields.every((k) => Object.hasOwn(value, k))
const timeOK = (n: number) => Number.isSafeInteger(n) && n >= 0 && n <= 8640000000000000
const stepsOK = (steps: string[]) =>
  Array.isArray(steps) &&
  steps.length > 0 &&
  steps.length <= 12 &&
  steps.every((v) => lineOK(v, 120)) &&
  new Set(steps).size === steps.length

function revision(r: Routine, version: number) {
  return Number.isInteger(version) && version >= 1 ? r.versions[version - 1] : undefined
}
function reference(c: Company, ref: VersionRef) {
  const r = c.m27?.routines.find((v) => v.id === ref.id)
  if (!r || !revision(r, ref.version)) throw Error('找不到对应版本，请重新选择流程。')
  return r
}
function workOK(t: Task | undefined, r: Routine) {
  // M13 keeps only its most recent ten runs. Local and model deliveries both
  // retain their durable task id, regardless of later personnel changes.
  return (
    !!t?.work?.body &&
    (t.state === 'review' || t.state === 'done') &&
    t.id === t.work.attempt &&
    (t.work.engine === 'model'
      ? !!t.work.collaboration
      : t.work.plan?.lead.id === t.owner && t.work.plan.lead.dept === r.dept)
  )
}

export function validM27(data: unknown, c: Company): boolean {
  const d = data as M27Data
  if (
    !exact(d, ['routines', 'links']) ||
    !Array.isArray(d.routines) ||
    d.routines.length > maxRoutines ||
    !Array.isArray(d.links) ||
    d.links.length > c.tasks.length
  )
    return false
  const byId = new Map<string, Routine>()
  const names = new Set<string>()
  for (const r of d.routines) {
    if (
      !exact(r, ['id', 'dept', 'versions', 'disabled']) ||
      !idOK(r.id) ||
      byId.has(r.id) ||
      !c.depts.includes(r.dept) ||
      typeof r.disabled !== 'boolean' ||
      !Array.isArray(r.versions) ||
      !r.versions.length ||
      r.versions.length > maxVersions
    )
      return false
    let prev = 0
    for (const v of r.versions) {
      if (
        !exact(v, ['name', 'steps', 'at']) ||
        !lineOK(v.name, 60) ||
        !stepsOK(v.steps) ||
        !timeOK(v.at) ||
        v.at < prev
      )
        return false
      prev = v.at
    }
    const name = JSON.stringify([r.dept, r.versions.at(-1)!.name])
    if (names.has(name)) return false
    names.add(name)
    byId.set(r.id, r)
  }
  const tasks = new Map(c.tasks.map((t) => [t.id, t]))
  for (const link of d.links) {
    if (!exact(link, ['task', 'id', 'version', 'checked']) || !idOK(link.task)) return false
    const r = byId.get(link.id)
    const v = r && revision(r, link.version)
    if (
      !r ||
      !v ||
      !workOK(tasks.get(link.task), r) ||
      !Array.isArray(link.checked) ||
      link.checked.length > v.steps.length ||
      !link.checked.every((n) => Number.isInteger(n) && n >= 0 && n < v.steps.length) ||
      link.checked.length !== new Set(link.checked).size
    )
      return false
    tasks.delete(link.task)
  }
  return true
}

export function current(r: Routine): VersionRef {
  return { id: r.id, version: r.versions.length }
}
export function routineTitle(c: Company, ref: VersionRef): string {
  const r = c.m27?.routines.find((v) => v.id === ref.id)
  return (r && revision(r, ref.version)?.name) || '原流程不可用'
}
function latest(c: Company, ref: VersionRef) {
  const r = reference(c, ref)
  if (ref.version !== r.versions.length || r.disabled) throw Error('流程已更新或停用，请重新选择。')
  return r
}

export function saveRoutine(c: Company, draft: Draft, base?: VersionRef) {
  const original = base ? latest(c, base) : undefined
  if (!c.depts.includes(draft.dept) || (original && original.dept !== draft.dept))
    throw Error('请核对流程所属部门。')
  const name = draft.name.trim()
  const steps = draft.text
    .split(/\r\n?|\n/)
    .map((x) => x.trim())
    .filter(Boolean)
  if (!lineOK(name, 60)) throw Error('请填写 1 至 60 字的单行流程名称。')
  if (!stepsOK(steps)) throw Error('请填写 1 至 12 个不同的步骤，每行不超过 120 字。')
  const rows = c.m27?.routines || []
  if (
    rows.some(
      (row) => row !== original && row.dept === draft.dept && row.versions.at(-1)!.name === name,
    )
  )
    throw Error('该部门已有同名流程，请改名或在原流程上更新。')
  if (!original && rows.length >= maxRoutines)
    throw Error('公司已有 64 套部门流程，请更新已有流程。')
  const previous = original?.versions.at(-1)
  if (previous && name === previous.name && steps.join('\n') === previous.steps.join('\n'))
    throw Error('内容没有变化，已保留原版本。')
  const r: Routine = original || { id: uid(), dept: draft.dept, disabled: false, versions: [] }
  if (r.versions.length >= maxVersions) throw Error('已保留 32 个版本，请另建一套流程。')
  r.versions.push({ name, steps, at: Math.max(previous?.at || 0, Date.now()) })
  if (!original) {
    c.m27 ??= { routines: [], links: [] }
    c.m27.routines.unshift(r)
  }
  log(
    c,
    (original ? '更新' : '保存') + '了' + r.dept + '流程「' + name + '」 · v' + r.versions.length,
  )
  return current(r)
}

export function disableRoutine(c: Company, ref: VersionRef) {
  const r = latest(c, ref)
  r.disabled = true
  log(c, '已停用' + r.dept + '流程「' + routineTitle(c, ref) + '」')
}

export function verifyRoutine(c: Company, ref: VersionRef, lead: string): void {
  const r = latest(c, ref)
  const who = supervisors(c).find((p) => p.id === lead && p.dept === r.dept)
  if (!who) throw Error('请选择所属部门有分工权限的空闲主管。')
  if (!candidates(c, who).length) throw Error('请先安排一名可参与协作的员工。')
}

// Only recognized delivery categories seed the editable goal. No checklist,
// previous material, or historical employee authorizations are sent on.
export function suggestedGoal(v: Revision) {
  const kinds = infer(v.steps.join('\n'))
  const outputs = kinds.length ? kinds.map((k) => skills[k]).join('、') : '要点简报'
  return '根据本次资料整理' + outputs + '，注明原文行号。'
}

export function prepareOrder(c: Company, ref: VersionRef, details: Order) {
  verifyRoutine(c, ref, details.lead)
  const name = details.name.trim(),
    goal = details.goal.trim()
  if (!lineOK(name, 150)) throw Error('请填写 1 至 150 字的资料名。')
  validateSource({ id: 'draft', name, text: details.text })
  if (!goal || goal.length > 300 || goal.includes('\0') || !infer(goal).length)
    throw Error('目标最多 300 字，请明确要点、行动、风险或标题。')
  return {
    name,
    text: details.text,
    goal,
    lead: details.lead,
    routine: { id: ref.id, version: ref.version },
  }
}

export function attachRoutine(c: Company, ref: VersionRef, task: string, admitted = false): void {
  // A background run already passed verifyRoutine when the order was authorized.
  const r = admitted ? reference(c, ref) : latest(c, ref)
  const t = c.tasks.find((v) => v.id === task)
  const run = c.m13?.runs.find((v) => v.id === task)
  if (
    !t ||
    !workOK(t, r) ||
    run?.status !== 'review' ||
    run.lead !== t.owner ||
    !c.staff.some((s) => s.id === t.owner && s.dept === r.dept)
  )
    throw Error('请核对本次协作交付与主管部门。')
  if (c.m27!.links.some((v) => v.task === task)) throw Error('这份工作单已有自查清单。')
  c.m27!.links.unshift({ id: r.id, version: ref.version, task, checked: [] })
}

export function resetRoutineChecks(c: Company, task: string) {
  const link = c.m27?.links.find((l) => l.task === task)
  if (link) link.checked = []
}

export function checkStep(c: Company, task: string, index: number, done: boolean) {
  const link = c.m27?.links.find((l) => l.task === task)
  if (!link || typeof done !== 'boolean') throw Error('请重新选择已关联的工作单。')
  const r = reference(c, link)
  const v = revision(r, link.version)!
  if (!Number.isInteger(index) || index < 0 || index >= v.steps.length)
    throw Error('自查步骤不存在。')
  if (done) {
    if (!link.checked.includes(index)) link.checked.push(index)
  } else link.checked = link.checked.filter((i) => i !== index)
}
