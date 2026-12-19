import type { Company } from '../../../../shared/domain/office/model'
import { profileOf } from '../../../../shared/domain/employees/agent'
import { roles, type Project } from '../../../../shared/domain/collaboration/project'
import { appendVersion, version } from '../../../../shared/domain/projects/review'
import { employeeVersion } from '../../employees/application/entryActor'
import type { WorkOrigin } from '../../../../shared/contracts/handoff'

type AcceptedEntry = {
  id: string
  owner: string
  origin: WorkOrigin
  goal: string
  result: string
}

export function revisionMembers(c: Company, p: Project) {
  return roles.flatMap((role) => {
    const member = p.members[role]
    const person = c.staff.find((s) => s.id === member.id)
    if (
      !person ||
      c.m17?.suspended.includes(member.id) ||
      person.name !== member.name ||
      person.dept !== member.dept
    )
      return []
    const profile = profileOf(person)
    return profile.model !== null && profile.tools.includes('draft_markdown') ? [person.id] : []
  })
}

// An old version can be the parent of a new branch. A new head or a human
// approval in the meantime makes the previously reviewed action stale.
export function revisionVersion(c: Company, p: Project, parent: number) {
  const editor = employeeVersion(c, p.members.editor.id, 'revision')
  const members = revisionMembers(c, p)
  if (
    !editor ||
    !members.includes(p.members.editor.id) ||
    !p.review ||
    p.stage !== 'review' ||
    p.review.pending
  )
    return ''
  const v = version(p, parent)
  const head = p.review.versions.at(-1)!
  return JSON.stringify([
    editor,
    p.id,
    p.created,
    p.decision,
    members,
    v.number,
    v.task,
    v.body,
    head.number,
    head.task,
    head === v ? undefined : head.body,
    p.review.approvals.length,
  ])
}

export function appendRevision(
  c: Company,
  p: Project,
  parent: number,
  expected: string,
  item: AcceptedEntry,
) {
  if (
    item.owner !== p.members.editor.id ||
    item.origin.kind !== 'revision' ||
    item.origin.id !== p.id ||
    !/^[a-f0-9]{64}$/.test(item.origin.version || '') ||
    !/^[a-zA-Z0-9]{1,64}$/.test(item.id) ||
    !item.goal.trim() ||
    item.goal.length > 1200
  )
    throw Error('工作单来源或编辑已变化，请重新核对。')
  if (p.review?.versions.some((v) => v.task === item.id))
    throw Error('该交稿已在项目版本中，请勿重复采用。')
  if (!expected || expected !== revisionVersion(c, p, parent))
    throw Error('底稿、项目进度或编辑已变化，请重新核对。')

  // Use the approved goal, not any unsubmitted edits still in the form.
  // An autonomous delivery revises the entire document, not a line patch.
  const note = item.goal
    .trim()
    .slice(0, 500)
    .replace(/[\ud800-\udbff]$/, '')
  appendVersion(c, p, parent, {
    task: item.id,
    body: item.result,
    kind: 'revision',
    engine: '自主返工 · ' + item.id,
    at: Date.now(),
    note,
    feedback: { action: 'model', line: 0, note, title: '', replacement: '' },
  })
}
