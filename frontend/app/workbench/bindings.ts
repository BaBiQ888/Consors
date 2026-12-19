import { type Company, makeCompany, restore } from '../../../shared/domain/office/model'
import { type WorkbenchProps } from './contracts'
import { attachCompanies, exchangeWith } from '../../modules/organization/application/expansion'
import { createFromTemplate, firstOrder } from '../../../shared/domain/office/industries'
import { practiceName } from '../../demos/operationsDemo'
import { type Session } from '../hooks/useSession'
import { type Navigation } from '../hooks/useNavigation'
import { type Overview } from '../hooks/useOverview'
import { type Layout } from '../hooks/useLayout'
import { type Companies } from '../hooks/useCompanies'

export function workbenchBindings({
  c,
  canWrite,
  data,
  dataRef,
  duty,
  enterProject,
  expansion,
  go,
  hasGrowth,
  loadingDemo,
  mutate,
  notice,
  practice,
  resetLayout,
  save,
  setWorkspace,
  showBrief,
  staffPage,
  switchTo,
  taskPage,
  toast,
  viewVersions,
  volatile,
  workspace,
}: Pick<
  Session & Navigation & Overview & Layout & Companies,
  | 'c'
  | 'canWrite'
  | 'data'
  | 'dataRef'
  | 'duty'
  | 'enterProject'
  | 'expansion'
  | 'go'
  | 'hasGrowth'
  | 'loadingDemo'
  | 'mutate'
  | 'notice'
  | 'practice'
  | 'resetLayout'
  | 'save'
  | 'setWorkspace'
  | 'showBrief'
  | 'staffPage'
  | 'switchTo'
  | 'taskPage'
  | 'toast'
  | 'viewVersions'
  | 'volatile'
  | 'workspace'
>): WorkbenchProps | null {
  if (!workspace) return null
  return {
    launchVersions: () => viewVersions(true),
    canWrite,
    c,
    start: workspace.id,
    startCompany: (name, templateId) => {
      try {
        const state = dataRef.current
        if (state.active !== c.id) throw Error('公司已切换。')
        const company = createFromTemplate(name, templateId)
        const draft = firstOrder(company)
        if (!switchTo(company, false, attachCompanies(state, [company]))) return false
        if (draft) setWorkspace({ id: 13, seed: draft })
        return true
      } catch (err) {
        toast((err as Error).message)
        return false
      }
    },
    practice,
    expansion,
    hasGrowth,
    partners: data.companies.filter((o) => o.id !== c.id).map(({ id, name }) => ({ id, name })),
    createPartner: (name) => {
      try {
        const current = dataRef.current
        if (current.active !== c.id) throw Error('公司已切换。')
        const partner = makeCompany(name.trim(), true)
        save(attachCompanies(current, [partner]), true)
        return partner.id
      } catch (e) {
        toast((e as Error).message)
      }
    },
    exchange: (id, run, message) => {
      try {
        save(exchangeWith(dataRef.current, c.id, id, run), true)
        if (message) toast(message)
        return true
      } catch (e) {
        toast((e as Error).message)
        return false
      }
    },
    visitCompany: (id, module, seed) => {
      const current = dataRef.current
      if (current.active !== c.id) return
      const target = current.companies.find((x) => x.id === id)
      if (!target) return toast('未找到合作公司。')
      if (!switchTo(target)) return
      setWorkspace({ id: module, seed })
    },
    importSnapshot: (raw: string, onImported?: (company: Company) => void) => {
      const current = dataRef.current
      if (current.active !== c.id) return
      try {
        const fresh = restore(raw, current.companies)
        if (!switchTo(fresh, true, current)) return
        onImported?.(fresh)
        setWorkspace({ id: 22 })
        return fresh.id
      } catch (e) {
        toast((e as Error).message)
      }
    },
    loadingDemo,
    hasDemo: data.companies.some((x) => x.name === practiceName),
    seed: workspace.seed,
    duty: duty ?? undefined,
    volatile,
    notice,
    notify: toast,
    read: () => dataRef.current.companies.find((v) => v.id === dataRef.current.active)!,
    mutate: (fn, msg) => {
      if (dataRef.current.active !== c.id) return false
      const ok = mutate(fn, msg)
      const updated = dataRef.current.companies.find((team) => team.id === c.id)
      if (
        ok &&
        updated &&
        (updated.staff.length !== c.staff.length || updated.items.length !== c.items.length)
      ) {
        resetLayout()
        go('home')
      }
      return ok
    },
    close: () => setWorkspace(null),
    openProject: (id) => {
      if (
        dataRef.current.active !== c.id ||
        !dataRef.current.companies.find((g) => g.id === c.id)?.projects?.some((p) => p.id === id)
      )
        return toast('项目已变化，请刷新消息。')
      setWorkspace(null)
      enterProject(id)
    },
    openTask: (id) => {
      setWorkspace(null)
      taskPage(id)
    },
    openStaff: (id) => {
      setWorkspace(null)
      staffPage(id)
    },
    openBudget: () => {
      setWorkspace(null)
      showBrief()
    },
  }
}
