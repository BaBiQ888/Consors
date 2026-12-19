import { type Project, meeting, occupation, reserved, running } from '../../../shared/domain/collaboration/project'
import { type Task } from '../../../shared/domain/office/model'
import { deskSignal } from '../../modules/office/application/studio'
import { occupiedBy } from '../../../shared/domain/office/people'
import { officeLife } from '../../../shared/domain/office/social'
import { sampleRole } from '../../modules/organization/application/expansion'
import { staffRecord } from '../../../shared/domain/office/journal'
import { useMemo } from 'react'
import { type Session } from './useSession'
import { type Navigation } from './useNavigation'

const taskStatus = (t: Task | undefined, activity?: string) =>
  t
    ? {
        blocked: '待授权',
        failed: '执行失败',
        stopped: '已停止',
        doing: '工作中',
        review: '待验收',
        paused: '已暂停',
        done: '在工位',
      }[t.state]
    : activity || '在工位'

export function useOverview({
  acts,
  c,
  data,
  employee,
  filter,
  modal,
  now,
  projectId,
  selected,
  task,
}: Pick<
  Session & Navigation,
  | 'acts'
  | 'c'
  | 'data'
  | 'employee'
  | 'filter'
  | 'modal'
  | 'now'
  | 'projectId'
  | 'selected'
  | 'task'
>) {
  const e = c.staff.find((x) => x.id === employee),
    t = c.tasks.find((x) => x.id === task),
    item = c.items.find((x) => x.id === selected)
  const occupied = (id: string) => c.staff.find((x) => x.seat === id)
  const current = (id: string) => c.tasks.find((a) => occupiedBy(a, id))
  const projects = c.projects || []
  const project = projects.find((p) => p.id === projectId)
  const live = projects.find(meeting)
  const featured = live || projects.find((p) => running(p) || p.stage === 'review')
  const sessionFor = (id: string) => reserved(c, id)
  const employeeSession = e && sessionFor(e.id)
  const match = (p: Project) =>
    filter === '全部' ||
    filter ===
      (p.review?.pending
        ? p.review.pending.error
          ? '失败'
          : '进行中'
        : meeting(p) || ['writing', 'designing'].includes(p.stage)
          ? '进行中'
          : (
              {
                failed: '失败',
                review: '待验收',
                archived: '已完成',
                cancelled: '已停止',
              } as Record<string, string>
            )[p.stage])
  const status = (id: string) =>
    occupation(c, id) ||
    (['前往汇报', '当面汇报'].includes(acts[id]) && !current(id) && acts[id]) ||
    deskSignal(c, id)?.label ||
    taskStatus(current(id) || c.tasks.find((a) => a.owner === id && a.state === 'review'), acts[id])
  const active =
      projects.filter(
        (p) =>
          (p.review?.pending && !p.review.pending.error) ||
          meeting(p) ||
          p.stage === 'writing' ||
          p.stage === 'designing',
      ).length + c.tasks.filter((a) => a.state === 'doing').length,
    pending =
      projects.filter((p) => p.stage === 'review' && !p.review?.pending).length +
      c.tasks.filter((a) => a.state === 'review').length
  const taskOwner = t && staffRecord(c, t.owner)
  const former = !!taskOwner && !c.staff.some((s) => s.id === taskOwner.id)
  const cardItem = selected && c.items.find((y) => y.id === selected)
  const editing = modal === 'edit' ? e : undefined
  const minute = Math.floor(now / 60000)
  const note = useMemo(() => officeLife(c, Date.now()), [c, minute])
  const speaker = note && !deskSignal(c, note.staff) && c.staff.find((v) => v.id === note.staff)
  const growth = sampleRole(c)
  const hasGrowth = data.companies.some((v) => sampleRole(v) === '委托方')

  return {
    e,
    t,
    item,
    occupied,
    current,
    projects,
    project,
    live,
    featured,
    sessionFor,
    employeeSession,
    match,
    status,
    active,
    pending,
    taskOwner,
    former,
    cardItem,
    editing,
    note,
    speaker,
    growth,
    hasGrowth,
  }
}
export type Overview = ReturnType<typeof useOverview>
