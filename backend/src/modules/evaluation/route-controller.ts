import { createHash, randomBytes } from 'node:crypto'
import { config } from '../../providers/settings.ts'
import { routeFor, type Environment, type ProviderRoute } from '../../providers/model-routes.ts'
import type { Transport } from '../employees/model-ports.ts'
import { evaluateCommand } from './controller.ts'
import { officeCache } from './adapters/cache.ts'
import { compareEvidence } from './application/evidence.ts'
import type { Sample } from './domain/comparison.ts'

const invalid = () => Error('请核对路由、接收方、预算和场景授权。')
function integer(raw: string | undefined, min: number, max: number) {
  if (!raw || !/^[1-9]\d{0,5}$/.test(raw) || Number(raw) < min || Number(raw) > max) throw invalid()
  return Number(raw)
}
function options(argv: readonly string[]) {
  const flags = new Map<string, string>()
  for (const arg of argv) {
    const match = /^--([a-z-]+)=(.{1,512})$/.exec(arg)
    if (!match?.[1] || !match[2] || flags.has(match[1])) throw invalid()
    flags.set(match[1], match[2])
  }
  const mode = flags.get('mode')
  const privacy = flags.get('privacy')
  const cap = flags.get('max-usd')
  if ((privacy !== 'local' && privacy !== 'allow-remote') || !cap ||
      !/^(0|[1-9]\d{0,3})(\.\d{1,6})?$/.test(cap)) throw invalid()
  const maxMicros = Math.round(Number(cap) * 1e6)
  if (!maxMicros) throw invalid()
  const maxCalls = integer(flags.get('max-calls'), 1, 12)
  if (mode === 'compare') {
    const prefer = flags.get('prefer')
    const maxMs = integer(flags.get('max-ms'), 1, 120000)
    if (flags.size !== 6 || (prefer !== 'estimate' && prefer !== 'bill' && prefer !== 'latency'))
      throw invalid()
    return { mode, privacy, maxCalls, maxMicros, maxMs, prefer } as const
  }
  const model = flags.get('model')
  const destination = flags.get('send-to')
  const approval = flags.get('approve')
  const cache = flags.get('cache')
  const caseId = flags.get('case')
  const timeout = integer(flags.get('timeout-ms') ?? '60000', 1000, 120000)
  if (mode !== 'live' || !model || !destination || !approval ||
      (cache !== 'default' && cache !== 'scoped') || flags.size !== (flags.has('timeout-ms') ? 10 : 9) ||
      (caseId !== 'confirmed' && caseId !== 'missing' && caseId !== 'review')) throw invalid()
  return { mode, privacy, cap, maxCalls, model, destination, approval, cache, caseId, timeout } as const
}

function describe(route: ProviderRoute) {
  // The fingerprint detects configuration drift. It grants no access and
  // contains no credential-derived value. A live command also pins the key.
  const { endpoint, alias, model, prices, local } = route
  const routeId = createHash('sha256').update(JSON.stringify([alias, endpoint, model, prices, ...(route.protocol ? [route.protocol] : [])]))
    .digest('hex').slice(0, 32)
  return { alias, destination: new URL(endpoint).origin, routeId, local, prices,
    priced: !!prices && (local || prices.every(n => n > 0)) }
}

export async function routeCommand(
  argv: readonly string[], env: Environment, evidence = '', signal?: AbortSignal, send: Transport = fetch,
) {
  signal?.throwIfAborted()
  const settings = config(env)
  const routes = settings.models.map(alias => describe(routeFor(settings, alias)))
  if (!argv.length) return { mode: 'preview', routes, callsSent: 0 } as const
  const plan = options(argv)
  if (plan.mode === 'compare') return compareEvidence(evidence, routes.filter(r => r.priced), plan)
  const { model, destination, approval, cache, caseId, timeout, maxCalls, cap } = plan
  const route = routeFor(settings, model)
  const selected = describe(route)
  if (evidence || selected.routeId !== approval || selected.destination !== destination ||
      !selected.priced || (!route.local && plan.privacy === 'local')) throw invalid()

  if (cache === 'scoped' && route.protocol && route.protocol !== 'openai-chat') throw invalid()
  const meter = officeCache(cache)
  const startedAt = Date.now()
  const runId = randomBytes(16).toString('hex')
  try {
    const result = await evaluateCommand([
      '--mode=live', '--case=' + caseId, '--model=' + model, '--send-to=' + destination,
      '--max-calls=' + maxCalls, '--max-usd=' + cap, '--timeout-ms=' + timeout,
    ], env, signal, async (url, init) => {
      const current = routeFor(config(env), model)
      if (url !== route.endpoint || current.key !== route.key || describe(current).routeId !== approval)
        throw invalid()
      return send(url, init)
    }, meter.adapter)
    const row = 'reports' in result && result.reports?.[0]
    if (!row) throw invalid()
    const { phase, reasons, passed, calls, inputTokens, outputTokens, unknownUsage, estimatedMicros, durationMs } = row
    return {
      version: 1, suite: 'opening-v1', mode: 'live', runId, routeId: approval, cache, caseId,
      phase, reasons, passed, calls, inputTokens, outputTokens, unknownUsage, estimatedMicros, durationMs,
      startedAt, ...meter.observation(calls),
    } satisfies Sample
  } finally {
    meter.close()
  }
}
