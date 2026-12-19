import type { RecordCompletion, AuthorizeDispatch } from './domain/dispatch.ts'
import type { Database } from '../../infrastructure/storage/database.ts'
// Durable tenant-scoped FIFO. Machine secrets and leases are capabilities.
// The station stores only their digests and never accepts executable payloads.

import { queueStore } from './persistence/queue-store.ts'
import { openDispatch } from './application/dispatch.ts'
export { execute60, leaseMs60, permission60 } from './domain/dispatch.ts'
export function open60(
  db: Database,
  clock = Date.now,
  onComplete: RecordCompletion = () => {},
  require59?: AuthorizeDispatch,
) {
  return openDispatch(queueStore(db), clock, onComplete, require59)
}
