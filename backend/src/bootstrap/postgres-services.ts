import type { Environment } from '../providers/model-routes.ts'
import type { GatewaySettings, Harness, CloudService } from '../application/gateway-ports.ts'
import type { OpenWorkScope, OpenWorkCommand } from '../modules/employees/application/ports.ts'
import type { CommandService } from '../modules/runtime/commands.ts'
import type { StorageDomain } from '../infrastructure/storage/config.ts'
import type { Operation, Arguments, WorkerResponse } from './worker-protocol.ts'
import { emitDiagnostic, monitorPeriod, queueLimits } from './diagnostics.ts'
import { Worker } from 'node:worker_threads'
import { leaseDatabases } from '../infrastructure/storage/postgres.ts'
import { adaptersFor } from '../modules/tools/local-adapters.ts'

interface Group { close(): Promise<void> }

const unavailable = () =>
  Object.assign(Error('后台服务暂不可用，请核对状态后再操作。'), {
    name: 'CloudError',
    status: 503,
  })

// Only structured requests cross this boundary. SQL waits occur in the worker,
// never on the HTTP loop. Dead workers do not accept more work or replay calls.
export function launchGroup(env: Environment, domains: ['employees', 'duty'], settings: GatewaySettings,
  prefix?: string): Promise<Group & { duty: CommandService; harness: Harness }>
export function launchGroup(env: Environment, domains: ['hosted' | 'cloud'], settings?: undefined,
  prefix?: string): Promise<Group & { cloud: CloudService }>
export async function launchGroup(env: Environment, domains: StorageDomain[], settings?: GatewaySettings, prefix?: string): Promise<Group & ({ cloud: CloudService } | { duty: CommandService; harness: Harness })> {
  const domain = domains[0]
  const office = domain === 'employees'
  const period = monitorPeriod(env)
  if (office) queueLimits(env)
  const allow = office
    ? /^CONSORS_(?:MONITOR_MS$|KNOWLEDGE_DB$|QUEUE_(?:ACTIVE|WAITING|OWNER|SPACE|WAIT_MS)$|TOOL_|CONNECTORS$|INPUT_PER_MILLION$|OUTPUT_PER_MILLION$)/
    : /^CONSORS_(?:CLOUD_INVITE$|STRIPE_)/
  const workerEnv = Object.fromEntries(Object.entries(env).filter(([name]) => allow.test(name)))
  const active = new Map<number, { finish(error?: Error, result?: unknown): void }>()
  let pendingBytes = 0
  const ready = Promise.withResolvers<void>()
  const stopped = Promise.withResolvers<void>()
  let worker: Worker,
    leases: Awaited<ReturnType<typeof leaseDatabases>>,
    closing: Promise<void> | undefined,
    sequence = 0,
    starting = true
  let sampling: NodeJS.Timeout | undefined
  function reportPool() {
    try {
      emitDiagnostic({ type: 'postgres.pool', at: Date.now(), group: domain, ...leases.health() })
    } catch { /* Do not interrupt a lease on a log error. */ }
  }
  function fail() {
    if (closing || !worker) return
    if (period) reportPool()
    console.error('PostgreSQL 后台连接中断，请检查工作状态并重启服务。')
    stopped.resolve()
    void close()
  }
  function close() {
    if (closing) return closing
    clearInterval(sampling)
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
    worker = new Worker(new URL('./service-worker.js', import.meta.url), {
      workerData: {
        domain,
        settings: office ? { ...settings, openWork: undefined, openApps: undefined } : undefined,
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
    worker.on('message', (message: WorkerResponse) => {
      if ('ready' in message) {
        starting = false
        ready.resolve()
      } else if ('stopped' in message) stopped.resolve()
      else {
        const { id, result, error } = message
        active.get(id)?.finish(error && Object.assign(Error(error.message), error), result)
      }
    })
    const timer = setTimeout(fail, 60000)
    try {
      await ready.promise
      if (period && !closing) {
        reportPool()
        sampling = setInterval(reportPool, period)
        sampling.unref()
      }
    } finally {
      clearTimeout(timer)
    }
  } catch {
    await close()
    throw Error('PostgreSQL 业务初始化失败，请核对数据库版本、连接和迁移记录。')
  }
  function invoke<K extends Operation>(op: K, args: Arguments[K], signal?: AbortSignal) {
    if (closing || signal?.aborted || active.size >= 32) return Promise.reject(unavailable())
    // Calls are already bounded at the HTTP boundary. Also bound the sum
    // retained across worker dispatches, especially 17 MiB snapshot uploads.
    let bytes: number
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
      function finish(error?: Error, result?: unknown) {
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
      duty: { request: (data: unknown) => invoke('duty.request', [data]) },
      harness: {
        request: (data: unknown, signal?: AbortSignal) => invoke('harness.request', [data], signal),
        openWork: (scope: OpenWorkScope, command: OpenWorkCommand, signal: AbortSignal) => invoke('harness.openWork', [scope, command], signal),
      },
    }
  return {
    close,
    cloud: {
      request: (data: unknown) => invoke('cloud.request', [data]),
      worker: (command: unknown) => invoke('cloud.worker', [command]),
      webhook: (raw: Buffer, signature: string) => invoke('cloud.webhook', [raw, signature]),
    },
  }
}
