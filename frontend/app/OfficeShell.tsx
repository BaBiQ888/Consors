import { ActiveDialog } from './views/ActiveDialog'
import { NavigationBar } from './views/NavigationBar'
import { OfficeStage } from './views/OfficeStage'
import { Operations } from './Operations'
import { SidePanel } from './views/SidePanel'
import { TopBar } from './views/TopBar'
import { VersionDialog } from './views/VersionDialog'
import { type WorkspaceStore } from '../modules/platform/application/storage'
import { useShell } from './hooks/useShell'

export function OfficeShell({ storage }: { storage: WorkspaceStore }) {
  const state = useShell(storage)
  const { hidden, period, notice, workbench, c } = state
  return (
    <main data-period={period} className={'app ' + (hidden ? 'closed' : '')}>
      <TopBar {...state} />
      <OfficeStage {...state} />
      <NavigationBar {...state} />
      {!hidden && <SidePanel {...state} />}
      <div className={'toast ' + (notice ? 'show' : '')} role="status">
        {notice}
      </div>

      {workbench && <Operations key={c.id} {...workbench} />}
      <ActiveDialog {...state} />
      <VersionDialog {...state} />
    </main>
  )
}
