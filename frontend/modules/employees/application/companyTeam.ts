import { parseCompanyCall, staffingTools } from '../../../../shared/contracts/company-assistant'
import { profileOf } from '../../../../shared/domain/employees/agent'
import { busy } from '../../../../shared/domain/employees/models'
import type { HiringPolicy } from '../../../../shared/domain/office/hiring'
import { recruit } from '../../../../shared/domain/office/talent'
import { uid, type Company } from '../../../../shared/domain/office/model'
import type { ModelCall } from '../../platform/application/workspace'
import { maxWorkTurns } from '../../../../shared/contracts/work-order'
import { byName, expiresAt, field, inspect, type Args, type CompanyDraft } from './companyTools'

export function count(args: Args, key: string, max: number, min = 1) {
  const text = field(args, key) ?? ''
  const n = Number(text)
  if (!/^\d+$/.test(text) || n < min || n > max) throw Error(key + ' 应在 ' + min + ' 到 ' + max + ' 之间。')
  return n
}

// The supervisor can consume a paid decision even if the user discards
// the draft. Count those receipts before reserving any more staff turns.
function usage(c: Company, rule: HiringPolicy) {
  const billed = c.duty?.ledger?.jobs.filter(j => j.owner === rule.supervisor &&
    j.target === rule.id && (j.called || j.reserved)).length ?? 0
  const settled = Math.max(rule.settled, billed)
  return { settled, left: Math.max(0, rule.calls - (settled - rule.settled)) }
}

export function hiringPolicy(d: CompanyDraft, args: Args) {
  const c = d.company
  const s = byName(c, field(args, 'name'))
  const prior = c.hiring?.find(r => r.supervisor === s.id)
  if (args.action === 'inspect') return prior ? {
    roles: prior.roles, seats: prior.seats, calls: usage(c, prior).left, expires: new Date(prior.expires).toISOString(),
    valid: prior.expires > Date.now() && prior.department === s.dept && profileOf(s).tools.includes('plan_team'),
  } : { authorized: false }
  const rest = (c.hiring ?? []).filter(r => r.supervisor !== s.id)
  let text: string
  if (args.action === 'revoke') {
    if (!prior) throw Error('没有这名主管的委托。')
    text = '撤销增员委托 · ' + s.name
  } else {
    const until = field(args, 'until') ?? ''
    const expires = expiresAt(until)!
    const roles = args.roles
    if (!Array.isArray(roles) || !profileOf(s).tools.includes('plan_team') || profileOf(s).model === null)
      throw Error('请明确岗位，主管需要有模型和建议分工权限。')
    const seats = count(args, 'seats', 64)
    const calls = count(args, 'calls', 999, 2)
    rest.push({ id: uid(), supervisor: s.id, department: s.dept, roles, seats, calls, settled: 0, expires })
    text = '授权 ' + s.name + ' 在' + s.dept + '增员 · ' + roles.join('、') +
      ' · 最多 ' + seats + ' 人、' + calls + ' 次模型调用 · 截止 ' + until
  }
  c.hiring = rest
  // A hiring mandate lets a supervisor recruit and spend calls on the owner's behalf.
  d.changes.push({ text, effect: 'authority' })
  return { staged: text }
}

// Only the supervisor's restricted tool set can respond to a delegated request.
// A newly proposed policy is never sufficient to authorize a hiring decision.
export async function planTeam(d: CompanyDraft, original: Company, args: Args,
  models: string[], decide: ModelCall, signal: AbortSignal) {
  if (d.assignment) throw Error('本次已有待派工作。')
  const c = d.company
  const s = byName(c, field(args, 'name'))
  const leader = original.staff.find(p => p.id === s.id)
  const rule = c.hiring?.find(r => r.supervisor === s.id)
  const current = original.hiring?.find(r => r.supervisor === s.id)
  if (!leader || JSON.stringify(leader) !== JSON.stringify(s) ||
      JSON.stringify(rule) !== JSON.stringify(current) || !profileOf(s).tools.includes('plan_team'))
    throw Error('需要一名已获分工权限的在岗主管，新增委托须先确认。')
  const goal = field(args, 'goal')!
  const limit = count(args, 'limit', maxWorkTurns)
  const budget = rule && usage(original, rule)
  const check = () => {
    signal.throwIfAborted()
    if (rule && (rule.expires <= Date.now() || rule.department !== s.dept || !budget || budget.left < limit + 1))
      throw Error('委托已过期、部门已变或剩余次数不足。')
  }
  check()
  const people = c.staff.flatMap(p => {
    const info = inspect(d, p, models)
    if (busy(c, p.id) || !info.autonomous || !info.modelAvailable) return []
    return [{ name: p.name, role: p.role, department: p.dept, skills: info.enabled,
      tools: info.extensions.filter(e => e.automatic && e.eligible).map(e => e.id) }]
  })
  if (!people.some(p => p.name === s.name)) throw Error('主管不具备接单条件。')
  const source = JSON.stringify({ supervisor: s.name, people, limit,
    hiring: rule ? { department: rule.department, roles: rule.roles, seats: rule.seats } : null })
  const raw = await decide(s.id, goal, source, signal, 'staffing', rule?.id ?? uid())
  check()
  const reply = parseCompanyCall(JSON.parse(raw), staffingTools)
  if (reply.name === 'ask_help') return { help: reply.args.message }
  const { names, hire, role } = reply.args
  const members = Array.isArray(names) ? names.map(name => {
    if (name === s.name || !people.some(p => p.name === name)) throw Error('所选同事当前不可用。')
    return byName(c, name).id
  }) : []
  if (hire || role) {
    if (!rule || rule.seats < 1 || typeof hire !== 'string' || typeof role !== 'string' ||
        !rule.roles.includes(role) || members.length >= 7)
      throw Error('申请超出在岗人数或岗位授权，需用户补充授权。')
    members.push(recruit(c, hire, { role, dept: s.dept, boss: s.id },
      { model: '', system: '', tools: ['build_brief','cite_lines'], chat: true, autonomous: true }))
    rule.seats--
    // Inside a mandate the owner already granted, with its seat cap.
    d.changes.push({ text: s.name + ' 申请增员 · ' + hire + ' / ' + role, effect: 'local' })
  }
  if (rule && budget) {
    rule.calls = budget.left - limit - 1
    rule.settled = budget.settled + 1
    d.changes.push({ text: '主管委托 · 本次扣减 ' + (limit + 1) + ' 次决策上限，剩余 ' + rule.calls, effect: 'local' })
  }
  d.assignment = { owner: s.id, members, goal, limit, project: field(args, 'project'),
    mandate: rule?.id, expires: rule?.expires }
  return { leader: s.name, members: c.staff.filter(p => members.includes(p.id)).map(p => p.name), staged: true }
}
