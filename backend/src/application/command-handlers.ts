import { record } from '../../../shared/contracts/agent-runtime.ts'
import type { Actions, ActionSet, GatewayDependencies } from './gateway-ports.ts'
import { openWorkAction } from './open-work.ts'
import { deviceWorkGateway } from './device-work.ts'
import { runtimeCommands } from '../modules/runtime/commands.ts'

// Assemble only operations the process actually owns. A cloud-only instance
// never loads the local plug-ins even when passed a duty object by mistake.
interface Adapters {
  directGenerator(settings: GatewayDependencies['settings'], transport: typeof fetch): {
    run: NonNullable<Actions['generate']>
    isBusy(): boolean
  }
  localTools(transport: typeof fetch): Actions
}

export function bindActions(
  { settings, transport, duty, cloud, harness, modelConnections, verifyMarket }: GatewayDependencies,
  { directGenerator, localTools }: Adapters,
): ActionSet {
  const handlers: Actions = {}
  const devices = cloud && deviceWorkGateway(cloud, settings.cloudOnly || !duty ? undefined : harness)
  if (cloud && devices) {
    handlers.cloud = devices.cloud
    if (typeof cloud.worker === 'function') handlers.worker = (data) => cloud.worker(data)
    if (typeof cloud.webhook === 'function')
      handlers.webhook = async (data) => {
        if (!record(data) || !Buffer.isBuffer(data.raw) || typeof data.signature !== 'string')
          throw Error('请核对支付回调。')
        const { raw, signature } = data
        await cloud.webhook(raw, signature)
        return { ok: true }
      }
  }
  if (settings.cloudOnly) return { handlers }
  if (!duty) {
    const direct = directGenerator(settings, transport)
    handlers.generate = direct.run
    return { handlers, generating: direct.isBusy }
  }
  if (modelConnections) handlers.modelConnections = modelConnections
  const apps = settings.openApps
  if (apps && typeof harness?.openWork === 'function')
    handlers.openApps = (data, signal, grant) => apps.run(harness, data, signal, grant)
  if (settings.openWork && typeof harness?.openWork === 'function')
    handlers.openWork = openWorkAction(settings.openWork, harness)
  Object.assign(handlers, runtimeCommands(duty, devices?.local ?? harness, settings.runtimeEntries),
    localTools(transport), { market: verifyMarket })
  return { handlers }
}
