import type { OpenWorkScope, OpenWorkCommand } from '../modules/employees/application/ports.ts'
import type { GatewaySettings } from '../application/gateway-ports.ts'
import type { DatabaseHandle } from '../infrastructure/storage/database.ts'
import type { LocalAdapter } from '../modules/tools/local-adapters.ts'

export type WorkerSetup = {
  handles: Record<string, DatabaseHandle>
  adapters: LocalAdapter[]
} & ({ domain: 'employees'; settings: GatewaySettings } | { domain: 'cloud' | 'hosted'; settings?: never })

export interface Arguments {
  'duty.request': [unknown]
  'harness.request': [unknown]
  'harness.openWork': [OpenWorkScope, OpenWorkCommand]
  'cloud.request': [unknown]
  'cloud.worker': [unknown]
  'cloud.webhook': [Uint8Array, string]
}
export type Operation = keyof Arguments
export type WorkerResponse =
  | { ready: true }
  | { stopped: true }
  | { id: number; result?: unknown; error?: { message: string; name?: string; code?: string; status?: number } }

export type WorkerCall = {
  [K in Operation]: { id: number; op: K; args: Arguments[K] }
}[Operation]
export type WorkerMessage = WorkerCall | { op: 'stop' } | { op: 'abort'; id: number }
