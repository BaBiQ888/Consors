// Public compatibility exports and the single composition point for HTTP.
// Application code imports generation.mjs directly, never the HTTP stack.
import { createActions } from '../application/actions.mjs'
import { requestHandler } from './handler.mjs'

export { config } from '../providers/settings.mjs'
export { gatewayPage, publicSession } from './page.mjs'
export { httpListener } from './listener.mjs'
export { chosenModel, generate, providerInput } from '../application/generation.mjs'

export function createHandler(
  settings,
  html,
  transport = fetch,
  duty,
  cloud,
  harness,
  checkMarket,
) {
  const actions = createActions({
    settings,
    transport,
    duty,
    cloud,
    harness,
    verifyMarket: (command, signal) => marketCheck(command, signal, checkMarket),
  })
  return requestHandler(settings, html, actions, !!duty, !!cloud)
}

let checkingMarket = false
async function marketCheck(command, signal, checkMarket) {
  if (command?.op !== 'verify' || command?.approved !== true || Object.keys(command).length !== 2)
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
