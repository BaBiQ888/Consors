import type { ApplicationGrant, OpenApplications } from './open-apps.ts'
import type { RuntimeSource } from '../../../shared/contracts/agent-runtime.ts'
import type { api } from '../../../shared/contracts/api.ts'
import type { CommandService } from '../modules/runtime/commands.ts'
import type { OpenWorkBinding, OpenWorkPort } from './open-work.ts'
import type { ModelTarget } from './model-provider.ts'

type Prices = [number, number]
export interface GatewaySettings extends ModelTarget {
  origin: string
  port: number
  token: string
  models: string[]
  local: boolean
  routes: (ModelTarget & {alias: string; local: boolean; prices: Prices | null})[]
  prices: Prices | null
  extraRates: Record<string, Prices>
  localAdapters?: boolean
  cloudOnly?: boolean
  runtimeEntries?: readonly RuntimeSource[]
  openWork?: OpenWorkBinding
  openApps?: OpenApplications
}
export interface CloudService extends CommandService {
  worker(command: unknown): unknown
  webhook(raw: Buffer, signature: string): unknown
}
export type Harness = CommandService & OpenWorkPort
export type Handler = (data: unknown, signal: AbortSignal, grant?: ApplicationGrant) => unknown
export type ActionName = keyof typeof api
export type Actions = Partial<Record<ActionName, Handler>>
export interface ActionSet {
  handlers: Actions
  generating?(): boolean
}
export interface GatewayDependencies {
  settings: GatewaySettings
  transport: typeof fetch
  duty?: CommandService
  cloud?: CloudService
  harness?: Harness
  modelConnections?: Handler
  verifyMarket: Handler
}
