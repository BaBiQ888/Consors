import type { Company, Task } from './model'
import { uid } from './journal'
import { occupiedBy } from './people'
import { reserved } from '../collaboration/project'

// The previous maximum elapsed value remains part of the snapshot format.
export const duration = 45000
export function addTask(c: Company, owner: string, title: string, now: number) {
  if (!c.staff.some((e) => e.id === owner) || !title.trim()) throw Error('请选择员工并填写任务')
  if (reserved(c, owner) || c.tasks.some((t) => occupiedBy(t, owner)))
    throw Error('请先完成或取消该员工正在处理的任务')
  const id = uid()
  c.tasks.unshift({
    id,
    owner,
    title: title.trim(),
    state: 'doing',
    created: now,
    started: now,
    elapsed: 0,
    round: 1,
  })
  return id
}
// Older consumers may still call these APIs. Elapsed time cannot authorize work,
// fabricate a receipt or trigger a meeting on a restored company.
export function progress(t: Task, _now: number) {
  return t.work && (t.state === 'review' || t.state === 'done') ? 1 : 0
}
export function advance(_c: Company, _now: number, _includeMeetings = true) {
  return
}
export function transition(
  _c: Company,
  t: Task,
  action: 'pause' | 'resume' | 'revise' | 'accept' | 'cancel',
  _now: number,
) {
  if (!t.work) throw Error('这条历史记录仅供查看。')
  if (action !== 'accept' || t.state !== 'review' || !t.work.body)
    throw Error('请先确认任务有可验收的交付内容。')
  const latest = t.fileVersions?.at(-1)
  if (latest) latest.approved = true
  t.state = 'done'
  t.work.step = '已归档'
}
