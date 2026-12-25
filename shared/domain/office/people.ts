import { validAppearance } from './appearance'
import type { Company, Staff, Task } from './model'
import { log } from './journal'

export const personalities = {
  analyst: { name: '分析型', habit: '先讲事实，再列行动和风险。', voice: '我想先对照原文。' },
  driver: { name: '执行型', habit: '先列行动，优先交代分工。', voice: '我先把下一步说清楚。' },
  careful: { name: '谨慎型', habit: '先看风险，再确认行动项。', voice: '我先说需要核实的地方。' },
  inventive: { name: '创意型', habit: '优先找故事素材，标题先提问。', voice: '换个角度看，' },
}
export type Persona = keyof typeof personalities
export const grades = ['专员', '资深', '主管', '总监'] as const
export const methods = {
  concise: '每组最多两条',
  dated: '含日期的条目优先',
  source: '按原文行号排列',
} as const
export type Method = keyof typeof methods
export type Memory = { task: string; method: Method; at: number }
export type Style = { persona: Persona; method?: Method }
export type Member = Style & { id: string; name: string; dept: string }
export const skills = {
  facts: '要点简报',
  actions: '行动清单',
  risks: '风险排查',
  titles: '标题提案',
}
export type Skill = keyof typeof skills
export type AssignmentPlan = { lead: Member; parts: { kind: Skill; member: Member }[] }
export type Candidate = {
  member: Member
  relation: 'direct' | 'peer' | 'partner'
  scores: Record<Skill, number>
}
export type Delegation = { lead: Member; pool: Candidate[] }
export type PartResult = { kind: Skill; count: number; body: string }

export function personality(s: Staff): Persona {
  return (
    s.persona ??
    (/设计|创意|策划/.test(s.role)
      ? 'inventive'
      : /主管|审核|测试|财务|法务|质检/.test(s.role)
        ? 'careful'
        : /秘书|助理|运营|执行/.test(s.role)
          ? 'driver'
          : 'analyst')
  )
}
export function grade(s: Staff) {
  return (
    s.grade ??
    (/总监/.test(s.role)
      ? '总监'
      : /经理|主管|负责人/.test(s.role)
        ? '主管'
        : /资深/.test(s.role)
          ? '资深'
          : '专员')
  )
}
export function styleOf(s: Staff): Style {
  return { persona: personality(s), ...(s.memory ? { method: s.memory.method } : {}) }
}
export function styleInstruction(s: Staff) {
  const p = personalities[personality(s)]
  return (
    '工作风格为' +
    p.name +
    '。' +
    p.habit +
    (s.memory ? '沿用方法「' + methods[s.memory.method] + '」。' : '')
  )
}
export function member(s: Staff): Member {
  return { id: s.id, name: s.name, dept: s.dept, ...styleOf(s) }
}
export function sameMember(a: Member, b: Member) {
  return (
    a.id === b.id &&
    a.name === b.name &&
    a.dept === b.dept &&
    a.persona === b.persona &&
    a.method === b.method
  )
}
export function involved(t: Task, id: string) {
  return (
    t.owner === id ||
    !!t.work?.collaboration?.workers.includes(id) ||
    !!t.work?.plan?.parts.some((x) => x.member.id === id) ||
    (t.state === 'doing' && !!t.work?.delegation?.pool.some((x) => x.member.id === id))
  )
}
export function occupiedBy(t: Task, id: string) {
  return !!t.work && (t.state === 'doing' || t.state === 'paused') && involved(t, id)
}
export function participants(plan: AssignmentPlan) {
  const members = [plan.lead, ...plan.parts.map((x) => x.member)]
  return Array.from(new Map(members.map((m) => [m.id, m])).values())
}

// An accepted job counts once per person, including after a retry, multi-role
// assignment or restoring an earlier article version.
export function career(c: Company, id: string) {
  const scores = { lead: 0, facts: 0, actions: 0, risks: 0, titles: 0 }
  let total = 0
  for (const t of c.tasks) {
    if (t.state !== 'done' || !t.work?.body || !involved(t, id)) continue
    total++
    const plan = t.work.plan
    if (plan) {
      if (plan.lead.id === id) scores.lead++
      for (const p of plan.parts) if (p.member.id === id) scores[p.kind]++
    } else if (
      t.work.auto?.decision?.tool === 'plan_team' ||
      (t.work.collaboration && t.owner === id)
    )
      scores.lead++
    else scores[t.work.audit || t.work.auto?.decision?.tool === 'cite_lines' ? 'risks' : 'facts']++
  }
  for (const p of c.projects ?? []) {
    if (p.stage !== 'archived' && !p.review?.approvals.length) continue
    const m = p.members
    if (!Object.values(m).some((s) => s.id === id)) continue
    total++
    scores[
      m.lead.id === id
        ? 'lead'
        : m.designer.id === id
          ? 'titles'
          : m.secretary.id === id
            ? 'actions'
            : 'facts'
    ]++
  }
  const goals = [1, 3, 7]
  const next = goals.find((n) => n > total)
  const level = next ? goals.indexOf(next) + 1 : 4
  return { total, scores, level, next, label: ['新秀', '熟手', '骨干', '专家'][level - 1] }
}

export function learn(c: Company, id: string, task: string, method: Method) {
  const s = c.staff.find((e) => e.id === id)
  const t = c.tasks.find((t) => t.id === task)
  if (
    !s ||
    !t?.work?.body ||
    t.state !== 'done' ||
    !involved(t, id) ||
    !Object.hasOwn(methods, method)
  )
    throw Error('请选择该员工参与并已验收的交付')
  s.memory = { task, method, at: Date.now() }
  log(c, s.name + ' 记住了「' + methods[method] + '」')
}
export function forget(c: Company, id: string) {
  const s = c.staff.find((e) => e.id === id)
  if (!s?.memory) throw Error('这项经验已移除')
  delete s.memory
  log(c, s.name + ' 已恢复默认工作方式')
}

export function validStyle(v: Style) {
  return (
    !!v &&
    typeof v.persona === 'string' &&
    Object.hasOwn(personalities, v.persona) &&
    (v.method === undefined || (typeof v.method === 'string' && Object.hasOwn(methods, v.method)))
  )
}
export function validProfile(c: Company, s: Staff) {
  if (s.appearance !== undefined && !validAppearance(s.appearance)) return false
  if (
    (s.grade !== undefined && !grades.includes(s.grade)) ||
    (s.persona !== undefined &&
      (typeof s.persona !== 'string' || !Object.hasOwn(personalities, s.persona)))
  )
    return false
  const m = s.memory
  if (m === undefined) return true
  if (
    !m ||
    !Number.isSafeInteger(m.at) ||
    m.at < 0 ||
    typeof m.method !== 'string' ||
    !Object.hasOwn(methods, m.method)
  )
    return false
  return c.tasks.some(
    (t) => t.id === m.task && t.state === 'done' && t.work?.body && involved(t, s.id),
  )
}
const ok = (m: Member) =>
  validStyle(m) &&
  typeof m.id === 'string' &&
  /^[a-zA-Z0-9]{1,64}$/.test(m.id) &&
  typeof m.name === 'string' &&
  !!m.name.trim() &&
  m.name.length <= 10 &&
  typeof m.dept === 'string' &&
  !!m.dept.trim() &&
  m.dept.length <= 24

export function validDelegation(d: Delegation, owner: string) {
  if (
    !d ||
    !ok(d.lead) ||
    d.lead.id !== owner ||
    !Array.isArray(d.pool) ||
    !d.pool.length ||
    d.pool.length > 63
  )
    return false
  const seen = new Set([owner])
  for (const p of d.pool) {
    if (
      !p ||
      !ok(p.member) ||
      seen.has(p.member.id) ||
      !['direct', 'peer', 'partner'].includes(p.relation) ||
      (p.relation === 'partner') !== (p.member.dept !== d.lead.dept) ||
      !p.scores ||
      Object.keys(p.scores).length !== 4 ||
      !Object.keys(skills).every((k) => {
        const n = p.scores[k as Skill]
        return Number.isInteger(n) && n >= 0 && n <= 16
      })
    )
      return false
    seen.add(p.member.id)
  }
  return true
}
export function permittedPlan(d: Delegation, plan: AssignmentPlan) {
  return (
    validPlan(plan, d.lead.id) &&
    sameMember(d.lead, plan.lead) &&
    plan.parts.every((p) => d.pool.some((v) => sameMember(v.member, p.member)))
  )
}
export function validPlan(v: AssignmentPlan, owner: string) {
  if (
    !v ||
    !ok(v.lead) ||
    v.lead.id !== owner ||
    !Array.isArray(v.parts) ||
    !v.parts.length ||
    v.parts.length > 4
  )
    return false
  const peers = new Map<string, Member>()
  const kinds = new Set<Skill>()
  for (const p of v.parts) {
    if (
      !p ||
      typeof p.kind !== 'string' ||
      !Object.hasOwn(skills, p.kind) ||
      kinds.has(p.kind) ||
      !ok(p.member) ||
      p.member.id === owner
    )
      return false
    const prior = peers.get(p.member.id)
    if (prior && !sameMember(prior, p.member)) return false
    kinds.add(p.kind)
    peers.set(p.member.id, p.member)
  }
  return true
}
export function validTeamTask(c: Company, t: Task) {
  const w = t.work
  if (!w) return true
  if (w.collaboration !== undefined) {
    const info = w.collaboration
    if (
      !info ||
      Object.keys(info).length !== 2 ||
      w.engine !== 'model' ||
      w.auto ||
      w.delegation ||
      w.audit ||
      w.plan ||
      w.style ||
      w.parts ||
      !['review', 'done'].includes(t.state) ||
      w.attempt !== t.id ||
      !Array.isArray(info.workers) ||
      !info.workers.length ||
      info.workers.length > 4 ||
      new Set(info.workers).size !== info.workers.length ||
      !info.workers.every((id) => id !== t.owner && c.staff.some((s) => s.id === id)) ||
      ![0, 1].includes(info.revisions)
    )
      return false
  }
  const d = w.delegation
  if (d !== undefined) {
    if (
      !validDelegation(d, t.owner) ||
      w.audit ||
      w.auto ||
      w.style !== undefined ||
      !d.pool.every((x) => c.staff.some((s) => s.id === x.member.id))
    )
      return false
    if (w.plan === undefined)
      return (
        w.parts === undefined &&
        (['doing', 'stopped', 'failed'].includes(t.state) ||
          (t.state === 'blocked' && w.step === '等待授权'))
      )
    if (
      !permittedPlan(d, w.plan) ||
      t.state === 'doing' ||
      (t.state === 'blocked' && (!w.parts || w.step !== '待补资料'))
    )
      return false
  }
  if (w.style !== undefined && (!validStyle(w.style) || w.audit || w.plan)) return false
  if (w.plan === undefined) return w.parts === undefined
  if (
    !validPlan(w.plan, t.owner) ||
    w.audit ||
    (!d && w.engine !== 'extract') ||
    !participants(w.plan).every((m) => c.staff.some((s) => s.id === m.id))
  )
    return false
  const done = t.state === 'review' || t.state === 'done'
  if (!w.parts) return !done
  return (
    (done || w.step === '待补资料') &&
    Array.isArray(w.parts) &&
    w.parts.length === w.plan.parts.length &&
    w.parts.every(
      (p, i) =>
        p?.kind === w.plan!.parts[i].kind &&
        Number.isInteger(p.count) &&
        p.count >= 0 &&
        p.count <= 20 &&
        typeof p.body === 'string' &&
        p.body.length <= 80000 &&
        !!p.body.trim() === p.count > 0,
    ) &&
    w.parts.every((p) => p.count > 0) === done
  )
}
