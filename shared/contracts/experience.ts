interface SourceTask {
  id: string
  owner: string
  session?: string
  phase: string
  root: string
  parent?: string
  history: readonly {type: string; call?: string; peer?: string; outcome?: string}[]
}

// Keep storage, commands and model feedback on the same UTF-16 boundary.
// Reject invisible controls, bidi overrides, broken surrogates and line breaks.
export const isExperienceText = (text: unknown): text is string =>
  typeof text === 'string' &&
  text.length > 0 &&
  text.length <= 240 &&
  text === text.trim() &&
  !/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}\ufffd]/u.test(text)

// A source must still have a single delivered route to its completed root.
// The server evaluates this again with its own journal on every confirmation.
export function deliveredSource(jobs: ReadonlyMap<string, SourceTask>, task: SourceTask | undefined,
  owner: string, session: string) {
  if (!task || task.owner !== owner || task.session !== session || task.phase !== 'done')
    return false
  const root = jobs.get(task.root)
  if (root?.phase !== 'done' || root.parent) return false
  let node = task
  const seen = new Set()
  while (node.parent) {
    if (seen.has(node.id)) return false
    seen.add(node.id)
    const parent = jobs.get(node.parent)
    const first = node.history[0]
    if (!parent || parent.root !== root.id || first?.type !== 'received' || !first.call)
      return false
    const replies = parent.history.filter(
      (e) => e.type === 'reply' && e.call === first.call && e.peer === node.owner,
    )
    if (replies.length !== 1 || replies[0]?.outcome === 'withheld') return false
    node = parent
  }
  return node.id === root.id
}
