// A tenant is shared by authenticated station accounts. It is independent of
// local companies, snapshots and in-game staff. Authorize every request afresh.

import { membershipStore } from '../persistence/membership-store.mjs'
import { openMembership } from './membership.mjs'
export function open59(db, clock = Date.now, onPermissionsChanged = () => {}) {
  return openMembership(membershipStore(db, clock), clock, onPermissionsChanged)
}
