import type { Database } from '../../infrastructure/storage/database.ts'
// A tenant is shared by authenticated station accounts. It is independent of
// local companies, snapshots and in-game staff. Authorize every request afresh.

import { membershipStore } from './persistence/membership-store.ts'
import { openMembership } from './application/membership.ts'
export function openTenants(
  db: Database,
  clock = Date.now,
  onPermissionsChanged: (tenant: string) => void = () => {},
) {
  return openMembership(membershipStore(db, clock), clock, onPermissionsChanged)
}
