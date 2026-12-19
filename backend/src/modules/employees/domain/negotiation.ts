import type { Decision, DecisionTask, Plan } from './types.ts'

type Report = Extract<Decision, { text: string }>
export interface Exercise {
  tool(name: string, args?: Record<string, unknown>): Decision
  finish(text: string): Report
  help(text: string): Report
}
export interface Colleague {
  id: string
  available: boolean
  name?: string
}

// Deterministic local exercise only. Numbered observations, including the
// source line labels, are the evidence. Never consult a different task.
const venue = '时间地点'
const seats = '预约名额'
const checkVenue = '核对首行活动时间和地点，保留行号。'
const checkSeats = '对照预约名额的初稿与确认行。有分歧时请列明依据并提出复查建议。'
const resolveSeats = '请独立复查预约名额，仅采用明确标记为确认的原句并保留行号。'

function capacity(lines: string[]) {
  const entries = new Map<string, { value: string; line: string }>()
  for (const line of lines) {
    if (!line.includes('预约名额')) continue
    if (line.length > 360) return
    const fields = line.match(
      /^〔第 \d+ 行〕\s*(初稿|确认)\s*[：:]\s*预约名额为\s*([1-9]\d{0,5})\s*人[。.]?\s*$/u,
    )
    if (!fields?.[1] || !fields[2] || entries.has(fields[1])) return
    entries.set(fields[1], { value: fields[2], line })
  }
  const draft = entries.get('初稿')
  const final = entries.get('确认')
  if (!final) return
  const conflict = draft && draft.value !== final.value
  return {
    line: final.line,
    suggestion: conflict
      ? '预约名额有分歧，建议改由另一位同事复查确认行。\n' + draft.line + '\n' + final.line
      : '',
  }
}

export function negotiate(task: DecisionTask, lines: string[], plan: Plan | undefined,
  { tool, finish, help }: Exercise, members?: Colleague[]): Decision {
  const first = task.history[0]
  const lead = task.parent ? first?.peer : task.owner
  const peers = task.team.filter((id) => id !== lead)
  if (!lead || peers.length !== 2 || !task.team.includes(lead))
    return help('请核对协商演练的负责人和两位同事。')
  const [a, b] = peers
  const place = lines[0] ?? ''
  const location =
    place.length <= 360 &&
    /[零一二三四五六七八九十两\d]点|[0-9][:：]\d{2}/u.test(place) &&
    place.includes('在') &&
    !place.includes(seats)
  const count = capacity(lines)
  const missing = '请提供唯一且明确的确认行，如「确认：预约名额为 N 人。」'
  const bad = '协商分工或回复与本单原文不符，请检查当前版本及回复。'

  if (task.parent) {
    if (first?.type !== 'received') return help(bad)
    if (
      first.version === 1 &&
      first.part === venue &&
      first.text === checkVenue &&
      task.owner === a
    )
      return location ? finish(place) : help('请在首行写明活动时间和地点。')
    if (first.part !== seats) return help(bad)
    if (!count) return help(missing)
    if (first.version === 1 && first.text === checkSeats && task.owner === b)
      return count.suggestion ? help(count.suggestion) : finish(count.line)
    if (first.version === 2 && first.text === resolveSeats && task.owner === a && count.suggestion)
      return finish(count.line)
    return help(bad)
  }

  if (
    !Array.isArray(members) ||
    peers.some((id) => !members.some((m) => m?.id === id && m.available === true))
  )
    return help('请核对两位同事是否都在授权名单内且可联系。')
  if (!plan?.complete || plan.version > 2) return help(bad)
  if (plan.version === 0)
    return tool('plan_work', {
      base: 0,
      reason: '时间地点与预约名额可以分别核对，请两位同事独立查证。',
      requests: [
        { part: venue, to: a, text: checkVenue },
        { part: seats, to: b, text: checkSeats },
      ],
    })

  // Use the latest validated assignment for each part. A revised task must
  // keep the original venue answer and must not reuse the old seat reply.
  const where = plan.parts.get(venue)
  const howMany = plan.parts.get(seats)
  const revised = plan.version === 2
  if (
    plan.parts.size !== 2 ||
    !location ||
    where?.sent.version !== 1 ||
    where.sent.peer !== a ||
    where.sent.text !== checkVenue ||
    where.reply?.outcome !== 'done' ||
    where.reply.text !== finish(place).text ||
    howMany?.sent.version !== plan.version ||
    howMany.sent.peer !== (revised ? a : b) ||
    howMany.sent.text !== (revised ? resolveSeats : checkSeats)
  )
    return help(bad)
  if (!count) return help(missing)
  const answer = howMany.reply
  if (count.suggestion && !revised) {
    if (answer?.outcome !== 'help' || !answer.text.endsWith(help(count.suggestion).text))
      return help(bad)
    return tool('plan_work', {
      base: 1,
      reason: '初稿与确认行的名额不同。采纳复查建议，保留时间地点的回复，仅改派预约名额。',
      requests: [{ part: seats, to: a, text: resolveSeats }],
    })
  }
  if (
    (revised && !count.suggestion) ||
    answer?.outcome !== 'done' ||
    answer.text !== finish(count.line).text
  )
    return help(bad)
  return finish('协商结果\n' + place + '\n' + count.line)
}
