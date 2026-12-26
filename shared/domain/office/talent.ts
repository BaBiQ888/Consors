import { leaveRoom } from './projectRooms'
import { endFloorVisit, releaseFloor } from './expansion'
import type { Company, Staff } from './model'
import { canManage } from './identity'
import { newItem } from './layout'
import { log, uid } from './journal'
import { employee, validAgent, type Profile } from '../employees/agent'
import { arranged, collect, priorityOf } from '../platform/brief'
import {
  grade,
  grades,
  involved,
  personalities,
  skills,
  validProfile,
  type Persona,
} from './people'
import { participant } from '../collaboration/project'

export type M17Data = {
  departed: Staff[]
  suspended: string[]
  records: { id: string; at: number; text: string }[]
}
export const roster = [
  { name: '初晴', role: '内容策划', look: 5, persona: 'inventive' },
  { name: '景川', role: '项目运营', look: 4, persona: 'driver' },
  { name: '宁言', role: '审校编辑', look: 1, persona: 'careful' },
  { name: '南星', role: '研究分析师', look: 3, persona: 'analyst' },
] as const
export const interviews = [
  {
    question: '明早要交首稿，你会先做什么？',
    answers: {
      inventive: '找一个能代表读者困境的场景，先拟两个提问式标题，再核对素材。',
      driver: '先定交付时间，再给初稿、审校、封面分别找负责人，列出交接顺序。',
      careful: '先标出案例和引语中待授权的部分。未核实前用不涉及引语的备选稿。',
      analyst: '把已知事实、未决问题和数据出处分开，给每个结论补原文行号。',
    },
  },
  {
    question: '两份资料的数字不一致，你会如何处理？',
    answers: {
      inventive: '先写不依赖数字的场景，把两处差异带到选题会，请作者确认。',
      driver: '把差异交给资料负责人，约好答复时间并先推进不受影响的任务。',
      careful: '暂停引用，列出冲突位置。没有确认就不采用任何一个数字。',
      analyst: '对照统计周期、样本和计算口径，保留两个版本的出处。',
    },
  },
  {
    question: '怎样应对反复返工？',
    answers: {
      inventive: '先给两个小样，拿到明确方向后再展开。',
      driver: '逐条列出验收条件和负责人，避免大家反复改同一段。',
      careful: '梳理返工原因，给高风险内容加一道检查。',
      analyst: '对比版本差异和批注，找出重复出现的要求，提议存为经验。',
    },
  },
]
export const sample = [
  '读者希望了解团队怎样从采访整理出一篇首稿。',
  '周三午前，小满负责确认本期主题。',
  '阿言周四提交初稿，阿禾周五交付封面。',
  '客户引语尚未获得授权，需先核实。',
  '产品界面截图的版本号待确认。',
  '受访者曾在发布前找到缺失的原始记录。',
].join('\n')
const id = (s: unknown) => typeof s === 'string' && /^[a-zA-Z0-9]{1,64}$/.test(s)
const field = (s: unknown, n: number) =>
  typeof s === 'string' && !!s.trim() && s.length <= n && !s.includes('\0')
const styleOk = (s: string) => typeof s === 'string' && Object.hasOwn(personalities, s)
const deskCode = (s: string) => typeof s === 'string' && /^D[1-9]\d{0,3}$/.test(s)
const profile = (c: Company): M17Data => (c.m17 ??= { departed: [], suspended: [], records: [] })
function record(c: Company, s: Staff, text: string) {
  const m = profile(c)
  m.records.unshift({ id: s.id, at: Date.now(), text: s.name + ' · ' + text })
  m.records.length = Math.min(150, m.records.length)
  log(c, s.name + ' · ' + text)
}

export function validM17(data: unknown, c: Company): boolean {
  const m = data as M17Data
  if (
    !m ||
    Object.keys(m).length !== 3 ||
    !Array.isArray(m.departed) ||
    m.departed.length > 512 ||
    !Array.isArray(m.suspended) ||
    new Set(m.suspended).size !== m.suspended.length ||
    !Array.isArray(m.records) ||
    m.records.length > 150
  )
    return false
  const ids = new Set(c.staff.map((s) => s.id))
  for (const s of m.departed) {
    if (
      !s ||
      !id(s.id) ||
      ids.has(s.id) ||
      !field(s.name, 10) ||
      !field(s.role, 20) ||
      !c.depts.includes(s.dept) ||
      !deskCode(s.seat) ||
      typeof s.boss !== 'string' ||
      (s.boss !== '' && (!id(s.boss) || s.boss === s.id)) ||
      !Number.isInteger(s.look) ||
      s.look < 0 ||
      s.look >= 6 ||
      (s.agent !== undefined && !validAgent(s.agent)) ||
      !validProfile(c, s) ||
      c.tasks.some((t) => !['stopped', 'done', 'failed'].includes(t.state) && affected(t, s.id)) ||
      c.projects?.some(
        (p) => !['cancelled', 'archived'].includes(p.stage) && participant(p, s.id),
      ) ||
      c.m16?.meetings.some(
        (m) => m.members.some((p) => p.id === s.id) && m.issues.some((i) => !i.resolution),
      )
    )
      return false
    ids.add(s.id)
  }
  return (
    m.suspended.every((key) => m.departed.some((s) => s.id === key)) &&
    m.records.every(
      (r) =>
        r &&
        ids.has(r.id) &&
        Number.isSafeInteger(r.at) &&
        r.at >= 0 &&
        r.at <= 8640000000000000 &&
        field(r.text, 250),
    )
  )
}

// The same input and question are evaluated locally; neither the raw sample
// nor interview answers get carried into a new employee's model context.
export function trial(persona: Persona, goal: string, text: string) {
  if (!styleOk(persona) || !field(goal, 120) || !field(text, 8000))
    throw Error('请填写试岗要求和 8,000 字以内的试岗资料')
  const start = performance.now()
  const doc = { id: 'sample', name: '试岗材料', text }
  const g = collect(goal, doc, true)
  const first = priorityOf({ persona })
  const ordered = (['facts', 'actions', 'risks'] as const)
    .map((key) => ({
      key,
      items: arranged(g[key], { persona }),
    }))
    .sort((a, b) => Number(b.key === first) - Number(a.key === first))
  const items = ordered.flatMap((x) => x.items.map((i) => ({ ...i, kind: x.key }))).slice(0, 3)
  if (!items.length) throw Error('没有可试做的句子，请补一段完整资料。')
  const lines = items.map((i) => '第 ' + i.line + ' 行 · ' + i.value)
  if (persona === 'inventive')
    lines.unshift('备选标题 · ' + items[0].value.split(/[，。！？]/)[0].slice(0, 20) + '？')
  return { first: skills[first], lines, ms: performance.now() - start }
}

export function freeSeats(c: Company) {
  return c.items.filter((i) => i.kind === 'desk' && !c.staff.some((s) => s.seat === i.id))
}
function place(c: Company, s: Staff, seat: string) {
  if (c.staff.length >= 64) throw Error('在职人数已达 64 人')
  if (c.staff.some((p) => p.name === s.name)) throw Error('已有同名员工，请先更改姓名')
  if (!canManage(c, s.id, s.boss)) throw Error('请选择可用的直属上级')
  if (seat) {
    if (!freeSeats(c).some((d) => d.id === seat)) throw Error('工位已不可用')
    s.seat = seat
  } else {
    if (c.items.length >= 200) throw Error('请先腾出一个工位')
    const desk = newItem(c.items, 'desk', c.layout, s.dept)
    c.items.push(desk)
    s.seat = desk.id
  }
  c.staff.push(s)
}
export type Position = Pick<Staff, 'dept' | 'role' | 'boss'>
// Candidate recruitment and custom staffing use the same identity and placement checks.
export function onboard(c: Company, person: Staff, note: string) {
  if (!field(person.name, 10) || !field(person.role, 20) ||
      !(c.depts.length ? c.depts.includes(person.dept) : person.dept === '总经办') ||
      !person.agent || !validAgent(person.agent) || !validProfile(c, person) ||
      !Number.isInteger(person.look) || person.look < 0 || person.look >= 6 ||
      c.staff.some(s => s.id === person.id) || c.m17?.departed.some(s => s.id === person.id))
    throw Error('请核对姓名、岗位、部门与员工配置')
  place(c, person, person.seat)
  if (!c.depts.length) c.depts.push(person.dept)
  record(c, person, '入职' + person.dept + ' · ' + person.role + note)
  return person.id
}

export function recruit(c: Company, name: string, job: Position, agent: Profile) {
  return onboard(c, {
    ...job, id: uid(), name, agent, look: c.staff.length % 6,
    seat: freeSeats(c)[0]?.id ?? '',
  }, '')
}

export function hire(
  c: Company,
  index: number,
  p: Position & { name: string; seat: string; rating: number },
) {
  const candidate = roster[index]
  const name = p.name.trim(),
    role = p.role.trim()
  if (
    !Number.isInteger(index) ||
    !candidate ||
    !field(name, 10) ||
    !field(role, 20) ||
    !(c.depts.length ? c.depts.includes(p.dept) : p.dept === '总经办') ||
    !Number.isInteger(p.rating) ||
    p.rating < 1 ||
    p.rating > 5
  )
    throw Error('请核对姓名、岗位、部门与面试评价')
  const s: Staff = {
    id: uid(),
    name,
    role,
    dept: p.dept,
    boss: p.boss,
    seat: p.seat,
    persona: candidate.persona,
    grade: '专员',
    look: candidate.look,
    agent: { model: null, system: '', tools: ['build_brief', 'cite_lines'] },
  }
  return onboard(c, s, ' · 面试评价 ' + p.rating + '/5')
}

function affected(t: Company['tasks'][number], key: string) {
  return !!t.work && (involved(t, key) || !!t.work.delegation?.pool.some((v) => v.member.id === key))
}
export function blockers(c: Company, key: string) {
  const items: string[] = []
  for (const task of c.tasks)
    if (!['done', 'stopped', 'failed'].includes(task.state) && affected(task, key))
      items.push('任务 · ' + task.title)
  for (const p of c.projects || [])
    if (
      (!['archived', 'cancelled'].includes(p.stage) || !!p.review?.pending) &&
      participant(p, key)
    )
      items.push('项目 · ' + p.title)
  for (const m of c.m16?.meetings || [])
    if (m.members.some((p) => p.id === key) && m.issues.some((i) => !i.resolution))
      items.push('会议 · ' + m.title)
  for (const team of c.duty?.ledger?.teams || [])
    if (team.members.includes(key)) items.push('后台团队协作 · ' + team.goal)
  for (const s of c.duty?.ledger?.schedules || [])
    if (s.owner === key) items.push('周期任务 · ' + s.title + '（请先撤销授权）')
  if (
    c.duty?.ledger?.jobs?.some(
      (j) =>
        (j.owner === key || j.team?.includes(key) || j.designer === key) &&
        ['calling', 'running', 'queued', 'budget', 'designing'].includes(j.status),
    )
  )
    items.push('值班任务未结束')
  return items
}
function ensureFree(c: Company, key: string) {
  if (blockers(c, key).length) throw Error('请先完成或取消待办，并撤销该员工的周期授权。')
  return employee(c, key)
}
export function train(c: Company, key: string, persona: Persona) {
  const s = ensureFree(c, key)
  if (!styleOk(persona)) throw Error('课程不存在')
  s.persona = persona
  record(c, s, '完成培训 · ' + personalities[persona].name)
}
export function promote(c: Company, key: string) {
  const s = ensureFree(c, key)
  const next = grades[grades.indexOf(grade(s)) + 1]
  if (!next) throw Error('已是最高职级')
  s.grade = next
  record(c, s, '晋升为' + next)
}
export function transfer(c: Company, key: string, p: Position) {
  const s = ensureFree(c, key)
  if (!c.depts.includes(p.dept) || !field(p.role.trim(), 20) || !canManage(c, key, p.boss))
    throw Error('请核对岗位、部门和上级，汇报关系不得成环')
  const prev = s.dept + ' · ' + s.role
  if (s.dept !== p.dept || s.role !== p.role.trim())
    c.hiring = c.hiring?.filter(rule => rule.supervisor !== key)
  s.dept = p.dept
  s.role = p.role.trim()
  s.boss = p.boss
  record(c, s, '调岗 · ' + prev + ' → ' + s.dept + ' · ' + s.role)
}
export function openNotes(c: Company, name: string) {
  return (c.m18?.files || []).flatMap((f) =>
    f.notes.filter((n) => n.assignee === name && !n.resolved),
  )
}
function revoke(c: Company, key: string) {
  for (const g of c.m14?.installed || []) {
    g.owners = g.owners.filter((v) => v !== key)
    if (g.automatic) g.automatic = g.automatic.filter(v => v !== key)
  }
  for (const d of c.m15?.docs || [])
    if (d.audience.kind === 'employee' && d.audience.id === key) d.disabled = true
  for (const track of c.m46?.tracks || []) {
    if (track.owner === key && track.active) {
      track.active = 0
      track.serial++
    }
  }
  for (const m of c.m34?.entries || [])
    if (m.scope === 'personal' && m.owner === key) m.disabled = true
}
export function depart(c: Company, key: string, mode: 'suspend' | 'resign', successor: string) {
  const s = ensureFree(c, key)
  if ((mode !== 'suspend' && mode !== 'resign') || (c.m17?.departed.length || 0) >= 512)
    throw Error('无法办理离岗，请检查员工状态和档案数量')
  const target = successor ? employee(c, successor) : undefined
  if (target && !canManage(c, key, target.id)) throw Error('接手人不能是本人或其下属')
  const reports = c.staff.filter((p) => p.boss === s.id)
  const notes = openNotes(c, s.name)
  for (const p of reports) p.boss = successor
  for (const n of notes) n.assignee = target?.name || 'CEO'
  revoke(c, s.id)
  c.hiring = c.hiring?.filter(rule => rule.supervisor !== key)
  endFloorVisit(c, s.id)
  releaseFloor(c, s.id)
  for (const r of c.m21?.projectRooms ?? []) if (r.members.includes(s.id)) leaveRoom(c, r.id, s.id)
  const m = profile(c)
  c.staff = c.staff.filter((p) => p.id !== s.id)
  delete s.agent
  m.departed.unshift(s)
  if (mode === 'suspend') m.suspended.push(s.id)
  record(
    c,
    s,
    (mode === 'suspend' ? '停用' : '离职') +
      ' · ' +
      (target?.name || 'CEO') +
      ' 接手 ' +
      reports.length +
      ' 名下属、' +
      notes.length +
      ' 条未决批注',
  )
}
export function reactivate(c: Company, key: string, seat: string) {
  const m = c.m17
  const old = m?.departed.find((s) => s.id === key)
  if (!old || !m?.suspended.includes(key)) throw Error('只有已停用的员工可以复职')
  const boss = c.staff.some((s) => s.id === old.boss) ? old.boss : ''
  const s: Staff = {
    ...old,
    pluginIdentity: uid(),
    boss,
    agent: { model: null, system: '', tools: ['build_brief', 'cite_lines'] },
  }
  place(c, s, seat)
  revoke(c, key)
  m.suspended = m.suspended.filter((id) => id !== key)
  m.departed = m.departed.filter((p) => p.id !== key)
  record(c, s, '复职 · ' + s.seat)
}
