import { createContext } from 'react'
import type { Seed, WorkOrigin } from '../../../../shared/contracts/handoff'
import { validWorkOrigin, workOrigins } from '../../../../shared/contracts/work-status.mjs'
import type { Company } from '../../../../shared/domain/office/model'

export type WorkTransferDraft = {
  company: string
  owner: string
  goal: string
  text: string
  origin: WorkOrigin
}
export const WorkTransferContext = createContext<((draft: WorkTransferDraft) => void) | null>(null)

export function transferSeed(c: Company, draft: WorkTransferDraft): Seed | undefined {
  if (
    draft.company !== c.id ||
    !validWorkOrigin(draft.origin) ||
    !c.staff.some((s) => s.id === draft.owner) ||
    c.m17?.suspended.includes(draft.owner) ||
    !draft.goal.trim() ||
    draft.goal.length > 1200 ||
    draft.text.length > 12000
  )
    return
  return {
    name: workOrigins[draft.origin.kind],
    text: draft.text,
    goal: draft.goal,
    lead: draft.owner,
    transfer: { company: c.id, origin: { kind: draft.origin.kind, id: draft.origin.id } },
  }
}
