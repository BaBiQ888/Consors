import type { WorkOrigin } from '../../../../shared/contracts/handoff'
import {
  interject,
  reference,
  type Meeting,
} from '../../../../shared/domain/collaboration/meetings'
import { meeting, roles, type Project } from '../../../../shared/domain/collaboration/project'
import { profileOf } from '../../../../shared/domain/employees/agent'
import type { Company } from '../../../../shared/domain/office/model'

type Author = { id: string; name: string; role?: string; dept?: string }
type Draft = { id: string; origin: WorkOrigin; owner: string; result: string }
type Post = { by: string; text: string }

function eligible(c: Company, roster: Author[]) {
  return roster.flatMap(({ id, name, role, dept }) => {
    const person = c.staff.find((s) => s.id === id)
    if (
      !person ||
      c.m17?.suspended.includes(id) ||
      person.name !== name ||
      (role && person.role !== role) ||
      (dept && person.dept !== dept)
    )
      return []
    const profile = profileOf(person)
    return profile.model !== null &&
      profile.tools.includes('meeting') &&
      profile.tools.includes('draft_markdown')
      ? [id]
      : []
  })
}

// Bind the current discussion and the optional source. Neither the editable
// instruction nor a transient speaker selection is needed to reopen an order.
export function chatSource(c: Company, p: Project) {
  const members = eligible(
    c,
    roles.map((role) => p.members[role]),
  )
  const last = p.posts.at(-1)
  const blocked =
    !meeting(p) || p.decision
      ? '项目已结束讨论和决策，仅可查看原单。'
      : p.reply
        ? '请先等待当前发言结束。'
        : undefined
  const full =
    !blocked &&
    (p.posts.length >= 10000 ||
      (p.posts.length >= 30 && p.posts.filter((post) => post.by === 'CEO').length >= 30))
  return {
    origin: { kind: 'chat' as const, id: p.id },
    versionKey: JSON.stringify([
      c.id,
      p.id,
      p.created,
      p.goal,
      p.stage,
      p.round,
      members,
      p.posts.length,
      last,
    ]),
    members,
    material: last?.text,
    blocked,
    applyBlocked: blocked || (full ? '本次会议留言已满。' : undefined),
  }
}

export function topicSource(c: Company, m: Meeting, topic: number) {
  const issue = m.issues[topic]
  if (!issue) throw Error('议题已不存在。')
  const members = eligible(c, m.members)
  const last = issue.posts.at(-1)
  const material = last?.text ?? (m.evidence[0] && reference(m.evidence[0]))
  const blocked = issue.resolution ? '本题已有决定，仅可查看原单。' : undefined
  const full = issue.posts.filter((post) => !post.by).length >= 8
  return {
    origin: { kind: 'meeting' as const, id: m.id, topic },
    versionKey: JSON.stringify([
      c.id,
      m.id,
      m.created,
      topic,
      issue.title,
      !!issue.resolution,
      members,
      issue.posts.length,
      last ?? material,
    ]),
    members,
    material,
    blocked,
    applyBlocked: blocked || (full ? '本题已记录 8 条 CEO 意见。' : undefined),
  }
}

const marker = (id: string) => '【自主稿 ' + id + '】'
export function quoted(posts: Post[], id: string) {
  const prefix = marker(id)
  return posts.some((post) => (post.by === '' || post.by === 'CEO') && post.text.startsWith(prefix))
}

// EntryWork verifies the accepted delivery and origin digest. Recheck the
// live company inside its mutation so a delayed click cannot cross versions.
function quote(
  c: Company,
  entry: ReturnType<typeof chatSource> | ReturnType<typeof topicSource>,
  versionKey: string,
  item: Draft,
  max: number,
) {
  const { origin } = entry
  if (entry.applyBlocked) throw Error(entry.applyBlocked)
  if (
    entry.versionKey !== versionKey ||
    !entry.members.includes(item.owner) ||
    item.origin.kind !== origin.kind ||
    item.origin.id !== origin.id ||
    (origin.kind === 'meeting' && item.origin.topic !== origin.topic) ||
    !/^[a-f0-9]{64}$/.test(item.origin.version ?? '') ||
    !/^[a-zA-Z0-9_-]{1,64}$/.test(item.id) ||
    !item.result.trim()
  )
    throw Error('讨论、成员或来源已变更，请核对稿件。')
  const author = c.staff.find((s) => s.id === item.owner)!
  const text = marker(item.id) + author.name + ' · ' + item.result.trim().replace(/\s+/g, ' ')
  if (text.length <= max) return text
  return text.slice(0, max - 1).replace(/[\ud800-\udbff]$/, '') + '…'
}

export function quoteChat(c: Company, p: Project, version: string, item: Draft) {
  if (quoted(p.posts, item.id)) throw Error('本稿已引用。')
  const text = quote(c, chatSource(c, p), version, item, 260)
  // speak() would consume a discussion turn and generate a scripted reply.
  p.posts.push({ by: 'CEO', text, time: Date.now() })
}

export function quoteTopic(c: Company, m: Meeting, topic: number, version: string, item: Draft) {
  const entry = topicSource(c, m, topic)
  if (quoted(m.issues[topic].posts, item.id)) throw Error('本稿已引用。')
  interject(m, topic, quote(c, entry, version, item, 400))
}
