import { type DailyStatus, WorkStatus } from './WorkStatus'
import type { ModuleProps } from '../../platform/application/workspace'

export function WorkStatusPanel(props: ModuleProps) {
  return <EmployeeWorkStatus {...props} />
}

export function EmployeeWorkStatus({
  owner,
  daily,
  c,
  openTask,
  openProject,
  openWork,
  openBudget,
  navigate,
}: Pick<ModuleProps, 'c' | 'openTask' | 'openProject' | 'openWork' | 'openBudget' | 'navigate'> & {
  owner?: string
  daily?: DailyStatus
}) {
  // A receipt can outlive its original task. Never pick a different item
  // when the target is unavailable in the operator's current company.
  function showTicket(kind: string, target?: string) {
    if (
      target &&
      ['private', 'agent', 'audit', 'mission', 'delegate'].includes(kind) &&
      c.tasks.some((t) => t.id === target)
    )
      return openTask(target)
    if (
      target &&
      openProject &&
      ['revision', 'reply', 'article', 'cover'].includes(kind) &&
      c.projects?.some((p) => p.id === target)
    )
      return openProject(target)
    if (kind === 'team' && navigate) return navigate(13)
    if (kind === 'schedule' && navigate) return navigate(35)
    if (kind === 'reply' && target && navigate && c.m16?.meetings.some((m) => m.id === target))
      return navigate(16)
    openBudget()
  }
  return <WorkStatus daily={daily} c={c} owner={owner} onOpen={openWork} onDuty={showTicket} />
}
