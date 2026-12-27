import { type ReactNode, useState } from 'react'
import { supportsEntryFeedback } from '../modules/platform/application/workspace'
import { AttentionContext, useWorkStatus } from '../modules/employees/hooks/useWorkStatus'
import { WorkEntryProvider } from './workbench/WorkEntryProvider'
import { transferSeed, type WorkTransferDraft } from '../modules/employees/hooks/workTransfer'
import { ActiveDialog } from './views/ActiveDialog'
import { MeetingLevel } from '../modules/office/views/MeetingLevel'
import { FloorContext } from '../modules/office/views/floorNavigation'
import { FaceConversation } from './views/FaceConversation'
import { HeadPanels } from './views/HeadPanels'
import { NavigationBar } from './views/NavigationBar'
import { OfficeStage } from './views/OfficeStage'
import { Operations } from './Operations'
import { SidePanel } from './views/SidePanel'
import { TopBar } from './views/TopBar'
import { VersionDialog } from './views/VersionDialog'
import { type WorkspaceStore } from '../modules/platform/application/storage'
import { DailyView, useCompanySurface } from './hooks/useCompanySurface'
import { useDesktopNavigation } from './hooks/useDesktopNavigation'
import { useHomeAttention } from './views/CompanyHome'
import { useShell, type ShellState } from './hooks/useShell'

// A single company-scoped read feeds the two bells, the overview and the inbox.
function AttentionProvider({ company, children }: { company: string; children: ReactNode }) {
  const attention = useWorkStatus(company, undefined, true)
  return <AttentionContext.Provider value={attention}>{children}</AttentionContext.Provider>
}

export function OfficeShell({ storage }: { storage: WorkspaceStore }) {
  const state = useShell(storage)
  const surface = useCompanySurface()
  const office = <OfficeLayout state={state} surface={surface} />
  return supportsEntryFeedback() ? (
    <AttentionProvider key={state.c.id} company={state.c.id}>{office}</AttentionProvider>
  ) : office
}

function OfficeLayout({ state, surface }: { state: ShellState; surface: ReturnType<typeof useCompanySurface> }) {
  const desktopVisit = useDesktopNavigation(state)
  const { period, notice, workbench, c } = state
  const homeAttention = useHomeAttention(c)
  const [opened, expand] = useState('')
  const home = surface.daily && state.page === 'home'
  const quiet = home && opened !== c.id && c.staff.length > 0 && !homeAttention.needsAttention &&
    !state.storageWarning && !state.dutyError
  const hidden = state.meetingLevel || state.hidden || quiet || state.employeePanel
  function openHome() {
    expand(c.id)
    state.go('home')
  }
  function prepare(draft: WorkTransferDraft) {
    const seed = transferSeed(c, draft)
    if (!seed || workbench || !state.canWrite())
      return state.toast('当前公司或人员已变化，请重新核对。')
    // Keep the source mounted under the modal. No ticket or draft is changed.
    state.operate(71, seed)
  }
  return (
    <WorkEntryProvider
      prepare={workbench ? null : prepare}
      canWrite={() => !workbench && state.canWrite()}
      openWork={(root) => state.operate(72, { name: '工作单编号', text: '', workRoot: root })}
      remember={(edit) => {
        try {
          return state.companyPorts(AbortSignal.timeout(10000)).write(edit)
        } catch {
          return false
        }
      }}
      request={async (command) => {
        try {
          return (await state.companyPorts(AbortSignal.timeout(10000)).request?.(command)) ?? false
        } catch {
          return false
        }
      }}
    >
      <DailyView.Provider value={surface.daily}>
        <main data-patrol={state.patrol.walking || undefined} data-period={period} className={'app ' + (hidden ? 'closed' : '') + (home ? ' daily-home' : '')}>
          <TopBar {...state} hidden={hidden} toggleView={() => {
            state.go('home')
            expand('')
            surface.toggle()
          }} />
          <OfficeStage {...state} hidden={hidden} />
          {state.meetingLevel && <MeetingLevel key={c.id} {...state}
            carried={state.interaction.carried} carriedOver={state.interaction.carriedOver}
            blocked={!!state.modal || !!state.workspace || state.showVersions}
            openFile={id => { state.setTask(id); state.open('reader') }} />}
          {state.patrol.talking && <FaceConversation key={state.patrol.talking} state={state} />}
          {!state.patrol.talking && (state.managerPanel || state.employeePanel) && <HeadPanels key={c.id} state={state} />}
          <NavigationBar {...state} hidden={hidden && !state.employeePanel} openHome={openHome} />
          {!state.meetingLevel && !state.hidden && !state.employeePanel && <SidePanel {...state} homeAttention={homeAttention} hide={(value) => { expand(''); state.hide(value) }} />}
          <div className={'toast ' + (notice ? 'show' : '')} role="status">
            {notice}
          </div>

          {workbench && (
            <FloorContext.Provider value={state.floors}>
              <Operations key={c.id + ':' + desktopVisit} {...workbench} />
            </FloorContext.Provider>
          )}
          <ActiveDialog {...state} />
          <VersionDialog {...state} />
        </main>
      </DailyView.Provider>
    </WorkEntryProvider>
  )
}
