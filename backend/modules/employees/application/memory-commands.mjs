import { deliveredSource } from '../../../../shared/contracts/experience.mjs'
import { isMemoryToken } from '../../../../shared/contracts/memory.mjs'
import { check, exact, id } from '../domain/schema.mjs'
import { ended, event } from '../domain/turns.mjs'

const base = ['client', 'company', 'op']
const identity = [...base, 'owner', 'session']
const change = [...identity, 'approved', 'revision']
const invalid = '请核对员工长期记忆和本次授权。'

export function memoryCommand({ store, runtime, key, space, d }) {
  const repo = store.memory
  check(repo, '服务未启用长期记忆。')
  if (d.op === 'memoryIndex') {
    const { members } = d
    check(
      exact(d, [...base, 'members']) &&
        Array.isArray(members) && members.length > 0 && members.length <= 8 &&
        members.every((m) => exact(m, ['owner', 'session']) && id(m.owner) && id(m.session)) &&
        new Set(members.map((m) => m.owner)).size === members.length,
      invalid,
    )
    return { items: members.map((m) => repo.index(space, m.owner, m.session)) }
  }
  const { owner, session, revision } = d
  check(id(owner) && id(session), invalid)
  if (d.op === 'memory') {
    check(exact(d, identity), invalid)
    return repo.list(space, owner, session)
  }

  check(d.approved === true && isMemoryToken(revision), invalid)
  const save = d.op === 'saveMemory'
  if (save) {
    const optional = d.id !== undefined ? ['id'] : d.source !== undefined ? ['source'] : []
    check(exact(d, [...change, 'title', 'text', ...optional]), invalid)
    repo.checkSave(space, owner, session, d)
  } else {
    check(d.op === 'forgetMemory' && exact(d, [...change, 'id']), invalid)
    repo.checkForget(space, owner, session, d)
  }

  // Validate before interrupting any work. A failed or stale edit must not
  // cancel another window's newly authorized assignment.
  const state = store.read(key)
  if (d.source !== undefined) {
    const jobs = new Map(state?.tasks.map((task) => [task.id, task]))
    check(deliveredSource(jobs, jobs.get(d.source), owner, session), '请从本人已交付的可见工作中提炼记忆。')
  }
  const roots = new Set()
  for (const t of state?.tasks ?? []) {
    if (!t.parent && !ended(t) && t.memories?.some((r) => r.owner === owner && r.session === session))
      roots.add(t.id)
  }
  // Persist the stop first, including unresolved external receipts. A crash
  // between transactions may leave the old directory, never runnable work
  // carrying the old grant into a new revision.
  if (roots.size)
    runtime.stopMany(key, [...roots], (current) => {
      for (const t of current.tasks) {
        if (roots.has(t.id))
          event(t, 'revoke', '本单长期记忆授权已撤回。请核对未决回执和最新目录后重新派工。')
      }
    })
  return save ? repo.save(space, owner, session, d) : repo.forget(space, owner, session, d)
}
