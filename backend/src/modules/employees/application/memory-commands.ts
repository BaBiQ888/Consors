import type { PersonalCommand } from './ports.ts'
import type { MemorySave } from './employee-store.ts'
import { deliveredSource } from '../../../../../shared/contracts/experience.ts'
import { isMemoryLayer, isMemoryToken } from '../../../../../shared/contracts/memory.ts'
import { check, exact, id } from '../domain/schema.ts'
import { ended, event } from '../domain/turns.ts'

const base = ['client', 'company', 'op']
const identity = [...base, 'owner', 'session']
const change = [...identity, 'approved', 'revision']
const invalid = '请核对员工长期记忆和本次授权。'

export function memoryCommand({ store, runtime, key, space, d }: PersonalCommand) {
  const repo = store.memory
  check(repo, '服务未启用长期记忆。')
  if (d.op === 'memoryIndex') {
    const { members } = d
    check(
      exact(d, [...base, 'members']) &&
        Array.isArray(members) && members.length > 0 && members.length <= 8 &&
        members.every((m: unknown): m is { owner: string; session: string } => exact(m, ['owner', 'session']) && id(m.owner) && id(m.session)) &&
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
  let commit: () => ReturnType<typeof repo.save>
  if (d.op === 'saveMemory') {
    const optional = ['id', 'source', 'layer', 'compress'].filter((key) => d[key] !== undefined)
    check(exact(d, [...change, 'title', 'text', ...optional]), invalid)
    const { title, text, id, source, layer, compress } = d
    check(typeof title === 'string' && typeof text === 'string', '请核对记忆标题与摘要。')
    check(id === undefined || isMemoryToken(id), invalid)
    check(source === undefined || typeof source === 'string', '记忆来源无效。')
    check(layer === undefined || isMemoryLayer(layer), invalid)
    check(compress === undefined || compress === true, invalid)
    const input: MemorySave = {
      revision, id, title, text, layer, compress,
      ...(id === undefined ? { source } : { replacementSource: source }),
    }
    repo.checkSave(space, owner, session, input)
    commit = () => repo.save(space, owner, session, input)
  } else {
    check(d.op === 'forgetMemory' && exact(d, [...change, 'id']), invalid)
    check(typeof d.id === 'string', '长期记忆已变化，请刷新后重新核对。')
    const input = { revision, id: d.id }
    repo.checkForget(space, owner, session, input)
    commit = () => repo.forget(space, owner, session, input)
  }

  // Validate before interrupting any work. A failed or stale edit must not
  // cancel another window's newly authorized assignment.
  const state = store.read(key)
  if (d.source !== undefined) {
    const jobs = new Map(state?.tasks.map((task) => [task.id, task]))
    check(id(d.source) && deliveredSource(jobs, jobs.get(d.source), owner, session), '请从本人已交付的可见工作中提炼记忆。')
  }
  const roots = new Set<string>()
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
  return commit()
}
