import { type Company, type Save } from '../../../shared/domain/office/model'
import { stageSpeeches } from '../../../shared/domain/office/sessions'

// Derive a draft from the latest snapshot, never from a captured render.
export function commitCompany(
  source: Save,
  companyId: string,
  change: (team: Company) => void,
  persist: (next: Save) => boolean,
  _now?: number,
  hosted = false,
) {
  if (source.active !== companyId) return
  const next = structuredClone(source)
  const company = next.companies.find((team) => team.id === companyId)
  if (!company) return
  if (hosted) stageSpeeches(company, () => change(company))
  else change(company)
  if (persist(next)) return company
}
