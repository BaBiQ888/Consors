import { createKernel } from '../modules/runtime/kernel.mjs'
import { join } from 'node:path'
import { openDuty, rates } from '../modules/workforce/application/duty.mjs'
import { openHub } from '../modules/organization/application/hub.mjs'
import { open72 } from '../modules/employees/application/recovery.mjs'
import { createSessions } from '../modules/employees/application/sessions.mjs'
import { openHarness } from '../modules/employees/runtime.mjs'

// The SQLite service and PostgreSQL workers share the same domain wiring.
// In particular there is one session queue for both duty and autonomous work.
export function openOffice({ own, env, settings, dir = '', databases = {} }) {
  const store = own(open72(join(dir, 'harness.sqlite'), databases.employees))
  const sessions = own(createSessions(store.sessionStore))
  const kernel = createKernel(sessions)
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
  const harness = own(openHarness({ store, sessions, kernel, settings, duty, env }))
  duty.connectSchedule(harness)
  return { duty, harness }
}

export function openStation({ own, env, domain, dir = '', databases = {} }) {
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
  const opened = []
  let closing
  return {
    own(resource) {
      opened.push(resource)
      return resource
    },
    close() {
      if (closing) return closing
      const pending = []
      for (const item of opened.splice(0).reverse()) {
        try {
          const value = item.close()
          if (value?.then) pending.push(value)
        } catch {
          console.error('关闭服务资源时发生错误')
          process.exitCode = 1
        }
      }
      return (closing = Promise.allSettled(pending))
    },
  }
}
