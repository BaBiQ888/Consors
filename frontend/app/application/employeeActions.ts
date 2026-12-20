import { type Command } from '../../../shared/application/duty'
import {
  type Profile,
  employee as findEmployee,
  validAgent,
} from '../../../shared/domain/employees/agent'
import { log } from '../../../shared/domain/office/model'
import { revoke } from '../../../shared/domain/projects/review'
import { type Session } from '../hooks/useSession'
import { type Navigation } from '../hooks/useNavigation'
import { type Overview } from '../hooks/useOverview'
import { type Assignments } from '../hooks/useAssignments'

export function employeeActions({
  c,
  close,
  dataRef,
  duty,
  e,
  enterProject,
  modal,
  mutate,
  operate,
  queue,
  retryId,
  task,
  taskPage,
  viewProjectFiles,
}: Pick<
  Session & Navigation & Overview & Assignments,
  | 'c'
  | 'close'
  | 'dataRef'
  | 'duty'
  | 'e'
  | 'enterProject'
  | 'modal'
  | 'mutate'
  | 'operate'
  | 'queue'
  | 'retryId'
  | 'task'
  | 'taskPage'
  | 'viewProjectFiles'
>) {
  function saveAgent(p: Profile) {
    if (!e) return
    if (
      mutate(
        (x) => {
          const s = findEmployee(x, e.id)
          if (!validAgent(p)) throw Error('请检查模型、权限和提示词')
          s.agent = p
          log(x, s.name + ' 更新了 AI 设置')
        },
        '已保存 ' + e.name + ' 的 AI 设置',
      )
    )
      close()
  }
  function markSeen() {
    mutate((x) => {
      if (x.duty)
        x.duty.seen = (x.duty.ledger?.jobs || []).reduce(
          (latest, r) => Math.max(latest, r.updated),
          0,
        )
    })
  }
  function jumpFromBrief(target: string) {
    close()
    const p = c.projects?.find((p) => p.id === target)
    if (c.goalProjects?.some((project) => project.id === target)) enterProject(target)
    else if (c.m16?.meetings.some((m) => m.id === target)) operate(16)
    else if (c.tasks.some((t) => t.id === target)) taskPage(target)
    else if (!p) operate(13)
    else {
      enterProject(target)
      if (p.review) viewProjectFiles(target)
    }
  }
  function briefingCommand(cmd: Command) {
    if (!duty || dataRef.current.active !== c.id) return Promise.resolve(false)
    return duty.request(c.id, cmd)
  }
  function stopAssignment() {
    mutate((x) => {
      const found = x.tasks.find((y) => y.id === task)
      if (!found) throw Error('任务已变化。')
      queue.stop(x, found)
    }, '授权已失效')
  }
  function revokePreference(id: string) {
    mutate((team) => revoke(team, id, Date.now()), '已撤销，新项目不再引用')
  }
  const sending = modal === 'compose' ? queue.pending(c.id, retryId) : undefined

  return {
    saveAgent,
    markSeen,
    jumpFromBrief,
    briefingCommand,
    stopAssignment,
    revokePreference,
    sending,
  }
}
