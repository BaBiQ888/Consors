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
  const staffChat = useStaffChat({
    c: controls.c,
    duty,
    dutyError: controls.dutyError,
    canWrite: controls.canWrite,
    read: () => {
      const { companies, active } = dataRef.current
      return companies.find((company) => company.id === active)!
    },
  })
  const actions = {
    ...projectActions(controls),
    ...employeeActions(controls),
    ...backupActions(controls),
  }
  return { ...visible, staffChat, ...scene, ...forms, ...actions, duty: !!duty, workbench }
}
export type ShellState = ReturnType<typeof useShell>
