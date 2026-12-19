import { type Company } from '../../../shared/domain/office/model'
import { activeProject, runningSteps } from '../../../shared/domain/projects/deliveryProject'

type ActiveVersion = { id: string; rev: number }
export function changeProject(
  team: Company,
  p: ActiveVersion | undefined,
  id: string,
  remove: boolean,
) {
  const stored = activeProject(team)
  if (p?.id !== stored?.id || p?.rev !== stored?.rev || (stored && runningSteps(stored).size))
    throw Error('项目已变化，请先核对执行进度。')
  const list = team.portfolio
  if (!list) return
  if (id && !list.projects.some((item) => item.id === id)) throw Error('当前项目已变化。')
  if (remove) {
    if (!stored || id !== stored.id) throw Error('删除前请重新核对项目。')
    list.projects = list.projects.filter((item) => item.id !== id)
    list.active = list.projects[0]?.id ?? ''
    if (!list.projects.length) delete team.portfolio
  } else list.active = id
}
