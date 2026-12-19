import type { Decision, DecisionTask, HistoryEntry, Plan, ToolDefinition } from './types.ts'
import type { Colleague, Exercise } from './negotiation.ts'
import { object } from './schema.ts'
import { negotiate } from './negotiation.ts'

const finish: Exercise['finish'] = (text) => ({ action: 'finish', text: '本地演练 · ' + text })
const help: Exercise['help'] = (text) => ({ action: 'help', text: '本地演练 · ' + text })

// A deterministic exercise only. Split the first eight non-empty lines, using
// the original line numbers even when there are gaps in the source.
function assignments(team: string[], lead: string | undefined, lines: string[]) {
  const peers = team.filter((id) => id !== lead)
  if (!lead || !team.includes(lead) || peers.length < 2 || peers.length > 4) return []
  return peers.map((to, i) => {
    const rows = lines.filter((_, j) => j % peers.length === i)
    const fallback = lines[i % lines.length]
    if (!rows.length && fallback) rows.push(fallback)
    const numbers = rows.map((row) => row.match(/^〔第 (\d+) 行〕/u)?.[1])
    const text = '请独立核对原文第 ' + numbers.join('、') + ' 行，摘录对应内容并保留行号。'
    return { to, text, excerpt: rows.join('\n') }
  })
}

function parallelReview(task: DecisionTask, lines: string[], members: Colleague[],
  tool: Exercise['tool'], batch: HistoryEntry | undefined) {
  const parts = assignments(task.team, task.owner, lines)
  const roster = Array.isArray(members) ? members : []
  const people = parts.map(({ to }) => roster.find((m) => m?.id === to && m.available === true))
  if (!parts.length || people.some((p) => !p)) return help('请检查并行复核的成员名单和执行权限。')
  if (!batch)
    return tool('request_reviews', { requests: parts.map(({ to, text }) => ({ to, text })) })

  const replies = task.history.filter(
    (e) => e.type === 'reply' && e.name === 'request_reviews' && e.call === batch.call,
  )
  if (!batch.call || replies.length !== parts.length)
    return help('本轮复核回复未收齐，请核对任务记录。')
  const reports = []
  for (const [i, { to, excerpt }] of parts.entries()) {
    const reply = replies.find((e) => e.peer === to)
    const name = people[i]?.name || to
    if (reply?.outcome !== 'done' || reply.text !== finish('复核摘录\n' + excerpt).text)
      return help(name + ' 的复核未完成或摘录与原文不符，请检查该同事的回复。')
    reports.push('同事回复 · ' + name + '\n' + reply.text)
  }
  const scope = lines.length === 8 ? '（最多核对前 8 条非空行）' : ''
  return finish('多人并行复核' + scope + '\n\n' + reports.join('\n\n'))
}

// Explicit, deterministic walkthrough. It consumes the same observations as
// the model path and cannot manufacture a tool result or a reviewer's reply.
export function rehearsal(task: DecisionTask, tools: ToolDefinition[], plan?: Plan): Decision {
  const tool: Exercise['tool'] = (name, args = {}) =>
    tools.some((t) => t.name === name)
      ? { action: 'tool', name, args }
      : help('缺少本轮所需的工具 ' + name + '，请检查授权。')
  const observed = (name: string) => task.history.find((e) => e.type === 'tool' && e.name === name)
  if (task.history.at(-1)?.type === 'error') return help('上一步执行失败，请检查工具和授权。')
  const source = observed('read_source')
  if (!source) return tool('read_source')
  const lines = source.text.split('\n').filter((line) => /^〔第 \d+ 行〕\s*\S/u.test(line))
  if (!lines.length) return help('请提供至少一行可核对的原文。')
  const received = task.history[0]
  if (task.parent && received?.name === 'plan_work')
    return negotiate(task, lines, plan, { tool, finish, help })
  const excerpts = lines
    .slice(0, 8)
    .map((line) =>
      line.length > 360 ? line.slice(0, 360).replace(/[\ud800-\udbff]$/, '') + '…' : line,
    )
  if (task.parent && received?.name === 'request_reviews') {
    const part = assignments(task.team, received.peer, excerpts).find((p) => p.to === task.owner)
    if (!part || received.type !== 'received' || part.text !== received.text)
      return help('无法核对本次复核分工，请检查发件人和指定行号。')
    return finish('复核摘录\n' + part.excerpt)
  }
  const excerpt = excerpts.join('\n')
  if (task.parent) return finish('复核摘录\n' + excerpt)
  if (task.team.length < 2) return finish('资料摘录\n' + excerpt)
  const roster = observed('list_employees')
  if (!roster) return tool('list_employees')
  let members: Colleague[]
  try {
    const list: unknown = JSON.parse(roster.text)
    members = Array.isArray(list) ? list.filter((m: unknown): m is Colleague =>
      object(m) && typeof m.id === 'string' && m.available === true &&
      (m.name === undefined || typeof m.name === 'string')) : []
  } catch {
    return help('无法识别同事目录。')
  }
  if (task.negotiation === true)
    return negotiate(task, lines, plan, { tool, finish, help }, members)
  if (task.parallelReviews)
    return parallelReview(task, excerpts, members, tool, observed('request_reviews'))
  const peer =
    Array.isArray(members) &&
    members.find((m) => m?.available === true && m.id !== task.owner && task.team.includes(m.id))
  if (!peer) return help('没有能接收复核请求的同事。')
  const reply = task.history.find((e) => e.type === 'reply' && e.peer === peer.id)
  if (!reply) {
    if (observed('request_review')) return help('尚未收到复核回复。')
    return tool('request_review', { to: peer.id, text: '请独立核对任务材料，摘录原文并保留行号。' })
  }
  if (!reply.text.startsWith('本地演练 · 复核摘录'))
    return help('复核未完成，请检查同事回复与权限。')
  return finish(
    '资料摘录\n' +
      excerpt +
      '\n\n同事回复\n' +
      reply.text.slice(0, 4000).replace(/[\ud800-\udbff]$/, ''),
  )
}
