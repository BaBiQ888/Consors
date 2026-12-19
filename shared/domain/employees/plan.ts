import type { Company, Staff } from '../office/model'
import { reserved } from '../collaboration/project'
import {
  career,
  grade,
  member,
  occupiedBy,
  personality,
  skills,
  type AssignmentPlan,
  type Skill,
  type Persona,
} from '../office/people'

export const missionExample = '整理选题会的关键决定，列出行动分工、待确认风险和两个备选标题。'
export const allSkills = Object.keys(skills) as Skill[]
const intent: Record<Skill, RegExp> = {
  facts: /要点|结论|关键|重点|决定|简报|摘要|总结|概述|背景|复盘|概览|纪要|提炼|summary/i,
  actions: /行动|安排|分工|进度|时间表|时间线|谁|负责|截止|跟进|排期|日程|待办|计划|任务|交付|TODO/i,
  risks: /风险|隐患|待确认|待核|阻塞|问题|不确定|缺口|障碍|排查|疑点|难点|卡点|risk/i,
  titles: /标题|题目|起名|取名|选题建议|题案|headline/i,
}
const roles = {
  lead: /负责人|经理|主管|总监|组长|项目|统筹/,
  facts: /编辑|研究|分析|记者|撰稿|文案/,
  actions: /秘书|助理|运营|执行|协调/,
  risks: /质检|法务|审核|测试|安全|风控|合规/,
  titles: /策划|创意|设计|文案|营销/,
}
const fit: Record<Skill | 'lead', Persona> = {
  lead: 'analyst',
  facts: 'analyst',
  actions: 'driver',
  risks: 'careful',
  titles: 'inventive',
}
export function deliveryIntent(goal: string) {
  const requested = new Set<Skill>()
  const excluded = new Set<Skill>()
  for (const part of goal.split(/[，,。；;、？！\n]/)) {
    for (const kind of allSkills) {
      const at = part.search(intent[kind])
      if (at < 0) continue
      if (/(?:不用|无需|不必|不要|不需要|跳过|去掉|不做).{0,5}$/.test(part.slice(0, at))) {
        requested.delete(kind)
        excluded.add(kind)
      } else {
        excluded.delete(kind)
        requested.add(kind)
      }
    }
  }
  return { requested: [...requested], excluded }
}
export function infer(goal: string) {
  return deliveryIntent(goal).requested
}
export function available(c: Company) {
  return c.staff.filter((s) => !reserved(c, s.id) && !c.tasks.some((t) => occupiedBy(t, s.id)))
}
export function match(c: Company, s: Staff, k: Skill | 'lead') {
  const n = career(c, s.id).scores[k]
  const role = roles[k].test(s.role) || (k === 'lead' && ['主管', '总监'].includes(grade(s)))
  const fits = personality(s) === fit[k]
  return { score: (role ? 6 : 0) + (fits ? 2 : 0) + Math.min(n, 4) * 2, role, fits, n }
}
export function recommend(c: Company, kinds: Skill[], leadId?: string): AssignmentPlan | undefined {
  const pool = available(c)
  if (pool.length < 2) return
  const used = new Map<string, number>()
  const pick = (kind: Skill | 'lead') =>
    pool
      .map((s) => ({ s, score: match(c, s, kind).score - 12 * (used.get(s.id) ?? 0) }))
      .sort((a, b) => b.score - a.score)[0].s
  const lead = pool.find((s) => s.id === leadId) ?? pick('lead')
  pool.splice(pool.indexOf(lead), 1)
  // Allocate the most specialised jobs first so a generic gap doesn't
  // occupy a better match for a later job.
  const ranked = kinds
    .map((k) => ({ k, score: match(c, pick(k), k).score }))
    .sort((a, b) => b.score - a.score)
  const owners = new Map<Skill, Staff>()
  for (const { k } of ranked) {
    const s = pick(k)
    used.set(s.id, (used.get(s.id) ?? 0) + 1)
    owners.set(k, s)
  }
  return {
    lead: member(lead),
    parts: kinds.map((kind) => ({ kind, member: member(owners.get(kind)!) })),
  }
}
