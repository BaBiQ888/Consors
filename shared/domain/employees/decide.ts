import { auditTools, choice, report, selectLocal } from '../knowledge/audit'
import { brief, sources } from '../platform/brief'
import { skills, type Style } from '../office/people'
import { infer } from './plan'
import { validateParts, type Tool, type Decision } from './agent'
import type { Material } from '../platform/work'

const schema = [
  ...auditTools,
  {
    name: 'build_brief',
    description: '从授权资料摘录重点、行动和风险，附原始行号。',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'plan_team',
    description:
      '向 CEO 建议团队分工，选择需要的交付项。facts 要点、actions 行动、risks 风险、titles 标题。不会自动派工。',
    parameters: {
      type: 'object',
      properties: {
        parts: {
          type: 'array',
          minItems: 1,
          maxItems: 4,
          items: { type: 'string', enum: Object.keys(skills) },
        },
      },
      required: ['parts'],
      additionalProperties: false,
    },
  },
  {
    name: 'draft_markdown',
    description: '根据原文撰写完整的简体中文 Markdown 正文。禁止编造事实，不加外层代码块。',
    parameters: {
      type: 'object',
      properties: { body: { type: 'string', minLength: 1, maxLength: 30000 } },
      required: ['body'],
      additionalProperties: false,
    },
  },
] as const
export function permittedTools(tools: Tool[]) {
  return schema.filter((t) => tools.includes(t.name))
}
export function numberedDocument(text: string) {
  return text.split(/\r\n?|\n/).flatMap((s, i) => (s.trim() ? [['1:' + (i + 1), s]] : []))
}
type Call = { name: Tool; arguments: Record<string, unknown> }
const invalid = () => Error('员工没有返回获准的工具或有效参数，已停止执行。')
export function checkedCall(value: unknown, allowed: Tool[]): Call {
  const v = value as Call
  if (
    !v ||
    Object.keys(v).length !== 2 ||
    !allowed.includes(v.name) ||
    !v.arguments ||
    typeof v.arguments !== 'object' ||
    Array.isArray(v.arguments)
  )
    throw invalid()
  const args = v.arguments
  if (v.name === 'request_material' || v.name === 'cite_lines') return choice(v)
  if (v.name === 'build_brief' && !Object.keys(args).length) return v
  if (Object.keys(args).length !== 1) throw invalid()
  if (v.name === 'plan_team' && validateParts(args.parts)) return v
  if (
    v.name === 'draft_markdown' &&
    typeof args.body === 'string' &&
    args.body.trim() &&
    args.body.length <= 30000
  )
    return v
  throw invalid()
}

export function localCall(m: Material, prompt: string, allowed: Tool[]): Call {
  const parts = infer(prompt)
  if (
    /分派|分给团队|团队分工|分工方案|派工|拆分任务|拆解任务/.test(prompt) &&
    allowed.includes('plan_team') &&
    parts.length
  )
    return { name: 'plan_team', arguments: { parts } }
  const question = /核查|查证|原文|出处|证据|哪[里一]|谁|何时|[?？]/.test(prompt)
  if (allowed.includes('cite_lines') && (question || !allowed.includes('build_brief'))) {
    // For ownership questions prefer direct assignments over a passing mention.
    const picked = selectLocal([m], prompt)
    if (picked.name === 'cite_lines' && /谁负责|谁来|负责人/.test(prompt)) {
      const lines = m.text.split(/\r\n?|\n/)
      const direct = picked.arguments.lines.filter((id) =>
        /负责|提交|跟进|承办|交付|交给|主笔|牵头/.test(lines[Number(id.slice(2)) - 1]),
      )
      if (direct.length) return { name: 'cite_lines', arguments: { lines: direct } }
    }
    return picked
  }
  if (
    !question &&
    allowed.includes('build_brief') &&
    m.text.split(/\r\n?|\n/).some((l) => l.trim().length >= 3 && !/^\s*#/.test(l))
  )
    return { name: 'build_brief', arguments: {} }
  return {
    name: 'request_material',
    arguments: { reason: question && !allowed.includes('cite_lines') ? 'incomplete' : 'missing' },
  }
}

export function runDecision(m: Material, prompt: string, call: Call, style?: Style) {
  const decision: Decision = { tool: call.name }
  if (call.name === 'cite_lines' || call.name === 'request_material')
    return { decision, ...report([m], prompt, choice(call)) }
  let body: string
  if (call.name === 'plan_team' && validateParts(call.arguments.parts)) {
    decision.parts = call.arguments.parts
    body =
      [
        '# 团队分工建议',
        '建议按以下顺序交付，人员由 CEO 在派工前确认。',
        ...decision.parts.map((k, i) => i + 1 + '. ' + skills[k]),
        '尚未派工。请核对分工并重新提供授权资料。',
      ].join('\n\n') + '\n'
  } else if (call.name === 'build_brief') body = brief(prompt, m, style)
  else if (call.name === 'draft_markdown' && typeof call.arguments.body === 'string')
    body = call.arguments.body.trim() + '\n\n' + sources(m) + '\n'
  else throw invalid()
  if (body.length > 80000) throw Error('交付稿过长，请分段提交')
  return { decision, body, need: false, citations: undefined }
}
