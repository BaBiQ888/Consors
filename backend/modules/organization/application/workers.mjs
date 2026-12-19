// Durable tenant-scoped FIFO. Machine secrets and leases are capabilities.
// The station stores only their digests and never accepts executable payloads.

import { queueStore } from '../persistence/queue-store.mjs'
import { openDispatch } from './dispatch.mjs'
export { execute60, leaseMs60, permission60 } from '../domain/dispatch.mjs'
export function open60(db, clock = Date.now, onComplete = () => {}, require59) {
  return openDispatch(queueStore(db), clock, onComplete, require59)
}
