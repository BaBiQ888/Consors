import { type Company, type Save, advance, progress } from '../../../shared/domain/office/model'
import { maxPendingSpeeches, stageSpeeches } from '../../../shared/domain/office/sessions'
import { turnTime } from '../../../shared/domain/collaboration/project'

// Derive a draft from the latest snapshot, never from a captured render.
export function commitCompany(
  source: Save,
  companyId: string,
  change: (team: Company) => void,
  persist: (next: Save) => boolean,
  now = Date.now(),
  hosted = false,
) {
  if (source.active !== companyId) return
  const next = structuredClone(source)
  const company = next.companies.find((team) => team.id === companyId)
  if (!company) return
  advance(company, now, false)
  if (hosted) stageSpeeches(company, () => change(company))
  else change(company)
  if (persist(next)) return company
}

export function advanceWorkspace(source: Save, now: number, hosted = false) {
  // A scheduled discussion adds at most three scripted speeches at once.
  const canDiscuss = (g: Company) =>
    !hosted || (g.pendingSpeeches?.length ?? 0) <= maxPendingSpeeches - 3
  const demo = source.companies.some((g) =>
    g.tasks.some((v) => v.state === 'doing' && progress(v, now) >= 1),
  )
  const agenda = source.companies.some(
    (g) =>
      canDiscuss(g) && g.projects?.some((v) => v.stage === 'meeting' && !v.reply && now >= v.next),
  )
  if (demo || agenda) {
    const fresh = structuredClone(source)

    for (const g of fresh.companies) {
      if (hosted) stageSpeeches(g, () => advance(g, now, canDiscuss(g)))
      else advance(g, now)
    }
    const message = demo
      ? '演示任务已提交，打开项目验收'
      : fresh.companies
            .find((g) => g.id === fresh.active)
            ?.projects?.some((p) => p.stage === 'decision' && p.next === now + turnTime)
        ? '选题会等待你拍板'
        : ''
    return { fresh, message }
  }
}
