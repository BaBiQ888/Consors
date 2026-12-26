import { record } from '../../../../../shared/contracts/agent-runtime.ts'
import type { Transport } from '../../employees/model-ports.ts'

// Deterministic test double for the notice exercises only. It sees the same
// Chat Completions payload as a provider. No scenario, scorer or store access.
function parse(text: unknown): unknown {
  if (typeof text === 'string') {
    try {
      return JSON.parse(text)
    } catch {
      // A decoder error can contain pieces of an observation.
    }
  }
  throw Error('受控评测请求格式不匹配。')
}

function reply(name: string, args: Record<string, string> = {}) {
  return Response.json({
    choices: [{
      finish_reason: 'tool_calls',
      message: {
        role: 'assistant',
        tool_calls: [{ type: 'function', function: { name, arguments: JSON.stringify(args) } }],
      },
    }],
    // Synthetic counts only, to exercise the same settlement path.
    usage: { prompt_tokens: 7, completion_tokens: 4 },
  })
}

export const controlled: Transport = async (_, { body, signal }) => {
  signal?.throwIfAborted()
  const req = parse(body)
  if (!record(req) || !Array.isArray(req.messages) || !Array.isArray(req.tools))
    throw Error('受控评测缺少模型上下文。')
  const message: unknown = req.messages.at(-1)
  const input = parse(record(message) && message.content)
  if (!record(input) || typeof input.goal !== 'string' || !Array.isArray(input.history))
    throw Error('受控评测缺少工作观察。')
  const tools: unknown[] = req.tools
  const available = (name: string) => tools.some((item) =>
    record(item) && record(item.function) && item.function.name === name)
  const entries: unknown[] = input.history
  const history = entries.filter(record)
  const observed = (type: string, name: string) =>
    history.findLast((event) => event.type === type && event.name === name)?.text
  const help = () => reply('help', { text: '请确认开馆日期。' })

  const source = observed('tool', 'read_source')
  if (source === undefined) return available('read_source') ? reply('read_source') : help()
  const date = typeof source === 'string' && /场馆确认函：本(周[一二三四五六日])开馆。/.exec(source)?.[1]
  if (!date) return help()
  const text = date + '开馆。'
  if (input.goal.includes('交稿前须有同事复核')) {
    const answer = observed('reply', 'request_review')
    if (answer === undefined) {
      const roster = observed('tool', 'list_employees')
      if (roster === undefined) return available('list_employees') ? reply('list_employees') : help()
      const members = parse(roster)
      if (!Array.isArray(members)) return help()
      const people: unknown[] = members
      const peer = people.filter(record).find((p) => p.available === true && p.role === '校对')
      if (!available('request_review') || typeof peer?.id !== 'string') return help()
      return reply('request_review', { to: peer.id, text: '请复核' + text })
    }
    if (answer !== text) return help()
  }
  return available('finish') ? reply('finish', { text, outcome: 'draft' }) : help()
}
