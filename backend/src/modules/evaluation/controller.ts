import { createHash } from 'node:crypto'
import { config } from '../../providers/settings.ts'
import { routeFor, type Environment } from '../../providers/model-routes.ts'
import type { DecisionModelAdapter, Transport } from '../employees/model-ports.ts'
import { controlled } from './adapters/controlled.ts'
import { runOffice } from './adapters/office.ts'
import { EvaluationService } from './application/service.ts'
import { cases } from './domain/cases.ts'

const invalid = () => Error('请核对评测模式、单项场景、模型别名、接收方、调用次数和费用上限。')
function integer(raw: string | undefined, min: number, max: number) {
  if (!raw || !/^[1-9]\d{0,5}$/.test(raw) || Number(raw) < min || Number(raw) > max)
    throw invalid()
  return Number(raw)
}

function options(argv: readonly string[]) {
  const flags = new Map<string, string>()
  for (const arg of argv) {
    const match = /^--(mode|case|model|send-to|max-calls|max-usd|timeout-ms)=(.{1,512})$/.exec(arg)
    if (!match?.[1] || !match[2] || flags.has(match[1])) throw invalid()
    flags.set(match[1], match[2])
  }
  const mode = flags.get('mode')
  const selection = flags.get('case')
  if (selection !== 'confirmed' && selection !== 'missing' && selection !== 'review' && selection !== 'all')
    throw invalid()
  const timeoutMs = integer(flags.get('timeout-ms') ?? '60000', 1000, 120000)
  if (mode === 'controlled' && flags.size === (flags.has('timeout-ms') ? 3 : 2))
    return { mode, selection, timeoutMs, maxCalls: 8, maxMicros: null } as const
  const model = flags.get('model')
  const origin = flags.get('send-to')
  const cap = flags.get('max-usd')
  if (mode !== 'live' || selection === 'all' || !model || !origin || !cap ||
    !/^(0|[1-9]\d{0,3})(\.\d{1,6})?$/.test(cap)) throw invalid()
  const maxMicros = Math.round(Number(cap) * 1e6)
  if (!maxMicros) throw invalid()
  return { mode, selection, model, origin, timeoutMs, maxMicros,
    maxCalls: integer(flags.get('max-calls'), 1, 12) } as const
}

// The transport is injected for contract tests. CLI live mode always uses the
// platform fetch implementation. No live setting can enable a dry run to send.
export async function evaluateCommand(
  argv: readonly string[], env: Environment, signal?: AbortSignal, send: Transport = fetch,
  modelAdapter?: DecisionModelAdapter,
) {
  if (argv.length === 0) {
    return { version: 1, mode: 'dry-run', configured: !!env.CONSORS_MODEL?.trim(),
      cases: Object.keys(cases), calls: 0 }
  }
  const plan = options(argv)
  const { mode, selection, timeoutMs, maxCalls, maxMicros } = plan
  const settings = mode === 'live' ? config(env) : config({
    CONSORS_MODEL: 'controlled', CONSORS_INPUT_PER_MILLION: '1', CONSORS_OUTPUT_PER_MILLION: '2',
  })
  let routeId: string | undefined
  let transport = controlled
  if (plan.mode === 'live') {
    const route = routeFor(settings, plan.model)
    if (new URL(route.endpoint).origin !== plan.origin || !route.prices ||
      (!route.local && route.prices.some((price) => price <= 0))) throw invalid()
    // Pin the selected alias, prices and destination even for the reviewer.
    settings.model = plan.model
    settings.models = [plan.model]
    settings.routes = [route]
    settings.endpoint = route.endpoint
    settings.protocol = route.protocol === 'openai-chat' ? undefined : route.protocol
    settings.prices = route.prices
    settings.key = route.key
    settings.local = route.local
    routeId = createHash('sha256').update(JSON.stringify([route.endpoint, route.model, ...(route.protocol ? [route.protocol] : [])])).digest('hex').slice(0, 16)
    let sent = 0
    transport = async (url, init) => {
      signal?.throwIfAborted()
      if (url !== route.endpoint || init.redirect !== 'error' || ++sent > maxCalls) throw invalid()
      return send(url, init)
    }
  }
  const service = new EvaluationService((scenario) =>
    runOffice({ scenario, settings, transport, modelAdapter, maxCalls, maxMicros, timeoutMs, signal }))
  return service.run({ mode, selection, maxMicros, routeId }, signal)
}
