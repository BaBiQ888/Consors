import { barriers } from './rooms'
import { validAgent, type Profile } from './agent'
import {
  occupiedBy,
  participants,
  validTeamTask,
  validProfile,
  type Memory,
  type Persona,
  type grades,
} from './people'
import type { Duty } from './duty'
import { validPreferences, type Preference } from './review'
import { uid, log } from './journal'
export { uid, log } from './journal'
import { type Project, reserved, tickMeetings, interruptProjects, validProjects } from './project'
import { isReceipt, type Work } from './work'
export type Point = { x: number; z: number }
export type Staff = {
  agent?: Profile
  persona?: Persona
  memory?: Memory
  grade?: (typeof grades)[number]
  id: string
  name: string
  role: string
  dept: string
  boss: string
  look: number
  seat: string
}
export type Item = Point & { id: string; kind: 'desk' | 'plant' | 'lamp' | 'stool' }
export type Task = {
  id: string
  owner: string
  title: string
  created: number
  started: number
  elapsed: number
  state: 'doing' | 'paused' | 'review' | 'done' | 'blocked' | 'failed' | 'stopped'
  work?: Work
  round: number
}
export type Company = {
  id: string
  name: string
  depts: string[]
  staff: Staff[]
  items: Item[]
  tasks: Task[]
  duty?: Duty
  projects?: Project[]
  preferences?: Preference[]
  events: { time: number; text: string }[]
}
export type Save = { active: string; companies: Company[] }
export const decor = { desk: '工位', plant: '绿植', lamp: '落地灯', stool: '软墩' }
export const duration = 45000
export const hues = ['#ee9960', '#658e73', '#6794bc', '#dd7772', '#9687c4', '#d4a044']
export const lookNames = ['橘子', '青松', '晴空', '珊瑚', '紫藤', '琥珀']
export const makeCompany = (name: string, template: boolean): Company => {
  const id = uid()
  const depts = template ? ['总经办', '内容部', '设计部'] : []
  const items: Item[] = [
    [-2, -0.65],
    [1.5, -0.65],
    [-2, 2.55],
    [1.5, 2.55],
  ]
    .slice(0, template ? 4 : 2)
    .map(([x, z], i) => ({ id: 'D' + (i + 1), kind: 'desk', x, z }))
  const staff = template
    ? ['小满', '林夏', '阿言', '阿禾'].map((name, i) => ({
        id: uid(),
        name,
        role: ['CEO 秘书', '内容主管', '内容编辑', '视觉设计师'][i],
        dept: depts[[0, 1, 1, 2][i]],
        boss: '',
        look: i,
        seat: items[i].id,
      }))
    : []
  if (template) staff[2].boss = staff[1].id
  return {
    id,
    name,
    staff,
    depts,
    items,
    tasks: [],
    events: [
      {
        time: Date.now(),
        text: template ? '团队已就位，四位成员加入工作室' : '新公司开业，准备组建团队',
      },
    ],
  }
}
export const firstSave = (): Save => {
  const c = makeCompany('小满工作室', true)
  return { active: c.id, companies: [c] }
}
export const storeKey = 'consors:workspaces:v1'
export function canManage(c: Company, employee: string, manager: string) {
  const seen = new Set([employee])
  while (manager) {
    if (seen.has(manager)) return false
    seen.add(manager)
    const p = c.staff.find((e) => e.id === manager)
    if (!p) return false
    manager = p.boss
  }
  return true
}
export function addTask(c: Company, owner: string, title: string, now: number) {
  if (!c.staff.some((e) => e.id === owner) || !title.trim()) throw Error('请选择员工并填写任务')
  if (reserved(c, owner) || c.tasks.some((t) => occupiedBy(t, owner)))
    throw Error('请先完成或取消该员工正在处理的任务')
  const id = uid()
  c.tasks.unshift({
    id,
    owner,
    title: title.trim(),
    state: 'doing',
    created: now,
    started: now,
    elapsed: 0,
    round: 1,
  })
  return id
}
export function progress(t: Task, now: number) {
  if (t.state === 'review' || t.state === 'done') return 1
  if (t.work) return 0
  return Math.min(1, (t.elapsed + (t.state === 'doing' ? Math.max(0, now - t.started) : 0)) / duration)
}
export function advance(c: Company, now: number, includeMeetings = true) {
  if (includeMeetings) tickMeetings(c, now)
  for (const t of c.tasks) {
    if (!t.work && t.state === 'doing' && progress(t, now) >= 1) {
      t.state = 'review'
      log(
        c,
        (c.staff.find((s) => s.id === t.owner)?.name || '员工') + ' 提交了演示任务「' + t.title + '」',
      )
    }
  }
}
export function transition(
  c: Company,
  t: Task,
  action: 'pause' | 'resume' | 'revise' | 'accept' | 'cancel',
  now: number,
) {
  if (t.work) {
    if (action !== 'accept' || t.state !== 'review' || !t.work.body)
      throw Error('此操作仅适用于演示任务')
    t.state = 'done'
    t.work.step = '已归档'
    return
  }
  if (action === 'pause' && t.state === 'doing') {
    t.elapsed = progress(t, now) * duration
    t.state = 'paused'
  } else if (action === 'resume' && t.state === 'paused') {
    t.started = now
    t.state = 'doing'
  } else if (action === 'accept' && t.state === 'review') t.state = 'done'
  else if (action === 'revise' && t.state === 'review') {
    if (reserved(c, t.owner) || c.tasks.some((o) => occupiedBy(o, t.owner)))
      throw Error('员工还有未完成的任务')
    t.started = now
    t.elapsed = 0
    t.state = 'doing'
    t.round++
  } else if (action === 'cancel' && t.state !== 'done') c.tasks = c.tasks.filter((o) => o.id !== t.id)
  else throw Error('任务状态已变更')
}
export const width = 14,
  depth = 11
type Rect = Point & { w: number; d: number }
// Permanent furniture and the circulation space around it.
export const petPads = [
  { x: -4.23, z: 4.02, w: 1.02, d: 1.09 },
  { x: 4.42, z: 3.15, w: 1.24, d: 1.45 },
]
export const fixed: Rect[] = [
  ...petPads,
  { x: -4.1, z: -3.75, w: 5.4, d: 3.15 },
  { x: 2.35, z: -4.82, w: 8.9, d: 1.28 },
  { x: -6.12, z: 1.6, w: 1.68, d: 6.8 },
  { x: 6.22, z: -2.05, w: 1.38, d: 3.55 },
  { x: -4.48, z: 2.2, w: 1.46, d: 2.5 },
  { x: 6.39, z: 3.56, w: 1.24, d: 1.32 },
]
export function footprint(item: Item): Rect {
  const size = item.kind === 'plant' ? 1.04 : 0.92
  return { ...item, w: item.kind === 'desk' ? 2.8 : size, d: item.kind === 'desk' ? 2.2 : size }
}
export function allowed(items: Item[], item: Item) {
  const a = footprint(item)
  if (Math.abs(a.x) + a.w / 2 > width / 2 - 0.22 || Math.abs(a.z) + a.d / 2 > depth / 2 - 0.22)
    return false
  const rects = [...fixed, ...items.filter((i) => i.id !== item.id).map(footprint)]
  return !rects.some(
    (b) => Math.abs(a.x - b.x) < (a.w + b.w) / 2 + 0.13 && Math.abs(a.z - b.z) < (a.d + b.d) / 2 + 0.13,
  )
}
export function newItem(items: Item[], kind: Item['kind']): Item {
  let n = 1
  while (items.some((i) => i.id === 'D' + n)) n++
  const id = kind === 'desk' ? 'D' + n : uid()
  const coords = [
    [-2, 2.55],
    [1.5, 2.55],
    [4.65, 1.05],
    [4.04, 4.14],
    [-2, -0.65],
    [1.5, -0.65],
  ]
  for (let z = -4; z <= 4.75; z += 0.25) for (let x = -6; x <= 6; x += 0.25) coords.push([x, z])
  for (const [x, z] of coords) {
    const a = { id, kind, x, z }
    if (allowed(items, a)) return a
  }
  throw Error('空间不足，请先调整布局')
}
// Breadth-first search on a small walkable grid. Start/end cells snap to the closest aisle.
export function route(items: Item[], a: Point, b: Point, pet = false): Point[] {
  const obs = [
    ...(pet ? fixed.filter((r) => !petPads.includes(r)) : fixed),
    ...Object.values(barriers),
    ...items.map(footprint),
  ]
  const cells = new Map<number, Point>()
  for (let i = 0; i <= (pet ? 32 : 47); i++)
    for (let j = 0; j <= 24; j++) {
      const x = i * 0.4 - 6.4,
        z = j * 0.4 - 4.8
      if (!obs.some((r) => Math.abs(x - r.x) < r.w / 2 + 0.16 && Math.abs(z - r.z) < r.d / 2 + 0.16))
        cells.set(j * 100 + i, { x, z })
    }
  function closest(p: Point) {
    let best = Infinity,
      id = -1
    for (const [k, q] of cells) {
      const d = (p.x - q.x) ** 2 + (p.z - q.z) ** 2
      if (d < best) {
        best = d
        id = k
      }
    }
    return id
  }
  const start = closest(a),
    end = closest(b),
    q = [start],
    prev = new Map([[start, -1]])
  for (let h = 0; h < q.length; h++) {
    const k = q[h]
    if (k === end) break
    for (const j of [k + 1, k - 1, k + 100, k - 100])
      if (cells.has(j) && !prev.has(j)) {
        q.push(j)
        prev.set(j, k)
      }
  }
  if (!prev.has(end) || end < 0) return []
  const path = []
  for (let k = end; k !== -1; k = prev.get(k)!) path.unshift(cells.get(k)!)
  return path
}

export function backup(c: Company) {
  return JSON.stringify(
    { format: 'consors-company', version: 1, company: { ...c, duty: undefined } },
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
  if (!c || !str(c.name, 24) || ![c.staff, c.depts, c.items, c.tasks, c.events].every(Array.isArray))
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
  for (const a of c.items) {
    if (
      !Object.hasOwn(decor, a.kind) ||
      !Number.isFinite(a.x) ||
      !Number.isFinite(a.z) ||
      !allowed(c.items, a)
    )
      return fail()
    if (a.kind === 'desk' && !/^D[1-9]\d{0,3}$/.test(a.id)) return fail()
  }
  if (new Set(c.staff.map((y) => y.seat)).size !== c.staff.length) return fail()
  for (const e of c.staff) {
    if (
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
  const running = new Set<string>()
  for (const t of c.tasks) {
    if (
      !str(t.title, 160) ||
      !c.staff.some((e) => e.id === t.owner) ||
      !(
        t.work
          ? ['doing', 'review', 'done', 'failed', 'blocked', 'stopped']
          : ['doing', 'review', 'paused', 'done']
      ).includes(t.state) ||
      (t.work !== undefined && (!isReceipt(t.work, t.state) || !validTeamTask(c, t)))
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
      for (const id of t.work?.plan ? participants(t.work.plan).map((m) => m.id) : [t.owner]) {
        if (running.has(id)) return fail()
        running.add(id)
      }
    }
  }
  if (!c.events.every((ev) => str(ev?.text, 300) && time(ev.time))) return fail()
  if (!c.staff.every((s) => validProfile(c, s)) || !validProjects(c, running) || !validPreferences(c))
    return fail()
  const name = c.name
  for (let i = 1; existing.some((o) => o.name === c.name); i++) {
    const suffix = ' · 副本' + i
    c.name =
      Array.from(name)
        .slice(0, Math.floor((24 - suffix.length) / 2))
        .join('') + suffix
  }
  delete c.duty
  interrupt(c)
  c.id = uid()
  log(c, '从本地存档恢复了公司')
  return c
}

// An in-memory permission ends with the page. Reopening a tab must not
// restart a paid request or infer success from the demonstration clock.
export function interrupt(c: Company) {
  const pending = new Set(c.duty?.pending?.map((x) => x.id))
  interruptProjects(c, pending)
  for (const t of c.tasks)
    if (t.work && t.state === 'doing' && !pending.has(t.work.attempt)) {
      t.state = 'stopped'
      t.work.step = '已停止'
      t.work.message = '上次执行中断，资料授权已失效。重新选择资料后可继续。'
    }
}
