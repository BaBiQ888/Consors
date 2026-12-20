import { useEffect, useMemo, useState } from 'react'
import { type MemoryLayer, validMemoryIndex } from '../../../../shared/contracts/memory'
import { callHarness } from '../../platform/application/workspace'

type Member = { owner: string; session: string }
type Grant = Member & { revision: string }
type Item = Grant & { titles: string[]; layers?: MemoryLayer[] }
type Query = {
  company: string
  draftKey: string
  scope: string
  members: Member[]
  enabled: boolean
  cycle: number
  optIn?: boolean
}
type Result = {
  request: object
  items: Item[]
  error?: string
}

const memberKey = ({ owner, session }: Member) => JSON.stringify([owner, session])

// The roster is rebuilt on each keystroke. Key requests by its actual contents
// and use a fresh identity even when the user switches from A to B and back.
export function useMemoryIndex({ company, draftKey, scope, members, enabled, cycle, optIn = false }: Query) {
  const [attempt, retry] = useState(0)
  const [result, show] = useState<Result>()
  const [selection, select] = useState<{ scope: object; keys: Set<string> }>()
  const [bypass, setBypass] = useState<object>()
  const roster = JSON.stringify(members.map(({ owner, session }) => ({ owner, session })))
  const draft = useMemo(() => ({ company, draftKey }), [company, draftKey])
  const request = useMemo(
    () => ({ company: draft.company, members: JSON.parse(roster) as Member[] }),
    [draft, scope, roster, enabled, cycle, attempt],
  )
  const active = enabled && request.members.length > 0
  const skipped = bypass === draft
  useEffect(() => {
    show(undefined)
    if (!active || skipped) return
    const ctrl = new AbortController()
    const fail = (error: string) => show({ request, items: [], error })
    const timer = window.setTimeout(() => {
      ctrl.abort()
      fail('读取长期记忆目录超时。')
    }, 10000)
    async function read() {
      try {
        const data = await callHarness(
          request.company,
          { op: 'memoryIndex', members: request.members },
          ctrl.signal,
        )
        if (ctrl.signal.aborted) return
        if (!validMemoryIndex(data, request.members))
          return fail('长期记忆目录与当前会话不匹配。')
        show({ request, items: data.items })
      } catch {
        if (!ctrl.signal.aborted) fail('无法读取长期记忆目录，请核对本机服务版本和连接。')
      } finally {
        window.clearTimeout(timer)
      }
    }
    void read()
    return () => {
      ctrl.abort()
      window.clearTimeout(timer)
    }
  }, [active, request, skipped])

  // Never expose an obsolete selection for even one render while the effect
  // is being replaced. A failed lookup requires an explicit opt-out.
  const current = active && !skipped && result?.request === request ? result : undefined
  // The desk retains exclusions for its draft. At a source entry a fresh
  // directory (including a retry) always requires a new explicit selection.
  const selectionScope = optIn ? request : draft
  const selected = selection?.scope === selectionScope ? selection.keys : undefined
  const items = current?.items.filter((item) => item.titles.length > 0) ?? []
  const grants: Grant[] = items
    .filter((item) => !!selected?.has(memberKey(item)) === optIn)
    .map(({ owner, session, revision }) => ({ owner, session, revision }))
  const issue = !active || skipped
    ? ''
    : !current
      ? '正在核对长期记忆目录…'
      : current.error ?? ''
  return {
    active,
    optIn,
    items,
    grants,
    issue,
    failed: !!current?.error,
    skipped,
    refresh() {
      setBypass(undefined)
      retry((n) => n + 1)
    },
    skip: () => {
      if (current?.error) setBypass(draft)
    },
    enable(owner: string, checked: boolean) {
      const item = items.find((entry) => entry.owner === owner)
      if (!item) return
      const keys = new Set(selected)
      if (checked === optIn) keys.add(memberKey(item))
      else keys.delete(memberKey(item))
      select({ scope: selectionScope, keys })
    },
  }
}
