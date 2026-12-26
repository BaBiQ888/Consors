import type { Database } from '../../infrastructure/storage/database.ts'
import { currentOrder, collaborationStore } from './persistence/collaboration-store.ts'
import { openCollaboration } from './application/collaboration-service.ts'
import { check, missing, writable, validateRef } from './domain/collaboration.ts'

// A reference is not a capability. Check the assigned editor on this exact revision.
export function assertWorkspaceRef(db: Database, owner: string, ref: unknown) {
  validateRef(ref)
  const row = currentOrder(db, owner, ref.id)
  check(row, missing, 404)
  writable(row, owner, ref.version)
  return true
}

export function openCollaborationService(db: Database, clock = Date.now) {
  return {
    ...openCollaboration(collaborationStore(db), clock),
    assertWorkspaceRef: (owner: string, ref: unknown) => assertWorkspaceRef(db, owner, ref),
  }
}
