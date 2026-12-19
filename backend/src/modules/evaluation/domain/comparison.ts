import type { CaseId, Observation } from './types.ts'

export type CacheMode = 'default' | 'scoped'
export type Privacy = 'local' | 'allow-remote'
export interface Candidate {
  routeId: string
  local: boolean
}
export interface Limits {
  privacy: Privacy
  maxCalls: number
  maxMicros: number
  maxMs: number
  prefer: 'estimate' | 'bill' | 'latency'
}
export interface Sample {
  version: 1
  suite: 'opening-v1'
  mode: 'live'
  runId: string
  routeId: string
  cache: CacheMode
  caseId: CaseId
  phase: Observation['phase']
  reasons: string[]
  passed: boolean
  calls: number
  inputTokens: number
  outputTokens: number
  unknownUsage: number
  cachedTokens: number
  cacheHits: number
  cacheUnknown: number
  estimatedMicros: number | null
  durationMs: number
  startedAt: number
}
export interface Bill {
  runId: string
  routeId: string
  actualMicros: number
}

function sum(values: readonly (number | null)[]) {
  if (values.includes(null)) return null
  const total = values.reduce<number>((n, v) => n + (v ?? 0), 0)
  if (!Number.isSafeInteger(total)) throw Error('对照样本计量超限。')
  return total
}

function rank(samples: Sample[], candidate: Candidate | undefined, bills: Map<string, number>, limits: Limits) {
  const first = samples[0]
  if (!first) throw Error('缺少样本。')
  const rejected = new Set<string>()
  if (!candidate) rejected.add('ROUTE_CHANGED')
  else if (!candidate.local && limits.privacy === 'local') rejected.add('PRIVACY')
  for (const sample of samples) {
    const actual = bills.get(sample.runId)
    if (!sample.passed) rejected.add('QUALITY')
    if (sample.durationMs > limits.maxMs) rejected.add('LATENCY')
    if (!sample.calls || sample.unknownUsage || sample.estimatedMicros === null)
      rejected.add('UNVERIFIED_USAGE')
    if (sample.calls > limits.maxCalls || (sample.estimatedMicros ?? 0) > limits.maxMicros ||
        (actual !== undefined && actual > limits.maxMicros)) rejected.add('BUDGET')
    if (limits.prefer === 'bill' && actual === undefined) rejected.add('BILL_MISSING')
  }
  const estimatedMicros = sum(samples.map(s => s.estimatedMicros))
  const actualMicros = sum(samples.map(s => bills.get(s.runId) ?? null))
  return {
    routeId: first.routeId, cache: first.cache,
    total: samples.length, passed: samples.filter(s => s.passed).length,
    calls: sum(samples.map(s => s.calls)), inputTokens: sum(samples.map(s => s.inputTokens)),
    outputTokens: sum(samples.map(s => s.outputTokens)), unknownUsage: sum(samples.map(s => s.unknownUsage)),
    cacheHits: sum(samples.map(s => s.cacheHits)), cacheUnknown: sum(samples.map(s => s.cacheUnknown)),
    cachedTokens: sum(samples.map(s => s.cachedTokens)),
    estimatedMicros, actualMicros, billsProvided: samples.filter(s => bills.has(s.runId)).length,
    differenceMicros: actualMicros === null || estimatedMicros === null ? null : actualMicros - estimatedMicros,
    durationMs: sum(samples.map(s => s.durationMs)), rejected: [...rejected],
  }
}

// Compare paired samples. A missing case, duplicate or an unmatched invoice
// cannot silently skew the ranking. Money and latency limits are per case.
export function compare(samples: Sample[], invoices: Bill[], candidates: Candidate[], limits: Limits) {
  const groups = new Map<string, Sample[]>()
  const runs = new Map<string, string>()
  for (const sample of samples) {
    const key = sample.routeId + '/' + sample.cache
    const group = groups.get(key) ?? []
    if (runs.has(sample.runId) || group.some(s => s.caseId === sample.caseId))
      throw Error('重复的运行或场景。')
    runs.set(sample.runId, sample.routeId)
    group.push(sample)
    groups.set(key, group)
  }
  const bills = new Map<string, number>()
  for (const bill of invoices) {
    if (bills.has(bill.runId) || runs.get(bill.runId) !== bill.routeId) throw Error('账单关联无效。')
    bills.set(bill.runId, bill.actualMicros)
  }
  const cases = [...new Set(samples.map(s => s.caseId))].sort()
  if (groups.size < 2 || [...groups.values()].some(group => group.length !== cases.length))
    throw Error('请使用相同场景集。')
  const rows = [...groups.values()].map(group =>
    rank(group, candidates.find(c => c.routeId === group[0]?.routeId), bills, limits))
  const field = limits.prefer === 'estimate' ? 'estimatedMicros' :
    limits.prefer === 'bill' ? 'actualMicros' : 'durationMs'
  const winner = rows.filter(row => !row.rejected.length).sort((a, b) =>
    (a[field] ?? Infinity) - (b[field] ?? Infinity) ||
    (a.durationMs ?? Infinity) - (b.durationMs ?? Infinity) ||
    a.routeId.localeCompare(b.routeId) || a.cache.localeCompare(b.cache))[0]
  return {
    mode: 'compare', suite: 'opening-v1', cases, rows, prefer: limits.prefer,
    recommended: winner ? { routeId: winner.routeId, cache: winner.cache } : null,
    billingSource: 'operator', callsSent: 0,
  } as const
}
