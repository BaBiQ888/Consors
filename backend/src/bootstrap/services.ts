import type { Environment } from '../providers/model-routes.ts'
import type { CommandService } from '../modules/runtime/commands.ts'
import type { GatewaySettings, CloudService, Harness } from '../application/gateway-ports.ts'
import { openApplications } from './open-apps.ts'
import { openWorkSettings } from '../application/open-work.ts'
import { runtimeEntries } from '../modules/runtime/commands.ts'
import { config } from '../providers/settings.ts'
import { cloudSettings } from './station-settings.ts'
import { mkdir } from 'node:fs/promises'
import { lifecycle, openStation, openOffice } from './wiring.ts'
import { openResourcePorts } from '../infrastructure/ports/index.ts'
import { storageMode } from '../infrastructure/storage/config.ts'

export function options(argv: string[], env: Environment) {
  const only = argv.includes('--cloud')
  const apiOnly = argv.includes('--api-only')
  const tools = argv.includes('--tools')
  if (only && tools) throw Error('独立同步站不能开启本机工具。')
  if (only && apiOnly) throw Error('独立同步站需要独立的站点入口。')
  const settings: GatewaySettings = only
    ? cloudSettings(env)
    : config(apiOnly ? { ...env, CONSORS_PORT: env.CONSORS_API_PORT || '4398' } : env, true)
  if (!only) settings.runtimeEntries = runtimeEntries(env.CONSORS_RUNTIME_ENTRIES)
  if (!only && env.CONSORS_OPEN_WORK)
    settings.openWork = openWorkSettings(env.CONSORS_OPEN_WORK, settings.model)
  if (!only && env.CONSORS_OPEN_WORK_APPS_FILE)
    settings.openApps = openApplications(settings, env.CONSORS_OPEN_WORK_APPS_FILE)
  settings.localAdapters = tools
  return { only, apiOnly, tools, settings }
}

export async function services({ only, tools, settings }: ReturnType<typeof options>, env: NodeJS.ProcessEnv, dir: string, stationDir = dir) {
  // Embedders can supply their own environment. Do not mutate it or retain
  // the gateway grant in tools, billing or employee service closures.
  if (Object.hasOwn(env, 'CONSORS_OPEN_WORK') || Object.hasOwn(env, 'CONSORS_OPEN_WORK_APPS_FILE')) {
    env = { ...env }
    delete env.CONSORS_OPEN_WORK
    delete env.CONSORS_OPEN_WORK_APPS_FILE
  }
  if (settings.openWork || settings.openApps) {
    settings = { ...settings }
    delete settings.openWork
    delete settings.openApps
  }
  const { own, close } = lifecycle()
  const domain = only ? 'hosted' : 'cloud'
  const postgres = storageMode(env) === 'postgres'
  try {
    if (!postgres || tools) await mkdir(dir, { recursive: true, mode: 0o700 })
    if (tools)
      own(await (await import('../modules/tools/local-adapters.ts')).startAdapters({ env }))
    const resources = own(openResourcePorts())
    let cloud: CloudService
    let office: { duty: CommandService; harness: Harness; canSnapshot?: () => boolean } | undefined
    if (postgres) {
      const { launchGroup } = await import('./postgres-services.ts')
      cloud = own(await launchGroup(env, [domain])).cloud
      if (!only) office = own(await launchGroup(env, ['employees', 'duty'], settings))
    } else {
      cloud = openStation({ own, env, domain, dir: stationDir })
      if (!only) office = openOffice({ own, env, settings, dir })
    }
    return { cloud, duty: office?.duty, harness: office?.harness, canSnapshot: office?.canSnapshot, resources, close }
  } catch (error) {
    await close()
    throw error
  }
}
