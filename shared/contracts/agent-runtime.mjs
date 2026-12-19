// Transport and single-step contracts. No provider, storage or UI dependencies.
export const runtimeVersion = 1
export const commandLimits = Object.freeze({ duty: 160000, harness: 1024 * 1024 })
export const runtimeSources = Object.freeze(['duty', 'harness'])

const operations = {
  duty: new Set(['sync', 'submit', 'stop', 'resume', 'bill', 'limit', 'schedule', 'team']),
  harness: new Set([
    'workStatus',
    'entry',
    'read',
    'sessions',
    'record',
    'preference',
    'memory',
    'memoryIndex',
    'saveMemory',
    'forgetMemory',
    'experience',
    'remember',
    'forget',
    'submit',
    'continue',
    'rework',
    'acceptDelivery',
    'restrict',
    'stop',
    'confirm',
    'wake',
    'revoke',
    'resolve',
    'remove',
  ]),
}
const record = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)

// An envelope selects a single adapter. The adapter still validates the
// operation's payload, permissions and durable idempotency key.
export function commandAction(input) {
  if (!record(input) || input.version !== runtimeVersion || Object.keys(input).length !== 3) return
  const { source, command } = input
  if (!runtimeSources.includes(source) || !record(command)) return
  const duty = source === 'duty'
  const action = duty ? command.action : command.op
  if (
    !operations[source].has(action) ||
    Object.hasOwn(command, duty ? 'op' : 'action') ||
    (duty && command.view === 'history' && action !== 'sync') ||
    typeof command.client !== 'string' ||
    !/^[a-f0-9]{48}$/.test(command.client) ||
    typeof command.company !== 'string' ||
    !/^[a-zA-Z0-9_-]{1,64}$/.test(command.company)
  )
    return
  return action
}

const identity = ['source', 'space', 'owner', 'id']
const receipt = [...identity, 'call', 'revision']
const token = (s) => typeof s === 'string' && s.length > 0 && s.length <= 256 && !s.includes('\0')

export function validTurn(turn) {
  return (
    turn.version === runtimeVersion &&
    runtimeSources.includes(turn.source) &&
    identity.every((key) => token(turn[key])) &&
    token(turn.kind)
  )
}

export function validAction(action) {
  return (
    validTurn(action) &&
    ['model', 'tool'].includes(action.kind) &&
    token(action.call) &&
    token(action.revision)
  )
}

export function permits(action, observation) {
  return (
    observation.version === action.version &&
    observation.revision === action.revision &&
    observation.authorized === true &&
    observation.approved === true &&
    observation.budget === true
  )
}

export function matchesReceipt(action, current) {
  return current.version === action.version && receipt.every((key) => current[key] === action[key])
}
