import { entryDigest, readEntry, type EntryItem } from './entryClient'

// Use the same source binding as the private EntryWork surface. A delivery
// token alone must never authorize another employee, project or stale role.
export async function chatDeliveries(
  company: string,
  owner: string,
  versionKey: string,
  signal: AbortSignal,
  selected?: EntryItem,
) {
  if (!versionKey) return []
  const origin = { kind: 'private' as const, id: owner }
  const scope = JSON.stringify([company, origin.kind, owner, undefined])
  const [version, page] = await Promise.all([
    entryDigest(JSON.stringify([scope, versionKey])),
    readEntry(company, origin, { signal, id: selected?.id }),
  ])
  signal.throwIfAborted()
  return page.items.filter((item) =>
    item.owner === owner && item.origin.version === version &&
    item.phase === 'done' && !item.truncated && item.review?.decision !== 'returned' &&
    !!item.deliveryVersion &&
    (!selected || (
      selected.owner === owner && selected.origin.kind === 'private' &&
      selected.origin.id === owner && selected.origin.version === version &&
      selected.deliveryVersion === item.deliveryVersion && selected.result === item.result
    )),
  )
}
