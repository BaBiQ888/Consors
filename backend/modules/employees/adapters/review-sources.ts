import type { WorkTask } from '../domain/types.ts'
import type { StoredTask, StoredEvent } from './work-payloads.ts'

// Only the repository sees this reference. The scheduler and providers keep
// their ordinary per-task contract, including the exact authorized source.
const review = (task: StoredTask) => {
  const name = task.history?.[0]?.name
  return name === 'request_reviews' || name === 'plan_work' || name === 'invite_work'
}
const sharesRead = (task: StoredTask) => ['plan_work', 'invite_work'].includes(task.history[0]?.name ?? '')
function scope(tasks: Map<string, StoredTask>, task: StoredTask) {
  const root = tasks.get(task.root)
  const parent = task.parent && tasks.get(task.parent)
  const first = task.history[0]
  if (
    !root ||
    root.parent ||
    root.root !== root.id ||
    typeof root.source !== 'string' ||
    !parent ||
    parent.root !== root.id ||
    parent.owner === task.owner ||
    !review(task) ||
    first?.type !== 'received' ||
    first.peer !== parent.owner ||
    task.engine !== root.engine ||
    parent.engine !== root.engine ||
    !Array.isArray(root.team) ||
    !root.team.includes(task.owner) ||
    !root.team.includes(parent.owner) ||
    root.team.length !== task.team?.length ||
    root.team.length !== parent.team?.length ||
    !root.team.every((id, i) => task.team[i] === id && parent.team[i] === id) ||
    !parent.history.some(
      (e) =>
        e.type === 'sent' &&
        e.name === first.name &&
        e.call === first.call &&
        e.peer === task.owner &&
        e.version === first.version &&
        e.part === first.part &&
        e.text === first.text,
    )
  )
    throw Error('协作原文归属与派工记录不一致。')
  return root
}

// A plan may reread the same numbered source once per employee. Reuse only
// an identical built-in result in the same root, never a plugin observation.
const sourceRead = (e: StoredEvent) => e.type === 'tool' && e.name === 'read_source'
function sharedRead(root: StoredTask) {
  return root.history.find(
    (e) =>
      sourceRead(e) &&
      e.call &&
      typeof e.text === 'string' &&
      e.text.length > 256 &&
      e.text.startsWith('〔第 1 行〕'),
  )
}

export function compactReviews(tasks: WorkTask[]): StoredTask[] {
  if (!tasks.some(review)) return tasks
  const byId = new Map(tasks.map((t) => [t.id, t]))
  return tasks.map((t) => {
    if (!review(t) || !t.parent || !(t.source?.length > 128)) return t
    const root = scope(byId, t)
    if (t.source !== root.source) throw Error('复核原文已变化。')
    const { source, ...record }: StoredTask = t
    if (sharesRead(t)) {
      const original = sharedRead(root)
      if (original)
        record.history = t.history.map((e) => {
          if (!sourceRead(e) || e.text !== original.text) return e
          const { text, ...metadata } = e
          return { ...metadata, readFromRoot: original.call }
        })
    }
    return { ...record, sourceFromRoot: root.id }
  })
}

export function restoreReviews(tasks: StoredTask[]) {
  if (!tasks.some((t) => Object.hasOwn(t, 'sourceFromRoot'))) return
  const byId = new Map(tasks.map((t) => [t.id, t]))
  for (const t of tasks) {
    if (!Object.hasOwn(t, 'sourceFromRoot')) continue
    const root = scope(byId, t)
    if (Object.hasOwn(t, 'source') || t.sourceFromRoot !== root.id)
      throw Error('复核原文引用无效。')
    if (sharesRead(t)) {
      const original = sharedRead(root)
      for (const event of t.history) {
        if (!Object.hasOwn(event, 'readFromRoot')) continue
        if (
          !original ||
          !sourceRead(event) ||
          Object.hasOwn(event, 'text') ||
          event.readFromRoot !== original.call
        )
          throw Error('分项读取记录与原单不符。')
        event.text = original.text
        delete event.readFromRoot
      }
    }
    t.source = root.source
    delete t.sourceFromRoot
  }
}
