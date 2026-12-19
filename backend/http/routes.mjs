import { commandLimits } from '../../shared/contracts/agent-runtime.mjs'
import { api, stationPaths, localPaths } from '../../shared/contracts/api.mjs'

const KiB = 1024
const MiB = 1024 * KiB
const standard = 160000

// Keep byte budgets attached to the same identity policy for both transports.
// Machine endpoints do not accept browser credentials.
const definitions = new Map([
  [api.generate, { limit: standard, audience: 'page' }],
  [api.duty, { limit: commandLimits.duty, audience: 'page' }],
  [api.agentRuntime, { limit: commandLimits.harness + 128, audience: 'page' }],
  [api.tools, { limit: standard, audience: 'page', fallback: '工具执行失败' }],
  [api.browser, { limit: standard, audience: 'page', fallback: '连接失败，请检查本机设置' }],
  [api.apps, { limit: standard, audience: 'page', fallback: '连接失败，请检查本机设置' }],
  [
    api.embeddings,
    { limit: standard, audience: 'page', fallback: '向量服务不可用，请改用本地检索。' },
  ],
  [api.runtime, { limit: standard, audience: 'page', fallback: '程序未完成，请检查运行环境。' }],
  [api.recipe, { limit: standard, audience: 'page', fallback: '程序未完成，请检查运行环境。' }],
  [api.openWork, { limit: 64 * KiB, audience: 'openWork' }],
  [api.harness, { limit: commandLimits.harness, audience: 'page' }],
  [api.desktop, { limit: 2 * MiB, audience: 'page' }],
  [api.market, { limit: KiB, audience: 'page' }],
  [api.dynamic, { limit: 512 * KiB, audience: 'page' }],
  [api.workspace, { limit: 512 * KiB, audience: 'page' }],
  [api.cloud, { limit: 17 * MiB, audience: 'page' }],
  [api.worker, { limit: 256 * KiB, audience: 'worker' }],
  [api.webhook, { limit: 256 * KiB, audience: 'webhook' }],
])

export function byteLimit(path) {
  // GET / has no body, but the Node listener still bounds streamed bytes.
  return path === '/' ? standard : definitions.get(path)?.limit
}

export function allowsRequest(method, path, cloudOnly) {
  if (method === 'GET') return path === '/'
  return (
    method === 'POST' &&
    definitions.has(path) &&
    (cloudOnly ? stationPaths : localPaths).includes(path)
  )
}

export function bindRoutes(handlers, cloudOnly) {
  const enabled = new Map()
  for (const [name, path] of Object.entries(api)) {
    const policy = definitions.get(path)
    if (!policy) throw Error('接口缺失身份与字节限制 ' + name)
    if (!allowsRequest('POST', path, cloudOnly) || typeof handlers[name] !== 'function') continue
    enabled.set(path, { ...policy, name, run: handlers[name] })
  }
  return enabled
}
