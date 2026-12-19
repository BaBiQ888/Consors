// A diagnostic trail is neither a source of authority nor an execution queue.
// Only the caller's fixed step names / categories go here. Never save payloads.
import { uid } from '../../../../shared/domain/office/journal'

export type TraceEvent = {
  id: string
  run: string
  module:
    | 43
    | 44
    | 45
    | 46
    | 48
    | 49
    | 50
    | 51
    | 52
    | 53
    | 54
    | 55
    | 56
    | 57
    | 58
    | 59
    | 60
    | 61
    | 62
    | 63
    | 64
    | 65
    | 66
    | 67
  step: string
  status: 'running' | 'done' | 'failed' | 'stopped' | 'blocked' | 'skipped'
  start: number
  end?: number
  owner?: string
  code?: string
  parent?: string
}
type EventInput = Omit<TraceEvent, 'id'> & { id?: string }
const prefix = 'consors:trace:v1:'
const capacity = 500
const maxSize = capacity * 1024
const temporary = new Map<string, TraceEvent[]>()
const identifier = (s: unknown): s is string =>
  typeof s === 'string' && /^[a-zA-Z0-9_.:-]{1,128}$/.test(s)
const label = (s: unknown): s is string =>
  typeof s === 'string' &&
  s.length <= 56 &&
  !!s.trim() &&
  !/[\x00-\x1f\x7f<>@=\/\\\u202a-\u202e\u2066-\u2069]|bearer\s|(?:sk-|ghp_|github_pat_)[a-z0-9]{5}/iu.test(
    s,
  )
const timestamp = (n: unknown): n is number =>
  typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 && n <= 8640000000000000
function sanitize(value: unknown): TraceEvent | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return
  const { id, run, module, step, status, start, end, owner, code, parent } = value as TraceEvent
  if (
    !identifier(id) ||
    !identifier(run) ||
    ![
      43, 44, 45, 46, 48, 49, 50, 51, 52, 53, 54, 55, 56, 57, 58, 59, 60, 61, 62, 63, 64, 65, 66,
      67,
    ].includes(module) ||
    !timestamp(start) ||
    !['running', 'done', 'failed', 'stopped', 'blocked', 'skipped'].includes(status) ||
    !label(step) ||
    (end !== undefined && (!timestamp(end) || end < start)) ||
    (status === 'running' && end !== undefined)
  )
    return
  return {
    id,
    run,
    module,
    step,
    status,
    start,
    ...(end !== undefined ? { end } : {}),
    ...(identifier(parent) && parent !== run ? { parent } : {}),
    ...(identifier(owner) ? { owner } : {}),
    ...(label(code) ? { code } : {}),
  }
}

function load(company: string): TraceEvent[] {
  const cached = temporary.get(company)
  if (cached) return cached
  let raw
  try {
    raw = localStorage.getItem(prefix + company)
  } catch {
    temporary.set(company, [])
    return []
  }
  if (!raw || raw.length > maxSize) return []
  try {
    const rows = JSON.parse(raw)
    if (!Array.isArray(rows)) return []
    const result = new Map<string, TraceEvent>()
    for (const row of rows.slice(-capacity)) {
      const safe = sanitize(row)
      if (safe) result.set(safe.id, safe)
    }
    return Array.from(result.values())
  } catch {
    return []
  }
}
export function readTrace(company: string) {
  return identifier(company) ? load(company).map((row) => ({ ...row })) : []
}
export function tracePersistent(company: string) {
  return !temporary.has(company)
}
function notify() {
  if (typeof window !== 'undefined') window.dispatchEvent(new window.Event('consors:trace'))
}
if (typeof window !== 'undefined')
  window.addEventListener('storage', (event) => {
    if (!event.key || event.key.startsWith(prefix)) notify()
  })
// Links are only allowed between two real runs of the same local company.
// One edge applies to every event in the downstream run, even after a retry.
const parents = new Map<string, Map<string, string>>()
export function linkTrace(company: string, run: string, parent?: string) {
  if (!identifier(company) || !identifier(run) || !identifier(parent) || parent === run) return
  const rows = load(company)
  if (!rows.some((e) => e.run === parent) || rows.some((e) => e.run === run)) return
  const links = parents.get(company) ?? new Map<string, string>()
  if (links.size >= capacity) links.delete(links.keys().next().value!)
  links.set(run, parent)
  parents.set(company, links)
}
export function relatedRuns(events: TraceEvent[], run: string): Set<string> {
  const links = new Map<string, Set<string>>()
  const ids = new Set(events.map((x) => x.run))
  const add = (from: string, to: string) => {
    if (!links.has(from)) links.set(from, new Set())
    links.get(from)!.add(to)
  }
  for (const event of events)
    if (event.parent && ids.has(event.parent)) {
      add(event.run, event.parent)
      add(event.parent, event.run)
    }
  const result = new Set([run])
  for (const id of result) for (const next of links.get(id) ?? []) result.add(next)
  return result
}
export function clearTrace(company: string) {
  parents.delete(company)
  if (!identifier(company)) return
  try {
    localStorage.removeItem(prefix + company)
    temporary.delete(company)
  } catch {
    temporary.set(company, [])
  }
  notify()
}
export function trace(company: string, input: EventInput) {
  const id = input.id ?? uid()
  const row = sanitize({ ...input, id, parent: parents.get(company)?.get(input.run) })
  if (!identifier(company) || !row) return ''
  const current = load(company)
  const old = current.find((item) => item.id === id)
  if (old && (old.run !== row.run || old.module !== row.module || old.status !== 'running'))
    return ''
  const rows = current.filter((event) => event.id !== id).slice(1 - capacity)
  rows.push(row)
  try {
    localStorage.setItem(prefix + company, JSON.stringify(rows))
    temporary.delete(company)
  } catch {
    temporary.set(company, rows)
  }
  notify()
  return id
}
