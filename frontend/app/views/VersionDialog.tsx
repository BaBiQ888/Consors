import { Modal } from './display'
import StoragePanel from '../../modules/platform/views/StoragePanel'
import { type ShellState } from '../hooks/useShell'

export function VersionDialog({
  data,
  proposal,
  recoverWorkspace,
  reloadWorkspace,
  retryWorkspace,
  saveState,
  showVersions,
  viewVersions,
}: Pick<
  ShellState,
  | 'data'
  | 'proposal'
  | 'recoverWorkspace'
  | 'reloadWorkspace'
  | 'retryWorkspace'
  | 'saveState'
  | 'showVersions'
  | 'viewVersions'
>) {
  return (
    <>
      {showVersions && (
        <Modal title="版本备份" close={() => viewVersions(false)}>
          <StoragePanel
            key={(proposal ?? data).active}
            source={proposal ?? data}
            rejected={!!proposal}
            reload={reloadWorkspace}
            state={saveState}
            retry={retryWorkspace}
            recover={recoverWorkspace}
          />
        </Modal>
      )}
    </>
  )
}
