import { managementPorts } from '../../modules/employees/application/companyAssistant'
import { modelFor } from '../../modules/platform/application/workspace'
import { commitCompany } from '../application/transactions'
import { useStaffChat } from '../../modules/employees/hooks/useStaffChat'
import { type WorkspaceStore } from '../../modules/platform/application/storage'
import { backupActions } from '../application/backupActions'
import { employeeActions } from '../application/employeeActions'
import { projectActions } from '../application/projectActions'
import { useAssignments } from './useAssignments'
import { useCompanies } from './useCompanies'
import { useForms } from './useForms'
import { useLayout } from './useLayout'
import { useNavigation } from './useNavigation'
import { useOverview } from './useOverview'
import { useScene } from './useScene'
import { useSession } from './useSession'
import { workbenchBindings } from '../workbench/bindings'

export function useShell(storage: WorkspaceStore) {
  const session = useSession(storage)
  const navigation = useNavigation(session)
  const office = { ...session, ...navigation }
  const overview = useOverview(office)
  const layout = useLayout(office)
  const companies = useCompanies({ ...office, ...layout })
  const assignments = useAssignments({ ...office, ...overview })
  const controls = { ...office, ...overview, ...layout, ...companies, ...assignments }
  const scene = useScene(controls)
  const forms = useForms(controls)
  const workbench = workbenchBindings(controls)

  // Keep persistence, queue handles and form internals private to this controller.
  const {
    dataRef,
    save,
    workStore,
    queue,
    revisions,
    collaboration,
    confirmedReload,
    setModal,
    setError,
    setNotice,
    duty,
    ...visible
  } = controls
  function read() {
    const { companies, active } = dataRef.current
    return companies.find(company => company.id === active)!
  }
  const staffChat = useStaffChat({
    c: controls.c,
    duty,
    dutyError: controls.dutyError,
    canWrite: controls.canWrite,
    read,
  })
  function companyPorts(signal: AbortSignal) {
    const id = controls.c.id
    const ports = managementPorts(read,
      edit => !!commitCompany(dataRef.current, id, edit, next => save(next, true), Date.now(), true),
      controls.canWrite, modelFor(id, read, () => duty?.check(true), signal, controls.canWrite))
    ports.workspace = {
      current: () => dataRef.current,
      switchTo: company => ports.current() && dataRef.current.companies.some(c =>
        c.id === company.id && c.name === company.name) && controls.switchTo(company),
      save: next => {
        if (!ports.current() || dataRef.current.active !== id || next.active !== id)
          throw Error('公司或写入权已变化。')
        if (!save(next, true)) throw Error('未保存工作区变更。')
      },
    }
    if (duty) ports.request = command => duty.request(id, command)
    return ports
  }
  function roomSession(signal: AbortSignal) {
    return { read, canWrite: controls.canWrite,
      model: duty && modelFor(controls.c.id, read, () => duty.check(true), signal, controls.canWrite) }
  }
  const actions = {
    roomSession,
    companyPorts,
    ...projectActions(controls),
    ...employeeActions(controls),
    ...backupActions(controls),
  }
  return { ...visible, staffChat, ...scene, ...forms, ...actions, duty: !!duty, workbench }
}
export type ShellState = ReturnType<typeof useShell>
