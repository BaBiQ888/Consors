import type { Harness } from '../application/gateway-ports.ts'
import type { CommandService } from '../modules/runtime/commands.ts'
import type { WorkerCall, WorkerMessage, WorkerSetup } from './worker-protocol.ts'
import { record } from '../../../shared/contracts/agent-runtime.ts'
import { parentPort, workerData } from 'node:worker_threads'
import { database } from '../infrastructure/storage/database.ts'
import { lifecycle, openOffice, openStation } from './wiring.ts'
import { bindLocalAdapters } from '../modules/tools/local-adapters.ts'

if (!parentPort) throw Error('服务工作线程缺少通信端口。')
const port = parentPort
const { domain, settings, handles, adapters }: WorkerSetup = workerData
const { own, close } = lifecycle()
const databases = Object.fromEntries(Object.entries(handles).map(([k, h]) => [k, own(database(h))]))
const env = process.env
const active = new Map<number, AbortController>()
let closing = false
try {
  let office: { duty: CommandService; harness: Harness } | undefined
  let cloud: ReturnType<typeof openStation> | undefined
  if (domain === 'employees') {
    if (!databases.employees || !databases.duty) throw Error()
    if (adapters.length) bindLocalAdapters(env, adapters)
    office = openOffice({ own, env, settings, databases })
  } else {
    if (!databases[domain]) throw Error()
    cloud = openStation({ own, env, domain, databases })
  }
  function dispatch({ op, args }: WorkerCall, signal: AbortSignal) {
    switch (op) {
      case 'duty.request': return office?.duty.request(args[0])
      case 'harness.request': return office?.harness.request(args[0], signal)
      case 'harness.openWork': return office?.harness.openWork(...args, signal)
      case 'cloud.request': return cloud?.request(args[0])
      case 'cloud.worker': return cloud?.worker(args[0])
      case 'cloud.webhook': return cloud?.webhook(...args)
    }
  }
  port.on('message', async (message: WorkerMessage) => {
    const { op } = message
    if (closing) return
    if (op === 'stop') {
      closing = true
      for (const controller of active.values()) controller.abort()
      await close()
      port.postMessage({ stopped: true })
      port.close()
      return
    }
    const { id } = message
    if (op === 'abort') return active.get(id)?.abort()
    const controller = new AbortController()
    active.set(id, controller)
    try {
      if (op.startsWith('cloud.') ? !cloud : !office) throw Error('服务未启用。')
      const result = await dispatch(message, controller.signal)
      if (!closing) port.postMessage({ id, result })
    } catch (cause) {
      const error = record(cause) ? cause : {}
      if (op === 'harness.openWork') {
        const code = typeof error.code === 'string' && ['NOT_FOUND', 'FORBIDDEN', 'CONFLICT'].includes(error?.code)
          ? error.code : 'UNAVAILABLE'
        if (!closing) port.postMessage({ id, error: { code, message: '请求未完成。' } })
        return
      }
      const known = typeof error.name === 'string' && ['DutyError', 'CloudError'].includes(error?.name)
      const message =
        !error?.code && typeof error?.message === 'string' && /^[^\r\n]{1,250}$/.test(error.message)
          ? error.message
          : '服务暂不可用。'
      if (!closing)
        port.postMessage({
          id,
          error: {
            name: known ? error.name : 'Error',
            status: known ? error.status : undefined,
            message,
          },
        })
    } finally {
      active.delete(id)
    }
  })
  port.postMessage({ ready: true })
} catch {
  await close()
  throw Error('PostgreSQL 业务初始化失败，请核对数据库版本与迁移结果。')
}
