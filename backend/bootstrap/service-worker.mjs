import { parentPort, workerData } from 'node:worker_threads'
import { database } from '../infrastructure/storage/database.mjs'
import { lifecycle, openOffice, openStation } from './wiring.mjs'
import { bindLocalAdapters } from '../modules/tools/local-adapters.mjs'

const { domain, settings, handles, adapters } = workerData
const { own, close } = lifecycle()
const databases = Object.fromEntries(Object.entries(handles).map(([k, h]) => [k, own(database(h))]))
const env = process.env
const active = new Map()
let closing = false
try {
  const services = {}
  if (domain === 'employees') {
    if (!databases.employees || !databases.duty) throw Error()
    if (adapters.length) bindLocalAdapters(env, adapters)
    Object.assign(services, openOffice({ own, env, settings, databases }))
  } else {
    if (!databases[domain]) throw Error()
    services.cloud = openStation({ own, env, domain, databases })
  }
  parentPort.on('message', async ({ id, op, args }) => {
    if (closing) return
    if (op === 'stop') {
      closing = true
      for (const controller of active.values()) controller.abort()
      await close()
      parentPort.postMessage({ stopped: true })
      parentPort.close()
      return
    }
    if (op === 'abort') return active.get(id)?.abort()
    const controller = new AbortController()
    active.set(id, controller)
    try {
      const [service, action] = op.split('.')
      if (service === 'harness') args.push(controller.signal)
      const result = await services[service][action](...args)
      if (!closing) parentPort.postMessage({ id, result })
    } catch (error) {
      if (op === 'harness.openWork') {
        const code = ['NOT_FOUND', 'FORBIDDEN', 'CONFLICT'].includes(error?.code)
          ? error.code : 'UNAVAILABLE'
        if (!closing) parentPort.postMessage({ id, error: { code, message: '请求未完成。' } })
        return
      }
      const known = ['DutyError', 'CloudError'].includes(error?.name)
      const message =
        !error?.code && typeof error?.message === 'string' && /^[^\r\n]{1,250}$/.test(error.message)
          ? error.message
          : '服务暂不可用。'
      if (!closing)
        parentPort.postMessage({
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
  parentPort.postMessage({ ready: true })
} catch {
  await close()
  throw Error('PostgreSQL 业务初始化失败，请核对数据库版本与迁移结果。')
}
