// Only short, reviewed summaries are reusable. One title corresponds to
// one stable slot within a revision. Keep limits in UTF-16 units on both ends.
export const memoryLimit = 8
export const isMemoryToken = (value: unknown): value is string => typeof value === 'string' && /^[a-f0-9]{32}$/.test(value)
const line = (value: unknown, limit: number): value is string =>
  typeof value === 'string' &&
  value.length > 0 &&
  value.length <= limit &&
  value === value.trim() &&
  !/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}\ufffd]/u.test(value)

export const isMemoryTitle = (value: unknown): value is string => line(value, 32)
export const isMemoryText = (value: unknown): value is string => line(value, 480)
export const memoryTitleKey = (value: string) => value.normalize('NFKC').trim().toLowerCase()
const code = (value: unknown): value is string => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(value)
const exact = (v: unknown, keys: string[]): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v) &&
  Object.keys(v).length === keys.length && keys.every((k) => Object.hasOwn(v, k))
const same = (item: Record<string, unknown>, owner: unknown, session: unknown) =>
  code(owner) && code(session) && item.owner === owner && item.session === session &&
  isMemoryToken(item.revision)

function validTitles(titles: unknown) {
  return Array.isArray(titles) && titles.length <= memoryLimit &&
    titles.every(isMemoryTitle) && new Set(titles.map(memoryTitleKey)).size === titles.length
}

// Reject a reordered, partial or over-broad response before displaying it.
export function validMemoryIndex(value: unknown, members: readonly {owner: string; session: string}[]) {
  return !!(
    exact(value, ['items']) && Array.isArray(value.items) &&
    Array.isArray(members) && members.length <= 8 && value.items.length === members.length &&
    value.items.every((item, i) =>
      exact(item, ['owner', 'session', 'revision', 'titles']) &&
      same(item, members[i]?.owner, members[i]?.session) && validTitles(item.titles)) &&
    new Set(value.items.map((item) => item.owner)).size === value.items.length
  )
}

export function validMemoryList(value: unknown, owner: string, session: string) {
  if (!exact(value, ['owner', 'session', 'revision', 'entries']) || !same(value, owner, session))
    return false
  const { entries } = value
  return (
    Array.isArray(entries) && entries.length <= memoryLimit &&
    entries.every((entry) =>
      exact(entry, ['id', 'title', 'text', 'updated', ...(entry?.source === undefined ? [] : ['source'])]) &&
      isMemoryToken(entry.id) && isMemoryText(entry.text) &&
      typeof entry.updated === 'number' && Number.isSafeInteger(entry.updated) && entry.updated >= 0 &&
      (entry.source === undefined || code(entry.source))) &&
    new Set(entries.map((entry) => entry.id)).size === entries.length &&
    validTitles(entries.map((entry) => entry.title))
  )
}
