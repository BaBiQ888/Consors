import type { Company } from '../../domain/office/model'
import type { Work } from '../../domain/platform/work'
import type { Ref, Ticket } from './contracts'

// The UI and workers see the same task but may observe different attempts.
// Never accept a result using an id alone, even after reopening the company.
function taskKind(work: Work) {
  if (work.delegation) return 'delegate'
  if (work.plan) return 'mission'
  if (work.auto) return 'agent'
  return work.audit ? 'audit' : 'private'
}

export function taskRef(ref: Ref) {
  return (
    ref.kind === 'private' ||
    ref.kind === 'audit' ||
    ref.kind === 'agent' ||
    ref.kind === 'delegate' ||
    ref.kind === 'mission'
  )
}

export function currentOwner(c: Company, ref: Ref): string | undefined {
  if (!ref.id || !ref.target) return
  if (taskRef(ref)) {
    const t = c.tasks.find((t) => t.id === ref.target)
    if (t?.state === 'doing' && t.work?.attempt === ref.id && taskKind(t.work) === ref.kind)
      return t.owner
    return
  }
  const p = c.projects?.find((p) => p.id === ref.target)
  if (!p) return
  switch (ref.kind) {
    case 'reply':
      if (p.stage === 'meeting' && p.reply?.id === ref.id) return p.members[p.reply.by].id
      return
    case 'revision':
      if (p.stage === 'review' && p.review?.pending?.id === ref.id && !p.review.pending.error)
        return p.members.editor.id
      return
    case 'article':
      if (p.attempt === ref.id && p.tasks && (p.stage === 'writing' || p.stage === 'designing'))
        return p.members.editor.id
      return
    case 'cover':
      if (p.attempt === ref.id && p.stage === 'designing' && p.tasks?.editor.output)
        return p.members.designer.id
  }
}

export function activeRef(c: Company, ref: Ref & Partial<Pick<Ticket, 'scope'>>) {
  const owner = currentOwner(c, ref)
  return (
    owner !== undefined && (!ref.scope || (ref.scope.company === c.id && ref.scope.owner === owner))
  )
}
