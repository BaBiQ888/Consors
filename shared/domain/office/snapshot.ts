import { validEmployeeSessions, validPendingSpeeches } from './sessions'
import type { Company, Staff } from './model'
import { canManage, decor, hues } from './identity'
import { duration } from './tasks'
import { activeRef, taskRef } from '../../contracts/runtime/references'
import { validTeamTask, validProfile, occupiedBy } from './people'
import { interruptProjects, validProjects } from '../collaboration/project'
import { uid, log } from './journal'
import { interruptProjectsInProgress, validPortfolio } from '../projects/deliveryProject'
import { validM25 } from './industries'
import { validM26 } from '../projects/retrospective'
import { validM27 } from '../projects/procedures'
import { validM34 } from '../knowledge/memory'
import { validM46 } from '../knowledge/learning'
import { validM35 } from '../employees/scheduling'
import { validM20 } from './social'
import { validM21 } from './expansion'
import { validM23, snapshotM23 } from '../collaboration/partnerships'
import { validM24 } from '../organization/marketplace'
import { validM13 } from '../collaboration/teamwork'
import { validM14 } from '../tools/skills'
import { validM15 } from '../knowledge/library'
import { validM16 } from '../collaboration/meetings'
import { validM17 } from './talent'
import { validM18 } from '../projects/documents'
import { validM19 } from '../organization/finance'
import { allowed, layoutError } from './layout'
import { validHiring } from './hiring'
import { validAgent } from '../employees/agent'
import { validPreferences } from '../projects/review'
import { validFileVersions } from '../projects/fileVersions'
import { isReceipt } from '../platform/work'
export const storeKey = 'consors:workspaces:v1'
// A restored company must never resolve another employee's local texture or voice.
function portableStaff(person: Staff) {
  if (!person.appearance?.portrait && !person.appearance?.voiceprint) return person
  const { portrait: _local, voiceprint: _tone, ...appearance } = person.appearance
  return { ...person, appearance }
}
export function backup(c: Company) {
  return JSON.stringify(
    {
      format: 'consors-company',
      version: 1,
      company: {
        ...c,
        staff: c.staff.map(portableStaff),
        m17: c.m17 && { ...c.m17, departed: c.m17.departed.map(portableStaff) },
        duty: undefined,
        autonomy: undefined,
        hiring: undefined,
        employeeSessions: undefined,
        pendingSpeeches: undefined,
        m23: snapshotM23(c),
        m34: undefined,
        m35: undefined,
        m46: undefined,
      },
    },
    null,
    2,
  )
}

// Imported data never replaces an existing save. Validate IDs before they can
// reach CSS selectors, reporting relationships, or the scene's picking map.
export function restore(raw: string, existing: Company[]): Company {
  const fail = (): never => {
    throw Error('存档格式不正确或内容不完整，请选择 Consors 导出的 JSON 文件')
  }
  let value
  try {
    value = JSON.parse(raw)
  } catch {
    return fail()
  }
  if (value?.format !== 'consors-company' || value.version !== 1) return fail()
  const c: Company = value.company
  const str = (s: unknown, max: number) =>
    typeof s === 'string' && s.trim().length > 0 && s.length <= max
  const id = (s: unknown) => typeof s === 'string' && /^[a-zA-Z0-9]{1,64}$/.test(s)
  const time = (n: number) => Number.isFinite(n) && n >= 0 && n <= 8640000000000000
  if (
    !c ||
    !str(c.name, 24) ||
    ![c.staff, c.depts, c.items, c.tasks, c.events].every(Array.isArray)
  )
    return fail()
  if (
    c.staff.length > 64 ||
    c.items.length > 200 ||
    c.tasks.length > 10000 ||
    c.events.length > 40 ||
    c.depts.length > 1000
  )
    return fail()
  for (const list of [c.staff, c.items, c.tasks]) {
    if (!list.every((y) => id(y?.id)) || new Set(list.map((y) => y.id)).size !== list.length)
      return fail()
  }
  if (!c.depts.every((d) => str(d, 24)) || new Set(c.depts).size !== c.depts.length) return fail()
  if (c.layout !== undefined && layoutError(c, c.depts)) return fail()
  for (const a of c.items) {
    if (
      !Object.hasOwn(decor, a.kind) ||
      !Number.isFinite(a.x) ||
      !Number.isFinite(a.z) ||
      !allowed(c.items, a, c.layout)
    )
      return fail()
    if (a.kind === 'desk' && !/^D[1-9]\d{0,3}$/.test(a.id)) return fail()
  }
  if (new Set(c.staff.map((y) => y.seat)).size !== c.staff.length) return fail()
  if (new Set(c.staff.map((s) => s.pluginIdentity ?? s.id)).size !== c.staff.length) return fail()
  for (const e of c.staff) {
    if (
      (e.pluginIdentity !== undefined && !id(e.pluginIdentity)) ||
      (e.agent !== undefined && !validAgent(e.agent)) ||
      !str(e.name, 10) ||
      !str(e.role, 20) ||
      !c.depts.includes(e.dept) ||
      !Number.isInteger(e.look) ||
      !hues[e.look]
    )
      return fail()
    if (
      typeof e.boss !== 'string' ||
      !canManage(c, e.id, e.boss) ||
      !c.items.some((i) => i.id === e.seat && i.kind === 'desk')
    )
      return fail()
  }
  // Inactive employees can be referenced by finished work and read-only legacy records.
  if (
    c.m17 !== undefined &&
    (!Array.isArray(c.m17?.departed) ||
      c.m17.departed.length > 512 ||
      !c.m17.departed.every((s) => id(s?.id)))
  )
    return fail()
  const archive = c.m17 ? { ...c, staff: [...c.staff, ...c.m17.departed] } : c
  const running = new Set<string>()
  for (const t of c.tasks) {
    const owners = !t.work || ['done', 'stopped', 'failed'].includes(t.state) ? archive : c
    if (
      !str(t.title, 160) ||
      !validFileVersions(t) ||
      !owners.staff.some((e) => e?.id === t.owner) ||
      !(
        t.work
          ? ['doing', 'review', 'done', 'failed', 'blocked', 'stopped']
          : ['doing', 'review', 'paused', 'done']
      ).includes(t.state) ||
      (t.work !== undefined && (!isReceipt(t.work, t.state) || !validTeamTask(owners, t)))
    )
      return fail()
    if (
      !time(t.created) ||
      !time(t.started) ||
      !time(t.elapsed) ||
      t.elapsed > duration ||
      !Number.isSafeInteger(t.round) ||
      t.round < 1
    )
      return fail()
    if (['doing', 'paused'].includes(t.state)) {
      for (const { id } of c.staff.filter((s) => occupiedBy(t, s.id))) {
        if (running.has(id)) return fail()
        running.add(id)
      }
    }
  }
  if (!c.events.every((ev) => str(ev?.text, 300) && time(ev.time))) return fail()
  if (
    !c.staff.every((s) => validProfile(c, s)) ||
    !validProjects(c, running) ||
    !validPreferences(c)
  )
    return fail()
  // Validate optional modules before assigning the backup a new identity.
  try {
    if (
      !validHiring(c) ||
      !validEmployeeSessions(c) ||
      !validPendingSpeeches(c) ||
      (c.portfolio !== undefined && !validPortfolio(c.portfolio)) ||
      (c.m25 !== undefined && !validM25(c.m25, c)) ||
      (c.m26 !== undefined && !validM26(c.m26, c)) ||
      (c.m27 !== undefined && !validM27(c.m27, c)) ||
      (c.m34 !== undefined && !validM34(c.m34, c)) ||
      (c.m46 !== undefined && !validM46(c.m46, c)) ||
      (c.m35 !== undefined && !validM35(c.m35, c)) ||
      (c.m20 !== undefined && !validM20(c.m20, c)) ||
      (c.m21 !== undefined && !validM21(c.m21, c)) ||
      (c.m23 !== undefined && !validM23(c.m23, c)) ||
      (c.m24 !== undefined && !validM24(c.m24, c)) ||
      (c.m17 !== undefined && !validM17(c.m17, c)) ||
      (c.m19 !== undefined && !validM19(c.m19, c)) ||
      (c.m13 !== undefined && !validM13(c.m13, c)) ||
      (c.m14 !== undefined && !validM14(c.m14, c)) ||
      (c.m15 !== undefined && !validM15(c.m15, c)) ||
      (c.m16 !== undefined && !validM16(c.m16, c)) ||
      (c.m18 !== undefined && !validM18(c.m18, c))
    )
      return fail()
  } catch {
    return fail()
  }
  const name = c.name
  for (let i = 1; existing.some((o) => o.name === c.name); i++) {
    const suffix = ' · 副本' + i
    c.name =
      Array.from(name)
        .slice(0, Math.floor((24 - suffix.length) / 2))
        .join('') + suffix
  }
  // A restored company has a new identity and cannot act on another firm’s contracts.
  delete c.hiring
  for (const person of c.staff) delete person.pluginIdentity
  for (const person of archive.staff)
    if (person.appearance) {
      delete person.appearance.portrait
      delete person.appearance.voiceprint
    }
  for (const grant of c.m14?.installed ?? []) delete grant.automatic
  delete c.m23
  delete c.m34
  delete c.m35
  delete c.m46
  delete c.duty
  delete c.autonomy
  delete c.employeeSessions
  delete c.pendingSpeeches
  interrupt(c)
  c.id = uid()
  log(c, '从本地存档恢复了公司')
  return c
}

// An in-memory permission ends with the page. Reopening a tab must not
// restart a paid request or infer success from the demonstration clock.
export function interrupt(c: Company) {
  const pending = c.duty?.pending?.filter((ref) => activeRef(c, ref)) ?? []
  const projects = new Set(pending.filter((ref) => !taskRef(ref)).map((ref) => ref.target))
  const tasks = new Set(pending.filter(taskRef).map((ref) => ref.target))
  interruptProjects(c, (p) => projects.has(p.id))
  interruptProjectsInProgress(c)
  for (const t of c.tasks)
    if (t.work && t.state === 'doing' && !tasks.has(t.id)) {
      t.state = 'stopped'
      t.work.step = '已停止'
      t.work.message = '上次执行中断，资料授权已失效。重新选择资料后可继续。'
    }
}
