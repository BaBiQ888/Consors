import type { Company, Staff } from '../office/model'
import type { Engine, Work } from '../platform/work'
import { skills, type Skill } from '../office/people'

export const access = {
  build_brief: '私聊摘录',
  cite_lines: '原文核查',
  plan_team: '建议分工',
  draft_markdown: '模型写稿与返工',
  meeting: '模型会议发言',
}
export type Ability = keyof typeof access
export const actions = { ...access, draft_markdown: '模型写稿', request_material: '请求补资料' }
export type Tool = Exclude<keyof typeof actions, 'meeting'>
export type Profile = {
  // Empty string follows the gateway default. Null explicitly forbids model use.
  chat?: boolean
  autonomous?: boolean
  model: string | null
  system: string
  tools: Ability[]
}
export type Decision = { tool: Tool; parts?: Skill[] }
export type Autonomy = { tools: Tool[]; decision?: Decision }
// Profiles saved before the switch existed inherit it from the drafting tool.
export const chatSwitch = (p: Pick<Profile, 'chat' | 'tools'>) => p.chat ?? p.tools.includes('draft_markdown')
export const abilities = Object.keys(access) as Ability[]
export const defaults = (): Profile => ({ model: '', system: '', tools: [...abilities] })
export function validAgent(p: Profile) {
  return (
    !!p &&
    typeof p === 'object' &&
    ['model', 'system', 'tools'].every(k => Object.hasOwn(p, k)) &&
    Object.keys(p).every(k => ['model', 'system', 'tools', 'chat', 'autonomous'].includes(k)) &&
    (p.chat === undefined || typeof p.chat === 'boolean') &&
    (p.autonomous === undefined || typeof p.autonomous === 'boolean') &&
    (p.model === null ||
      (typeof p.model === 'string' &&
        p.model === p.model.trim() &&
        p.model.length <= 128 &&
        !/[\x00-\x1f]/.test(p.model))) &&
    typeof p.system === 'string' &&
    p.system.length <= 1200 &&
    !p.system.includes('\0') &&
    Array.isArray(p.tools) &&
    p.tools.every((k) => typeof k === 'string' && Object.hasOwn(access, k)) &&
    new Set(p.tools).size === p.tools.length
  )
}
export function profileOf(s: Staff): Profile {
  if (s.agent === undefined) return defaults()
  if (!validAgent(s.agent)) throw Error('请重新设置员工的 AI 权限')
  return s.agent
}
export function employee(c: Company, id: string) {
  const s = c.staff.find((v) => v.id === id)
  if (!s) throw Error('员工不存在')
  return s
}
export function toolNames(p: Profile, engine: Engine): Tool[] {
  return [
    ...p.tools.filter(
      (k): k is Exclude<Ability, 'meeting'> =>
        k !== 'meeting' && (engine === 'model' || k !== 'draft_markdown'),
    ),
    'request_material',
  ]
}
export function validateAccess(p: Profile, kind: string, engine: Engine) {
  if (!validAgent(p)) throw Error('无效的 AI 设置')
  if (engine === 'model' && p.model === null) throw Error('此员工仅允许本地处理')
  if (kind === 'chat') {
    if (!chatSwitch(p)) throw Error('未开启模型聊天权限')
    return
  }
  if (kind === 'delegate') {
    if (!p.tools.includes('plan_team')) throw Error('该主管未开启「建议分工」，请检查 AI 设置')
    return
  }
  if (kind === 'agent') {
    if (toolNames(p, engine).length === 1) throw Error('没有可用工具，请先调整这名员工的 AI 设置')
    return
  }
  const required =
    kind === 'audit'
      ? 'cite_lines'
      : kind === 'reply'
        ? 'meeting'
        : kind === 'private' && engine === 'extract'
          ? 'build_brief'
          : engine === 'model'
            ? 'draft_markdown'
            : null
  if (required && !p.tools.includes(required))
    throw Error('此员工未开启「' + access[required] + '」，请检查 AI 设置')
}
export function validateParts(a: unknown): a is Skill[] {
  return (
    Array.isArray(a) &&
    a.length >= 1 &&
    a.length <= 4 &&
    new Set(a).size === a.length &&
    a.every((k) => typeof k === 'string' && Object.hasOwn(skills, k))
  )
}
export function validAutonomy(w: Work, state: string) {
  if (w.auto === undefined) return true
  const a = w.auto
  if (
    !a ||
    w.audit ||
    w.plan ||
    !Array.isArray(a.tools) ||
    a.tools.length < 2 ||
    new Set(a.tools).size !== a.tools.length ||
    !a.tools.includes('request_material') ||
    a.tools.some(
      (k) =>
        typeof k !== 'string' ||
        !Object.hasOwn(actions, k) ||
        String(k) === 'meeting' ||
        (w.engine !== 'model' && k === 'draft_markdown'),
    )
  )
    return false
  const d = a.decision
  const done = state === 'review' || state === 'done'
  const needs = state === 'blocked' && w.step === '待补资料'
  if (!done && !needs) return d === undefined
  return (
    !!d &&
    a.tools.includes(d.tool) &&
    needs === (d.tool === 'request_material') &&
    (d.tool === 'plan_team' ? validateParts(d.parts) : d.parts === undefined) &&
    (d.tool === 'cite_lines') === !!w.citations
  )
}
