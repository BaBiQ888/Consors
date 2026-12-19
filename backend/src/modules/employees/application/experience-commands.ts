import type { WorkTask, WorkState, DecisionTask } from '../domain/types.ts'
import type { EmployeeStore } from './employee-store.ts'
import type { PersonalCommand } from './ports.ts'
import { check, code } from '../domain/orders.ts'
import { deliveredSource } from '../../../../../shared/contracts/experience.ts'
import { ended, rootOf, sessionOf } from '../domain/turns.ts'
import { validateExperienceText } from '../domain/experience.ts'
import { hasRecalledExperience } from './experience-tools.ts'
import { spaceOf } from './sessions.ts'

export function experienceCommand({ store, runtime, key, space, d }: PersonalCommand) {
  const repo = store.experience
  const { owner, session, id } = d
  check(repo && code(owner) && code(session), '请先建立员工长期会话。')
  if (d.op !== 'experience') check(d.approved === true, '请先确认本次经验操作。')
  if (d.op === 'remember') {
    check(code(d.source) && (d.kind === 'manual' || d.kind === 'proposal'))
    const text = validateExperienceText(d.text)
    const state = store.read(key)
    const jobs = new Map(state?.tasks.map((t) => [t.id, t]))
    const task = jobs.get(d.source)
    check(task && deliveredSource(jobs, task, owner, session), '请从本人已交付且可见的工作中确认经验。')
    if (d.kind === 'proposal')
      check(
        task.engine === 'model' &&
          task.history.some(
            (e) =>
              e.type === 'tool' &&
              e.name === 'propose_experience' &&
              code(e.call) &&
              e.args?.text === text,
          ),
        '提议已变化，修改后的方法请按手动填写确认。',
      )
    repo.remember(space, owner, session, { source: task.id, root: task.root, kind: d.kind, text })
  } else if (d.op === 'forget') {
    check(code(id))
    if (repo.get(space, owner, session, id)) {
      const state = store.read(key)
      check(state)
      const roots = state.tasks.filter(
        (t) =>
          !t.parent &&
          !ended(t) &&
          t.experience?.some((r) => r.owner === owner && r.session === session && r.id === id),
      )
      // Stop first. A crash between writes must never resume a revoked call.
      runtime.stopMany(
        key,
        roots.map((t) => t.id),
      )
      repo.forget(space, owner, session, id)
    }
  }
  return {
    entries: repo.list(space, owner, session),
    forgotten: repo.forgotten(space, owner, session),
  }
}

function selected(root: WorkTask | undefined, task: DecisionTask, session: string | undefined) {
  return root?.experience?.find((ref) => ref.owner === task.owner && ref.session === session)
}
export function experienceScope(state: WorkState, task: WorkTask) {
  const root = rootOf(state, task)
  check(root)
  const session = task.session ?? sessionOf(state, task.owner)?.id
  const used = state.tasks.reduce((n, t) => n + (t.root === task.root ? t.attempts : 0), 0)
  const remaining = Math.min(root.limit, 24) - used - (task.phase === 'queued' ? 1 : 0)
  return { allowed: !!selected(root, task, session), remaining }
}

export function readExperience(
  repo: EmployeeStore['experience'],
  { key, root, task }: { key: string; root: WorkTask; task: DecisionTask },
) {
  if (!hasRecalledExperience(task)) return
  const ref = selected(root, task, task.session)
  const row = ref && task.session && repo?.get(spaceOf(key), task.owner, task.session, ref.id)
  // Never trust a durable tool event on its own after restart.
  check(row, '该经验已失效，请重新核对。')
  return row.text
}
