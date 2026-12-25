import type { GatewaySettings } from '../application/gateway-ports.ts'
import type { PostgresDatabase } from '../infrastructure/storage/database.ts'
import { queueLimits, observeOffice, monitorPeriod } from './diagnostics.ts'
import { createKernel } from '../modules/runtime/kernel.ts'
import { join } from 'node:path'
import { openDuty, rates } from '../modules/workforce/index.ts'
import { openHub } from '../modules/organization/hub.ts'
import { openEmployeeRepository } from '../modules/employees/repository.ts'
import { createSessions } from '../modules/employees/application/sessions.ts'
import { openHarness } from '../modules/employees/runtime.ts'

interface Resource { close(): void | PromiseLike<unknown> }
interface Wiring {
  own<T extends Resource>(resource: T): T
  env: NodeJS.ProcessEnv
  dir?: string
  databases?: Record<string, PostgresDatabase>
}

// The SQLite service and PostgreSQL workers share the same domain wiring.
// In particular there is one session queue for both duty and autonomous work.
export function openOffice({ own, env, settings, dir = '', databases = {} }: Wiring & { settings: GatewaySettings }) {
  const limits = queueLimits(env)
  const period = monitorPeriod(env)
  const store = own(openEmployeeRepository(join(dir, 'harness.sqlite'), databases.employees))
  const sessions = own(createSessions(store.sessionStore, limits))
  const monitor = period ? own(observeOffice(period, sessions, databases.employees ? undefined : dir)) : undefined
  const kernel = createKernel(sessions, monitor?.record)
  const duty = own(
    openDuty({
      path: join(dir, 'duty.sqlite'),
      database: databases.duty,
      sessions,
      kernel,
      settings,
      prices: rates(env),
    }),
  )
  const harness = own(openHarness({ store, sessions, kernel, settings, duty, env, correlate: monitor?.correlate }))
  duty.connectSchedule(harness)
  function canSnapshot() {
    return duty.canSnapshot() && store.keys().every(key =>
      !store.read(key)?.tasks.some(task =>
        ['queued', 'running', 'thinking', 'waiting', 'listening'].includes(task.phase)))
  }
  return { duty, harness, canSnapshot }
}

export function openStation({ own, env, domain, dir = '', databases = {} }: Wiring & { domain: 'hosted' | 'cloud' }) {
  return own(
    openHub({
      path: join(dir, domain + '.sqlite'),
      database: databases[domain],
      invite: env.CONSORS_CLOUD_INVITE,
      billing: { env },
    }),
  )
}

export function lifecycle() {
  const opened: Resource[] = []
  let closing: Promise<PromiseSettledResult<unknown>[]> | undefined
  return {
    own<T extends Resource>(resource: T) {
      opened.push(resource)
      return resource
    },
    close() {
      if (closing) return closing
      const pending: PromiseLike<unknown>[] = []
      for (const item of opened.splice(0).reverse()) {
        try {
          const value = item.close()
          if (value) pending.push(value)
        } catch {
          console.error('关闭服务资源时发生错误')
          process.exitCode = 1
        }
      }
      return (closing = Promise.allSettled(pending))
    },
  }
}
