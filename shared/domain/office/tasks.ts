import type { Company, Task } from './model'
import { uid, log } from './journal'
import { occupiedBy } from './people'
import { reserved, tickMeetings } from '../collaboration/project'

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
export function progress(t: Task, now: number) {
  if (t.state === 'review' || t.state === 'done') return 1
  if (t.work) return 0
  return Math.min(
    1,
    (t.elapsed + (t.state === 'doing' ? Math.max(0, now - t.started) : 0)) / duration,
  )
}
export function advance(c: Company, now: number, includeMeetings = true) {
  if (includeMeetings) tickMeetings(c, now)
  for (const t of c.tasks) {
    if (!t.work && t.state === 'doing' && progress(t, now) >= 1) {
      t.state = 'review'
      log(
        c,
        (c.staff.find((s) => s.id === t.owner)?.name || '员工') +
          ' 提交了演示任务「' +
          t.title +
          '」',
      )
    }
  }
}
export function transition(
  c: Company,
  t: Task,
  action: 'pause' | 'resume' | 'revise' | 'accept' | 'cancel',
  now: number,
) {
  if (t.work) {
    if (action !== 'accept' || t.state !== 'review' || !t.work.body)
      throw Error('此操作仅适用于演示任务')
    t.state = 'done'
    t.work.step = '已归档'
    return
  }
  if (action === 'pause' && t.state === 'doing') {
    t.elapsed = progress(t, now) * duration
    t.state = 'paused'
  } else if (action === 'resume' && t.state === 'paused') {
    t.started = now
    t.state = 'doing'
  } else if (action === 'accept' && t.state === 'review') t.state = 'done'
  else if (action === 'revise' && t.state === 'review') {
    if (reserved(c, t.owner) || c.tasks.some((o) => occupiedBy(o, t.owner)))
      throw Error('员工还有未完成的任务')
    t.started = now
    t.elapsed = 0
    t.state = 'doing'
    t.round++
  } else if (action === 'cancel' && t.state !== 'done')
    c.tasks = c.tasks.filter((o) => o.id !== t.id)
  else throw Error('任务状态已变更')
}
