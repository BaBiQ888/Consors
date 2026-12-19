import { Worker } from 'node:worker_threads'
import { leaseDatabases } from '../infrastructure/storage/postgres.mjs'
import { adaptersFor } from '../modules/tools/local-adapters.mjs'

const unavailable = () =>
  Object.assign(Error('后台服务暂不可用，请核对状态后再操作。'), {
    name: 'CloudError',
    status: 503,
  })

// Only structured requests cross this boundary. SQL waits occur in the worker,
// never on the HTTP loop. Dead workers do not accept more work or replay calls.
export async function launchGroup(env, domains, settings, prefix) {
  const domain = domains[0]
  const office = domain === 'employees'
  const allow = office
    ? /^CONSORS_(?:TOOL_|CONNECTORS$|INPUT_PER_MILLION$|OUTPUT_PER_MILLION$)/
    : /^CONSORS_(?:CLOUD_INVITE$|STRIPE_)/
  const workerEnv = Object.fromEntries(Object.entries(env).filter(([name]) => allow.test(name)))
  const active = new Map()
  let pendingBytes = 0
  const ready = Promise.withResolvers()
  const stopped = Promise.withResolvers()
  let worker,
    leases,
    closing,
    sequence = 0,
    starting = true
  function fail() {
    if (closing || !worker) return
    console.error('PostgreSQL 后台连接中断，请检查工作状态并重启服务。')
    stopped.resolve()
    void close()
  }
  function close() {
    if (closing) return closing
    closing = (async () => {
      if (starting) ready.reject(unavailable())
      for (const call of active.values()) call.finish(unavailable())
      worker?.postMessage({ op: 'stop' })
      const timer = setTimeout(stopped.resolve, 3000)
      try {
        if (worker) {
          await stopped.promise
          await worker.terminate()
        }
      } finally {
        clearTimeout(timer)
        await leases.close()
      }
    })()
    return closing
  }
  leases = await leaseDatabases(env, domains, fail, prefix)
  const { handles } = leases
  try {
    worker = new Worker(new URL('./service-worker.mjs', import.meta.url), {
      workerData: {
        domain,
        settings: office ? { ...settings, openWork: undefined } : undefined,
        handles,
        adapters: office ? adaptersFor(env) : [],
      },
      env: workerEnv,
      transferList: Object.values(handles).map((handle) => handle.port),
    })
    worker.on('error', fail)
    worker.on('exit', () => {
      stopped.resolve()
      fail()
    })
    worker.on('message', ({ id, result, error, ...state }) => {
      if (state.ready) {
        starting = false
        ready.resolve()
      } else if (state.stopped) stopped.resolve()
      else active.get(id)?.finish(error && Object.assign(Error(error.message), error), result)
    })
    const timer = setTimeout(fail, 60000)
    try {
      await ready.promise
    } finally {
      clearTimeout(timer)
    }
  } catch {
    await close()
    throw Error('PostgreSQL 业务初始化失败，请核对数据库版本、连接和迁移记录。')
  }
  function invoke(op, args, signal) {
    if (closing || signal?.aborted || active.size >= 32) return Promise.reject(unavailable())
    // Calls are already bounded at the HTTP boundary. Also bound the sum
    // retained across worker dispatches, especially 17 MiB snapshot uploads.
    let bytes
    try {
      bytes = Buffer.byteLength(JSON.stringify(args))
    } catch {
      return Promise.reject(unavailable())
    }
    if (bytes > 32 * 1024 * 1024 - pendingBytes) return Promise.reject(unavailable())
    pendingBytes += bytes
    const id = ++sequence
    return new Promise((resolve, reject) => {
      const abort = () => {
        worker.postMessage({ op: 'abort', id })
        reject(unavailable())
      }
      // Keep cancelled calls charged until the worker reports completion.
      const timer = setTimeout(fail, 180000)
      function finish(error, result) {
        clearTimeout(timer)
        signal?.removeEventListener('abort', abort)
        active.delete(id)
        pendingBytes -= bytes
        if (error) reject(error)
        else resolve(result)
      }
      active.set(id, { finish })
      signal?.addEventListener('abort', abort, { once: true })
      try {
        worker.postMessage({ id, op, args })
      } catch {
        finish(unavailable())
      }
    })
  }
  if (office)
    return {
      close,
      duty: { request: (data) => invoke('duty.request', [data]) },
      harness: {
        request: (data, signal) => invoke('harness.request', [data], signal),
        openWork: (scope, command, signal) => invoke('harness.openWork', [scope, command], signal),
      },
    }
  return {
    close,
    cloud: {
      request: (data) => invoke('cloud.request', [data]),
      worker: (command) => invoke('cloud.worker', [command]),
      webhook: (raw, signature) => invoke('cloud.webhook', [raw, signature]),
    },
  }
}
