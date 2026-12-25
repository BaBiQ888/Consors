import type { ReactNode } from 'react'
import { supportsEntryFeedback } from '../modules/platform/application/workspace'
import { AttentionContext, useWorkStatus } from '../modules/employees/hooks/useWorkStatus'
import { WorkEntryProvider } from './workbench/WorkEntryProvider'
import { transferSeed, type WorkTransferDraft } from '../modules/employees/hooks/workTransfer'
import { ActiveDialog } from './views/ActiveDialog'
import { NavigationBar } from './views/NavigationBar'
import { OfficeStage } from './views/OfficeStage'
import { Operations } from './Operations'
import { SidePanel } from './views/SidePanel'
import { TopBar } from './views/TopBar'
import { VersionDialog } from './views/VersionDialog'
import { type WorkspaceStore } from '../modules/platform/application/storage'
import { DailyView, useCompanySurface } from './hooks/useCompanySurface'
import { useDesktopNavigation } from './hooks/useDesktopNavigation'
import { useShell } from './hooks/useShell'

// A single company-scoped read feeds the two bells, the overview and the inbox.
function AttentionProvider({ company, children }: { company: string; children: ReactNode }) {
  const attention = useWorkStatus(company, undefined, true)
  return <AttentionContext.Provider value={attention}>{children}</AttentionContext.Provider>
}

export function OfficeShell({ storage }: { storage: WorkspaceStore }) {
  const state = useShell(storage)
  const surface = useCompanySurface()
  const desktopVisit = useDesktopNavigation(state)
  const { hidden, period, notice, workbench, c } = state
  function prepare(draft: WorkTransferDraft) {
    const seed = transferSeed(c, draft)
    if (!seed || workbench || !state.canWrite())
      return state.toast('当前公司或人员已变化，请重新核对。')
    // Keep the source mounted under the modal. No ticket or draft is changed.
    state.operate(71, seed)
  }
  const office = (
    <WorkEntryProvider
      prepare={workbench ? null : prepare}
      canWrite={() => !workbench && state.canWrite()}
      openWork={(root) => state.operate(72, { name: '工作单编号', text: '', workRoot: root })}
    >
      <DailyView.Provider value={surface.daily}>
        <main data-period={period} className={'app ' + (hidden ? 'closed' : '')}>
          <TopBar {...state} toggleView={() => {
            state.go('home')
            surface.toggle()
          }} />
          <OfficeStage {...state} />
          <NavigationBar {...state} />
          {!hidden && <SidePanel {...state} />}
          <div className={'toast ' + (notice ? 'show' : '')} role="status">
            {notice}
          </div>

          {workbench && <Operations key={c.id + ':' + desktopVisit} {...workbench} />}
          <ActiveDialog {...state} />
          <VersionDialog {...state} />
        </main>
      </DailyView.Provider>
    </WorkEntryProvider>
  )
  return supportsEntryFeedback() ? (
    <AttentionProvider key={c.id} company={c.id}>{office}</AttentionProvider>
  ) : office
}
