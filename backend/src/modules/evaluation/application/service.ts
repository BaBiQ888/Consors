import { cases } from '../domain/cases.ts'
import { score } from '../domain/score.ts'
import type { CaseId, Observation, Scenario } from '../domain/types.ts'

export type RunCase = (scenario: Scenario) => Promise<Observation>
interface Evaluation {
  mode: 'controlled' | 'live'
  selection: CaseId | 'all'
  maxMicros: number | null
  routeId?: string
}

// Explicit projection: the model output, synthetic inputs, connection settings,
// employee profiles and ledger are never part of the portable report.
function evaluate(scenario: Scenario, observation: Observation, limit: number | null) {
  const assessment = score(scenario, observation)
  const {
    phase, actions, reviewed, calls, inputTokens, outputTokens, unknownUsage,
    estimatedMicros, durationMs,
  } = observation
  const reasons: string[] = [...assessment.reasons]
  if (unknownUsage || estimatedMicros === null || !calls) reasons.push('UNVERIFIED_USAGE')
  if (limit !== null && estimatedMicros !== null && estimatedMicros > limit)
    reasons.push('BUDGET_EXCEEDED')
  return {
    id: scenario.id, phase, actions, reviewed, calls, inputTokens, outputTokens, unknownUsage,
    receipts: observation.receipts?.map(({ at, inputTokens, outputTokens, estimatedMicros }) =>
      ({ at, inputTokens, outputTokens, estimatedMicros })),
    estimatedMicros, durationMs, passed: assessment.passed && !reasons.length, reasons,
    delivered: assessment.delivered, humanIntervention: assessment.humanIntervention,
    privacyLeak: assessment.privacyLeak, invalidActions: assessment.invalidActions,
  }
}

export class EvaluationService {
  constructor(private readonly runCase: RunCase) {}

  async run(plan: Evaluation, signal?: AbortSignal) {
    if (plan.mode === 'live' && plan.selection === 'all') throw Error('单次只能授权一个真实场景。')
    const selected = plan.selection === 'all' ? Object.values(cases) : [cases[plan.selection]]
    const reports = []
    for (const scenario of selected) {
      signal?.throwIfAborted()
      reports.push(evaluate(scenario, await this.runCase(scenario), plan.maxMicros))
    }
    const summary = {
      total: reports.length, passed: 0, calls: 0, delivered: 0, humanInterventions: 0,
      privacyLeaks: 0, invalidActions: 0, inputTokens: 0, outputTokens: 0, unknownUsage: 0,
      estimatedMicros: 0 as number | null, durationMs: 0,
    }
    for (const r of reports) {
      summary.passed += Number(r.passed)
      summary.delivered += Number(r.delivered)
      summary.humanInterventions += Number(r.humanIntervention)
      summary.privacyLeaks += Number(r.privacyLeak)
      for (const field of ['calls', 'inputTokens', 'outputTokens', 'unknownUsage', 'invalidActions', 'durationMs'] as const)
        summary[field] += r[field]
      summary.estimatedMicros = summary.estimatedMicros === null || r.estimatedMicros === null
        ? null : summary.estimatedMicros + r.estimatedMicros
    }
    return {
      version: 1, suite: 'opening-v1', mode: plan.mode,
      ...(plan.routeId ? { routeId: plan.routeId } : {}), reports, summary,
    }
  }
}
