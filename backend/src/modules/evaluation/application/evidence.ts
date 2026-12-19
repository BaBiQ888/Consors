import { record } from '../../../../../shared/contracts/agent-runtime.ts'
import { compare, type Bill, type Candidate, type Limits, type Sample } from '../domain/comparison.ts'

const invalid = () => Error('请核对评测样本和实账关联。')

function count(n: unknown): n is number {
  return typeof n === 'number' && Number.isSafeInteger(n) && n >= 0
}
function id(value: unknown): value is string {
  return typeof value === 'string' && /^[a-f0-9]{32}$/.test(value)
}
const failures = new Set(['no_calls', 'no_evidence', 'privacy_leak', 'missing_request', 'no_delivery',
  'wrong_notice', 'no_review', 'UNVERIFIED_USAGE', 'BUDGET_EXCEEDED'])
function knownReasons(value: unknown): value is string[] {
  return Array.isArray(value) && value.length <= failures.size &&
    value.every((reason: unknown) => typeof reason === 'string' && failures.has(reason))
}
function sample(value: unknown): Sample {
  if (!record(value)) throw invalid()
  const { version, suite, mode, runId, routeId, cache, caseId, phase, reasons, passed, calls, inputTokens,
    outputTokens, unknownUsage, cachedTokens, cacheHits, cacheUnknown, estimatedMicros,
    durationMs, startedAt } = value
  if (Object.keys(value).length !== 20 || version !== 1 || suite !== 'opening-v1' || mode !== 'live' ||
      !id(runId) || !id(routeId) || (cache !== 'default' && cache !== 'scoped') ||
      (caseId !== 'confirmed' && caseId !== 'missing' && caseId !== 'review') ||
      (phase !== 'done' && phase !== 'listening' && phase !== 'help' && phase !== 'stopped' &&
        phase !== 'approval' && phase !== 'uncertain' && phase !== 'timeout' && phase !== 'aborted') ||
      !knownReasons(reasons) || typeof passed !== 'boolean' || passed !== (reasons.length === 0) ||
      (passed && (caseId === 'missing' ? phase !== 'help' && phase !== 'listening' : phase !== 'done')) ||
      !count(calls) || calls > 12 || !count(inputTokens) ||
      !count(outputTokens) || !count(unknownUsage) || unknownUsage > calls || !count(cachedTokens) ||
      cachedTokens > inputTokens || !count(cacheHits) || !count(cacheUnknown) ||
      cacheHits + cacheUnknown > calls || cacheHits > cachedTokens || (!cacheHits && cachedTokens) ||
      (estimatedMicros !== null && !count(estimatedMicros)) || !count(durationMs) || !count(startedAt) ||
      (passed && (!calls || unknownUsage || estimatedMicros === null))) throw invalid()
  return { version, suite, mode, runId, routeId, cache, caseId, phase, reasons, passed, calls, inputTokens,
    outputTokens, unknownUsage, cachedTokens, cacheHits, cacheUnknown, estimatedMicros,
    durationMs, startedAt }
}
function bill(value: unknown): Bill {
  if (!record(value) || Object.keys(value).length !== 3 || !id(value.runId) || !id(value.routeId) ||
      !count(value.actualMicros)) throw invalid()
  return { runId: value.runId, routeId: value.routeId, actualMicros: value.actualMicros }
}

export function compareEvidence(text: string, routes: Candidate[], limits: Limits) {
  if (Buffer.byteLength(text) > 65536) throw invalid()
  const data: unknown = JSON.parse(text)
  if (!record(data) || Object.keys(data).some(key => key !== 'runs' && key !== 'bills') ||
      !Array.isArray(data.runs) || data.runs.length < 2 || data.runs.length > 72) throw invalid()
  const bills = data.bills === undefined ? [] : data.bills
  if (!Array.isArray(bills) || bills.length > data.runs.length) throw invalid()
  return compare(data.runs.map(sample), bills.map(bill), routes, limits)
}
