import type { CloudService, Harness, GatewaySettings, Handler } from '../application/gateway-ports.ts'
import type { CommandService } from '../modules/runtime/commands.ts'
import { createHandler } from '../http/gateway.ts'

// Keep the optional smoke workflow out of the HTTP and business layers.
export function localHandler(settings: GatewaySettings, html: string | null, transport: typeof fetch,
  duty?: CommandService, cloud?: CloudService, harness?: Harness, connections?: Handler) {
  const verify = async (options: {signal: AbortSignal}) =>
    (await import('../../../scripts/check-market.mjs')).checkMarket(options)
  return createHandler(settings, html, transport, duty, cloud, harness, verify, connections)
}
