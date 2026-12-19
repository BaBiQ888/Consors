import { openDuty, rates } from '../modules/workforce/application/duty.mjs'
import { config } from '../providers/settings.mjs'
import { cloudSettings } from './station-settings.mjs'
import { openHub } from '../modules/organization/application/hub.mjs'
import { open72 } from '../modules/employees/application/recovery.mjs'
import { createSessions } from '../modules/employees/application/sessions.mjs'
import { openHarness } from '../modules/employees/runtime.mjs'
import { join } from 'node:path'
import { mkdir } from 'node:fs/promises'

export function options(argv, env) {
  const only = argv.includes('--cloud')
  const apiOnly = argv.includes('--api-only')
  const tools = argv.includes('--tools')
  if (only && tools) throw Error('独立同步站不能开启本机工具。')
  if (only && apiOnly) throw Error('独立同步站需要独立的站点入口。')
  const settings = only
    ? cloudSettings(env)
    : config(apiOnly ? { ...env, CONSORS_PORT: env.CONSORS_API_PORT || '4398' } : env, true)
  settings.localAdapters = tools
  return { only, apiOnly, tools, settings }
}

// Register each opened resource before opening the next. A failing startup
// must release earlier database locks and stop local adapters as well.
export async function services({ only, tools, settings }, env, dir) {
  const opened = []
  const own = (service) => {
    opened.push(service)
    return service
  }
  function close() {
    for (const s of opened.splice(0).reverse()) {
      try {
        s.close()
      } catch {
        console.error('关闭本机资源时发生错误')
        process.exitCode = 1
      }
    }
  }
  try {
    await mkdir(dir, { recursive: true, mode: 0o700 })
    if (tools) own(await (await import('../modules/tools/local-adapters.mjs')).startAdapters())
    const cloud = own(
      openHub({
        path: join(dir, only ? 'hosted.sqlite' : 'cloud.sqlite'),
        invite: env.CONSORS_CLOUD_INVITE,
        billing: { env },
      }),
    )
    const store = only ? undefined : own(open72(join(dir, 'harness.sqlite')))
    const sessions = only ? undefined : own(createSessions(store.sessionStore))
    const duty = only
      ? undefined
      : own(openDuty({ path: join(dir, 'duty.sqlite'), sessions, settings, prices: rates(env) }))
    const harness = only ? undefined : own(openHarness({ store, sessions, settings, duty }))
    return { cloud, duty, harness, close }
  } catch (e) {
    close()
    throw e
  }
}
