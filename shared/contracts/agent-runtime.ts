// One vocabulary for the page, controller, runtime and receipt guards.
export const runtimeVersion = 1
export const commandLimits = Object.freeze({ duty: 160000, harness: 1024 * 1024 })
export const runtimeSources = Object.freeze(['duty', 'harness'] as const)
export type RuntimeSource = typeof runtimeSources[number]

const operations = {
  duty: ['sync', 'submit', 'stop', 'resume', 'bill', 'limit', 'schedule', 'team'],
  harness: [
    'deviceCandidates', 'deviceShare',
    'workStatus', 'deskScreens', 'entry', 'entryWait', 'entryEvidence', 'entryPending', 'companyOrders', 'knowledgeAdmin', 'read', 'sessions', 'record', 'preference', 'memory', 'memoryIndex',
    'saveMemory', 'forgetMemory', 'experience', 'remember', 'forget', 'submit', 'continue',
    'rework', 'acceptDelivery', 'restrict', 'stop', 'confirm', 'wake', 'revoke', 'resolve', 'remove',
  ],
} as const

export type Operation<S extends RuntimeSource> = typeof operations[S][number]
type Payload = Record<string, unknown> & { client: string; company: string }
export type RuntimeRequest =
  | { version: 1; source: 'duty'; command: Payload & { action: Operation<'duty'>; op?: never } }
  | { version: 1; source: 'harness'; command: Payload & { op: Operation<'harness'>; action?: never } }
export interface RuntimeResponse {
  version: typeof runtimeVersion
  source: RuntimeSource
  action: Operation<RuntimeSource>
  receipt: unknown
}

export function isRuntimeSource(value: unknown): value is RuntimeSource {
  return runtimeSources.some((source) => source === value)
}
export function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

// The selected service still validates its payload, grants and durable idempotency key.
export function validRequest(input: unknown): input is RuntimeRequest {
  if (!record(input) || input.version !== runtimeVersion || Object.keys(input).length !== 3)
    return false
  const { source, command } = input
  if (!isRuntimeSource(source) || !record(command)) return false
  const duty = source === 'duty'
  const action = duty ? command.action : command.op
  return (
    operations[source].some((name) => name === action) &&
    !Object.hasOwn(command, duty ? 'op' : 'action') &&
    !(duty && command.view === 'history' && action !== 'sync') &&
    typeof command.client === 'string' &&
    /^[a-f0-9]{48}$/.test(command.client) &&
    typeof command.company === 'string' &&
    /^[a-zA-Z0-9_-]{1,64}$/.test(command.company)
  )
}

export function commandAction(input: unknown) {
  if (!validRequest(input)) return
  return input.source === 'duty' ? input.command.action : input.command.op
}

export interface Turn {
  source: RuntimeSource
  space: string
  owner: string
  id: string
  kind: string
  signal?: AbortSignal
}
export interface CallIdentity extends Omit<Turn, 'kind' | 'signal'> {
  call: string
  revision: string
}
export interface RuntimeAction extends CallIdentity {
  kind: 'model' | 'tool'
}
export interface Observation {
  revision: string
  authorized: boolean
  approved: boolean
  budget: boolean
}
type Versioned<T> = T & { version: number }
const identity = ['source', 'space', 'owner', 'id'] as const
const receipt = [...identity, 'call', 'revision'] as const
const token = (s: unknown) =>
  typeof s === 'string' && s.length > 0 && s.length <= 256 && !s.includes('\0')

export function validTurn(turn: Versioned<Turn>) {
  return turn.version === runtimeVersion && isRuntimeSource(turn.source) &&
    identity.every((key) => token(turn[key])) && token(turn.kind)
}
export function validAction(action: Versioned<RuntimeAction>) {
  return validTurn(action) && ['model', 'tool'].includes(action.kind) &&
    token(action.call) && token(action.revision)
}
export function permits(action: Versioned<RuntimeAction>, observation: Versioned<Observation>) {
  return observation.version === action.version &&
    observation.revision === action.revision &&
    observation.authorized === true && observation.approved === true && observation.budget === true
}
export function matchesReceipt(action: Versioned<RuntimeAction>, current: Versioned<CallIdentity>) {
  return current.version === action.version && receipt.every((key) => current[key] === action[key])
}
