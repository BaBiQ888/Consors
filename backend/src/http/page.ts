import type { GatewaySettings } from '../application/gateway-ports.ts'
import { runtimeSources } from '../../../shared/contracts/agent-runtime.ts'
import { renderPage } from '../../../shared/contracts/session.ts'
import { publicRoutes } from '../providers/model-routes.ts'

// A synchronization host cannot advertise local tools even if accidentally
// started with a local provider or a duty service in its configuration.
export function publicSession(settings: GatewaySettings, duty = false, cloud = false, runtime = false, entries = runtime) {
  const local = !settings.cloudOnly
  // A mixed installation must not pass the M31 station health check by
  // hiding the local flags and presenting a normal station credential.
  const mixed = !local && (duty || settings.model || settings.localAdapters)
  return {
    token: mixed ? '' : settings.token,
    model: local ? settings.model : '',
    models: local ? [...settings.models] : [],
    routes: local ? publicRoutes(settings) : [],
    destination: !mixed && settings.endpoint ? new URL(settings.endpoint).origin : '',
    localAdapters: !!(local && duty && settings.localAdapters),
    cloud: !!cloud && !mixed,
    duty: !!(local && duty),
    ...(local && duty && entries ? { entryWork: 1, entryFeedback: 1 } : {}),
    ...(local && duty && runtime ? { agentRuntime: settings.runtimeEntries ?? runtimeSources } : {}),
  }
}

export function gatewayPage(html: string, settings: GatewaySettings, duty = false, cloud = false, runtime = false, entries = runtime) {
  return renderPage(html, publicSession(settings, duty, cloud, runtime, entries))
}
