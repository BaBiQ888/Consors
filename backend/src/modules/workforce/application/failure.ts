import { record } from '../../../../../shared/contracts/agent-runtime.ts'
import type { Usage } from '../domain/receipt.ts'

const tokens = (value: unknown) => value === null || typeof value === 'number'
function usage(value: unknown): value is Usage {
  return record(value) && tokens(value.input) && tokens(value.output)
}

// Providers can throw before a response exists, or after a charge with a
// partial usage report. Preserve the latter when the request needs review.
export function modelFailure(error: unknown) {
  const details = record(error) ? error : undefined
  return {
    message: typeof details?.message === 'string' ? details.message : undefined,
    usage: usage(details?.usage) ? details.usage : undefined,
    uncertain: details?.uncertain === true,
  }
}
