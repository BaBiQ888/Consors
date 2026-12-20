import { record } from '../../../shared/contracts/agent-runtime.ts'
import type { CommandService } from '../modules/runtime/commands.ts'
import type { GatewaySettings, CloudService, Harness, Handler } from '../application/gateway-ports.ts'
import { createActions } from '../actions.ts'
import { requestHandler } from './handler.ts'

type VerifyMarket = (options: { signal: AbortSignal }) => Promise<unknown>
// Public compatibility exports and the single composition point for HTTP.
// Application code receives a generation port, never the HTTP stack.

export { config } from '../providers/settings.ts'
export { gatewayPage, publicSession } from './page.ts'
export { httpListener } from './listener.ts'
export { generate } from '../generation.ts'
export { chosenModel, providerInput } from '../application/generation-policy.ts'

export function createHandler(
  settings: GatewaySettings,
  html: string | null,
  transport = fetch,
  duty?: CommandService,
  cloud?: CloudService,
  harness?: Harness,
  checkMarket?: VerifyMarket,
  modelConnections?: Handler,
) {
  const actions = createActions({
    settings,
    transport,
    duty,
    cloud,
    harness,
    modelConnections,
    verifyMarket: (command, signal) => marketCheck(command, signal, checkMarket),
  })
  return requestHandler(settings, html, actions, !!duty, !!cloud)
}

let checkingMarket = false
async function marketCheck(command: unknown, signal: AbortSignal, checkMarket?: VerifyMarket) {
  if (!record(command) || command.op !== 'verify' || command?.approved !== true || Object.keys(command).length !== 2)
    throw Error('请先授权运行临时市集验收。')
  if (checkingMarket) throw Error('本机正在验收，请稍后再试。')
  checkingMarket = true
  try {
    if (!checkMarket) throw Error('市集演练未启用')
    return await checkMarket({ signal })
  } catch {
    throw Error('市集验收未通过，请运行验收市集命令查看失败步骤。')
  } finally {
    checkingMarket = false
  }
}
