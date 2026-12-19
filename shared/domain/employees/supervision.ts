import { profileOf } from './agent'
import type { Company, Staff, Task } from '../office/model'
import { allSkills, available, infer, match } from './plan'
import {
  grade,
  member,
  participants,
  sameMember,
  permittedPlan,
  skills,
  validDelegation,
  type AssignmentPlan,
  type Candidate,
  type Delegation,
  type Skill,
} from '../office/people'

export const relations = { direct: '直属下属', peer: '同部门', partner: '跨部门' }

export function supervisors(c: Company) {
  return available(c).filter(
    (s) =>
      (['主管', '总监'].includes(grade(s)) || c.staff.some((p) => p.boss === s.id)) &&
      profileOf(s).tools.includes('plan_team'),
  )
}

export function candidates(c: Company, lead: Staff): Candidate[] {
  return available(c)
    .filter((s) => s.id !== lead.id && profileOf(s).tools.includes('build_brief'))
    .map(
      (s): Candidate => ({
        member: member(s),
        relation: s.dept !== lead.dept ? 'partner' : s.boss === lead.id ? 'direct' : 'peer',
        scores: Object.fromEntries(
          allSkills.map((k) => [k, match(c, s, k).score]),
        ) as Candidate['scores'],
      }),
    )
}

// Check the snapshot again against the live company before reserving anyone.
// A staff edit, a second order or a changed tool grant invalidates the selection.
export function confirmDelegation(c: Company, d: Delegation, owner: string) {
  const lead = supervisors(c).find((s) => s.id === owner)
  if (!lead || !validDelegation(d, owner)) throw Error('请确认主管与本次协作范围')
  const pool = candidates(c, lead).filter((p) => d.pool.some((v) => v.member.id === p.member.id))
  if (
    !sameMember(member(lead), d.lead) ||
    pool.length !== d.pool.length ||
    pool.some((p, i) => {
      const shown = d.pool[i]
      return (
        !sameMember(p.member, shown.member) ||
        p.relation !== shown.relation ||
        allSkills.some((k) => p.scores[k] !== shown.scores[k])
      )
    })
  )
    throw Error('员工档案、权限或空闲状态已变化，请重新确认范围')
}

// Only ordinal numbers, relationships and four scores go to the planner.
// The real names, documents and all name-to-number bindings stay on this device.
export function plannerInput(d: Delegation) {
  return JSON.stringify(
    d.pool.map(({ relation, scores }, i) => ({
      candidate: i + 1,
      relation,
      facts: scores.facts,
      actions: scores.actions,
      risks: scores.risks,
      titles: scores.titles,
    })),
  )
}
export const assignmentTool = {
  name: 'assign_team',
  description: '按目标拆出交付项并为每项选择一个候选编号。无法完成的目标返回空列表。',
  parameters: {
    type: 'object',
    additionalProperties: false,
    required: ['assignments'],
    properties: {
      assignments: {
        type: 'array',
        maxItems: 4,
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['kind', 'candidate'],
          properties: {
            kind: { type: 'string', enum: allSkills },
            candidate: { type: 'integer', minimum: 1, maximum: 63 },
          },
        },
      },
    },
  },
}

export function localAssignments(d: Delegation, goal: string) {
  // Reserve specialists first. Load balancing alone should never send a
  // general assignment to another department if a teammate is available.
  const requested = infer(goal)
  const ranked = requested
    .map((kind) => ({
      kind,
      strength: Math.max(...d.pool.map((p) => p.scores[kind])),
    }))
    .sort((a, b) => b.strength - a.strength)
  const load = new Map<number, number>(),
    assigned = new Map<Skill, number>()
  const hasTeam = d.pool.some((p) => p.relation !== 'partner')
  for (const { kind } of ranked) {
    const picks = d.pool
      .map(({ relation, scores }, i) => ({
        candidate: i + 1,
        eligible: !hasTeam || relation !== 'partner' || scores[kind] >= 4,
        score:
          scores[kind] +
          (relation === 'direct' ? 4 : relation === 'peer' ? 2 : 0) -
          5 * (load.get(i + 1) ?? 0),
      }))
      .filter((p) => p.eligible)
    const { candidate } = picks.sort((a, b) => b.score - a.score)[0]
    load.set(candidate, (load.get(candidate) ?? 0) + 1)
    assigned.set(kind, candidate)
  }
  return requested.map((kind) => ({ kind, candidate: assigned.get(kind)! }))
}

export function assigned(d: Delegation, args: unknown): AssignmentPlan {
  const invalid = () => Error('分工超出授权范围或格式不正确，已停止派工')
  if (
    !args ||
    typeof args !== 'object' ||
    Object.keys(args).length !== 1 ||
    !('assignments' in args) ||
    !Array.isArray(args.assignments) ||
    args.assignments.length > 4
  )
    throw invalid()
  if (!args.assignments.length) throw Error('未识别交付项，请写明要点、行动、风险或标题')
  const plan: AssignmentPlan = {
    lead: d.lead,
    parts: args.assignments.map((p) => {
      if (
        !p ||
        Object.keys(p).length !== 2 ||
        !Number.isInteger(p.candidate) ||
        p.candidate < 1 ||
        p.candidate > d.pool.length
      )
        throw invalid()
      return { kind: p.kind, member: d.pool[p.candidate - 1].member }
    }),
  }
  if (!permittedPlan(d, plan)) throw invalid()
  return plan
}

// Render from the settled receipt, including after a refresh or staff transfer.
export function supervisorReport(t: Task) {
  const w = t.work!,
    plan = w.plan
  if (!w.delegation || !['blocked', 'review', 'done', 'failed'].includes(t.state)) return
  if (!plan || !w.parts) return { title: '执行受阻', detail: w.message || '请重新确认分工范围' }
  const missing = w.parts.filter((x) => !x.count).map((x) => skills[x.kind])
  const n = plan.parts.length
  const completed = n - missing.length
  if (missing.length)
    return {
      title: '待补资料 · ' + completed + '/' + n + ' 项',
      detail: '我还缺「' + missing.join('、') + '」的依据，请补齐后重新授权完整资料。',
    }
  const risk = w.parts.find((p) => p.kind === 'risks')
  const teams = new Set(participants(plan).map((m) => m.dept)).size
  return {
    title: (t.state === 'done' ? '已验收' : '待验收') + ' · ' + completed + '/' + n + ' 项',
    detail:
      '我已收齐 ' +
      teams +
      ' 个部门的交付。' +
      (risk ? '有 ' + risk.count + ' 条风险需要核对。' : '已汇总成一份团队简报。'),
    attention: risk?.body.split('\n')[0].replace(/^-\s*/, '').slice(0, 160),
  }
}
